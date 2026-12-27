import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA_DIR } from '../src/config.js';
import { closeProjectDb, initCoreSchema } from '../src/db.js';
import { startIteration, updateIteration } from '../src/db_iteration.js';
import { activateProject } from '../src/platform/activeProject.js';
import { createProject } from '../src/platform/projects.js';
import { deployStatus } from '../src/iteration/promote.js';
import { listParked, parkAndRecut, recoveryDiff, unlandedWork } from '../src/iteration/parkWork.js';

/** Work that never reached the base: the patch that saves it, and starting again without losing it. */
const root = fs.mkdtempSync(path.join(DATA_DIR, 'repo-'));
const WORK = 'agents/auto-improve';
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe', maxBuffer: 64 << 20 });
const write = (rel, data) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
const commit = (message) => { git('add', '-A'); git('commit', '-q', '-m', message); };
const lines = (n, more = '') => `${Array.from({ length: n }, (_, i) => `line ${i}`).join('\n')}\n${more}`;

git('init', '-q', '-b', 'main');
git('config', 'core.autocrlf', 'false');
write('app.txt', lines(20));
write('old name.txt', lines(8, 'moved\n'));
write('newer.txt', 'one\n');
write('landed.txt', 'one\n');
commit('first');
const LOGO = Buffer.from([0, 1, 2, 3, 255, 254, 0, 10, 13, 10]);
git('checkout', '-q', '-b', WORK);
write('app.txt', lines(20, 'from the agents'));
write('logo.bin', LOGO);
write('trailing.txt', 'ends with blank lines   \n\n\n');
write('landed.txt', 'one\ntwo\n');
git('mv', 'old name.txt', 'new name.txt');
commit('work');
git('checkout', '-q', 'main');
write('newer.txt', 'one\nwritten on the base later\n');
write('landed.txt', 'one\ntwo\n');
commit('newer work, and a change that arrived by another road');

const project = createProject({ name: 'Repo', codePath: root, baseBranch: 'main' });
activateProject(project.id);
initCoreSchema();
after(() => { closeProjectDb(); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* the next run empties it */ } });

const ADDED = ['app.txt', 'logo.bin', 'new name.txt', 'old name.txt', 'trailing.txt'];

test('what is not on the base is what the branch added, not what the base did since', () => {
  const w = unlandedWork();
  assert.deepEqual([...w.files].sort(), ADDED);
  assert.equal(w.identical, false);
});

test('a project can have folders called like its branches', () => {
  write('main/app.txt', 'x\n');
  write(`${WORK}/notes.txt`, 'x\n');
  try {
    assert.deepEqual([...unlandedWork().files].sort(), ADDED);
    assert.deepEqual([recoveryDiff().ok, [...recoveryDiff().files].sort()], [true, ADDED]);
    assert.equal(parkAndRecut({ dryRun: true }).error, undefined);
    assert.equal(deployStatus().contentDiff.files, ADDED.length); // here a renamed file is one, and what the base did since counts
  } finally { for (const d of ['main', 'agents']) fs.rmSync(path.join(root, d), { recursive: true }); }
});

test('the patch applies to the base of today, whole, and leaves the newer work alone', () => {
  const p = recoveryDiff();
  assert.deepEqual([p.ok, p.truncated, [...p.files].sort()], [true, false, ADDED]);
  assert.ok(!p.diff.includes('written on the base later'));
  assert.ok(!p.diff.includes('landed.txt'));
  const file = path.join(DATA_DIR, 'recovery.patch');
  fs.writeFileSync(file, p.diff);
  git('apply', '--index', file);
  assert.deepEqual(fs.readFileSync(path.join(root, 'logo.bin')), LOGO);
  assert.equal(fs.readFileSync(path.join(root, 'trailing.txt'), 'utf8'), 'ends with blank lines   \n\n\n');
  assert.equal(fs.readFileSync(path.join(root, 'newer.txt'), 'utf8'), 'one\nwritten on the base later\n');
  assert.ok(!fs.existsSync(path.join(root, 'old name.txt')) && fs.existsSync(path.join(root, 'new name.txt')));
  git('reset', '-q', '--hard');
});

