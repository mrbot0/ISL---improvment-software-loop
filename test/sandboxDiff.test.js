import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeProjectDb, initCoreSchema, openProjectDb } from '../src/db.js';
import '../src/db_iteration.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { applyDiff, createSandbox, removeWorktree, stageProductAndDiff } from '../src/sandbox/worktree.js';
import { applyPlan } from '../src/iteration/promoteAgent.js';
import { verifyAtCommit } from '../src/iteration/promoteRisk.js';
import * as graders from '../src/iteration/graders.js';
import { resolveBin } from '../src/core/resolveBin.js';

/** What a run did is kept as a patch: what is read from the sandbox has to be exactly that. */
let dir;
let repo;
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const commit = (message, files) => {
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); }
  git('add', '-A');
  git('commit', '-qm', message);
  return git('rev-parse', 'HEAD');
};

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-diff-'));
  repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  commit('first', { 'src/a.txt': 'one\ntwo\n\n\n\n', 'src/plain.txt': 'x\n' });
  openProjectDb(path.join(dir, 'p.sqlite'));
  initCoreSchema();
  setActiveProjectConfig({ ...resolveProjectConfig({ id: 'diff', codePath: repo, baseBranch: 'main' }), productDirs: ['src'], worktreeDir: path.join(dir, 'worktrees') });
});
after(async () => { closeProjectDb(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ } });

const inSandbox = async (use) => { const box = await createSandbox([], 'main'); try { return await use(box); } finally { await removeWorktree(box); } };

test('a patch survives being stored: blank last lines, accents, and more than a megabyte', async () => {
  const big = `${'y'.repeat(99)}\n`.repeat(15_000);
  const made = await inSandbox((box) => {
    fs.writeFileSync(path.join(box, 'src/a.txt'), 'one!\ntwo\n\n\n\n');
    fs.writeFileSync(path.join(box, 'src/città.txt'), 'bella\n');
    fs.writeFileSync(path.join(box, 'src/big.txt'), big);
    return stageProductAndDiff(box);
  });
  assert.deepEqual(made.files.sort(), ['src/a.txt', 'src/big.txt', 'src/città.txt']);
  assert.equal(made.additions, 15_002);
  await inSandbox((box) => {
    assert.deepEqual(applyDiff(box, made.diff), { applied: true });
    assert.equal(fs.readFileSync(path.join(box, 'src/a.txt'), 'utf8'), 'one!\ntwo\n\n\n\n');
    assert.equal(fs.readFileSync(path.join(box, 'src/big.txt'), 'utf8') === big, true);
  });
});

test('an option of git is not a commit', async () => {
  await assert.rejects(createSandbox([], '--lock'), /is not a commit/);
});

test('a project with nothing to start and no tests is not called checked', async () => {
  const r = await verifyAtCommit(git('rev-parse', 'HEAD'));
  assert.equal(r.nothingChecked, true, r.error || r.summary);
  assert.match(r.summary, /nothing could be checked/);
});

test('tests that could not run are no mark, not a full one', async (t) => {
  if (resolveBin('cargo')) return t.skip('cargo is installed here, so the tests would run');
  commit('a crate', { 'src/Cargo.toml': '[package]\nname = "x"\n', 'src/src/lib.rs': '' });
  const box = await createSandbox([], 'main');
  try {
    const r = await graders.test({ sandboxRoot: box, changedPaths: ['src/src/lib.rs'] });
    assert.equal(r.score, null);
    assert.match(r.summary, /^Tests not run: cargo is not installed/);
  } finally { await removeWorktree(box); }
});

test('a plan that does not go through leaves no branch behind', async () => {
  git('checkout', '-q', '-b', 'work');
  const one = commit('one', { 'src/plain.txt': 'from work\n' });
  git('checkout', '-q', 'main');
  commit('other', { 'src/plain.txt': 'from main\n' });
  const r = await applyPlan([one]);
  assert.equal(r.ok, false);
  assert.match(r.error, /no longer applies/);
  assert.equal(git('branch', '--list', 'isl-promoted-*'), '');
});