test('the patch does not follow the display settings of whoever uses git here', () => {
  git('config', 'diff.noprefix', 'true');
  git('config', 'color.ui', 'always');
  try {
    assert.match(recoveryDiff().diff, /^diff --git a\/app\.txt b\/app\.txt\n/);
  } finally { git('config', '--unset', 'diff.noprefix'); git('config', '--unset', 'color.ui'); }
});

test('a patch over the limit says it is not whole, and how to have all of it', () => {
  const p = recoveryDiff({ maxBytes: 200 });
  assert.equal(p.truncated, true);
  assert.ok(p.bytes > 200);
  assert.ok(p.diff.length <= 200 && p.diff.endsWith('\n'), 'cut where a line ends');
  assert.match(p.reason, /too long/);
  assert.ok(!/apply with/.test(p.summary));
  git('checkout', '-q', '-b', 'try-it');
  execFileSync('git', [...p.command.replace(/^git /, '').replaceAll('"', '').split(' ')], { cwd: root });
  git('apply', '--check', '--3way', path.join(root, 'recovery.patch'));
  fs.rmSync(path.join(root, 'recovery.patch'));
  git('checkout', '-q', 'main');
  git('branch', '-D', 'try-it');
});

test('text that is not UTF-8 would be damaged in the answer, so it says so', () => {
  git('checkout', '-q', '-b', 'latin', 'main');
  write('menu.txt', Buffer.from('caff\xe8\n', 'latin1'));
  commit('latin-1');
  git('checkout', '-q', 'main');
  const p = recoveryDiff({ branch: 'latin' });
  assert.equal(p.truncated, true);
  assert.match(p.reason, /UTF-8/);
  git('branch', '-D', 'latin');
});

test('a branch that never came from the base says so', () => {
  git('checkout', '-q', '--orphan', 'stranger');
  commit('from nowhere');
  git('checkout', '-q', 'main');
  assert.match(recoveryDiff({ branch: 'stranger' }).reason, /no commit in common/);
  git('branch', '-D', 'stranger');
});

test('a big patch is not an error', () => {
  git('checkout', '-q', '-b', 'big', 'main');
  write('big.txt', lines(300_000));
  commit('big');
  git('checkout', '-q', 'main');
  const p = recoveryDiff({ branch: 'big' });
  assert.deepEqual([p.ok, p.truncated], [true, true]);
  git('branch', '-D', 'big');
});

test('nothing is moved while a run is in progress', () => {
  const id = startIteration('manual');
  const before = git('rev-parse', WORK).toString();
  for (const how of [{}, { force: true }, { dryRun: true }]) {
    const r = parkAndRecut(how);
    assert.deepEqual([r.ok, r.busy], [false, true]);
    assert.match(r.error, /run is in progress/);
  }
  assert.equal(git('rev-parse', WORK).toString(), before);
  assert.deepEqual(listParked(), []);
  updateIteration(id, { status: 'committed' });
});

test('starting again keeps the old commits under another name', () => {
  assert.equal(parkAndRecut().needsForce, true);
  const r = parkAndRecut({ force: true });
  assert.equal(r.ok, true);
  assert.equal(git('rev-parse', WORK).toString(), git('rev-parse', 'main').toString());
  const [parked] = listParked();
  assert.deepEqual([parked.branch, parked.unlandedFiles], [r.parked, ADDED.length]);
  assert.deepEqual([...recoveryDiff({ branch: r.parked }).files].sort(), ADDED);
});

test('a branch whose work has all arrived needs no force, also when the base went further', () => {
  write('elsewhere.txt', 'x\n');
  commit('the base goes on');
  git('checkout', '-q', WORK);
  write('newer.txt', 'one\nwritten on the base later\nand again\n');
  commit('same change here');
  git('checkout', '-q', 'main');
  write('newer.txt', 'one\nwritten on the base later\nand again\n');
  commit('and there');
  assert.equal(unlandedWork().identical, true);
  assert.equal(recoveryDiff().empty, true);
  assert.equal(parkAndRecut().ok, true);
});
