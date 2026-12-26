import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';

/** The rules an operator saves, applied to whole runs: a real repository, and a model that says yes to everything. */

let model;
let dir;
let repo;
let m;
let score;

const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const FILES = {
  'src/a.js': 'export const a = 1;\nexport const old = 2;\n',
  'src/use.js': "import { a, old } from './a.js';\nconsole.log(a, old);\n",
  'src/pay/rates.js': 'export const rate = 1;\n',
  'src/lib.go': 'package x\n\nfunc Open() {}\n\nfunc Close() {}\n',
  'src/network.js': 'export const host = 1;\n',
  'src/box.js': 'export class Box {\n  size() { return 1; }\n}\n',
  'src/openBox.js': "import { Box } from './box.js';\nconsole.log(new Box().size());\n",
};

before(async () => {
  model = await startFakeModel({ answer: () => `${score}\nfine` });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-rules-'));
  repo = path.join(dir, 'repo');
  for (const [f, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), text);
  }
  fs.writeFileSync(path.join(repo, 'package.json'), '{ "name": "x", "type": "module" }\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'first');
  // Linked into every sandbox, and part of nobody's change even where no ignore file says so.
  fs.mkdirSync(path.join(repo, 'node_modules/dep'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'node_modules/dep/index.js'), '');

  m = {
    ...(await import('../src/db.js')),
    ...(await import('../src/db_iteration.js')),
    ...(await import('../src/iteration/engine.js')),
    ...(await import('../src/core/governance.js')),
    ...(await import('../src/core/reviewQueue.js')),
    ...(await import('../src/bus.js')),
    config: await import('../src/config.js'),
  };
  m.config.ollama.embedModel = '';
  m.openProjectDb(path.join(dir, 'p.sqlite'));
  const own = m.config.resolveProjectConfig({ id: 'rules', codePath: repo, baseBranch: 'main' });
  m.config.setActiveProjectConfig({ ...own, productDirs: ['src'], codeDirs: ['src'], productWriteGlobs: ['src/**'], worktreeDir: path.join(dir, 'worktrees') });
});

after(async () => {
  m.closeProjectDb();
  await model.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

beforeEach(() => {
  score = 90;
  m.db.exec('DELETE FROM settings; DELETE FROM review_queue; DELETE FROM memory;');
  model.requests.length = 0;
});

/** The patch that these edits make on top of the work branch, or of main before the first run. */
function patchOf(edits, { move = [] } = {}) {
  const wt = path.join(dir, `edit-${Math.random().toString(36).slice(2)}`);
  const from = git('branch', '--list', m.config.iteration.workBranch).trim() ? m.config.iteration.workBranch : 'main';
  git('worktree', 'add', '-q', '--detach', wt, from);
  try {
    for (const [a, b] of move) { fs.mkdirSync(path.dirname(path.join(wt, b)), { recursive: true }); fs.renameSync(path.join(wt, a), path.join(wt, b)); }
    for (const [f, text] of Object.entries(edits)) { fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true }); fs.writeFileSync(path.join(wt, f), text); }
    execFileSync('git', ['add', '-A'], { cwd: wt });
    return execFileSync('git', ['diff', '--cached'], { cwd: wt, encoding: 'utf8' });
  } finally { git('worktree', 'remove', '--force', wt); }
}
const plan = (tasks) => ({ title: 'A change', theme: '', tasks, byAgent: { quality: tasks.length } });
const task = (title, files, more = {}) => ({ ref: title, kind: 'improvement', title, files, agent: 'quality', area: 'src', steps: [], dependsOn: [], ...more });
/** A run that goes straight to the graders with work already done. */
const grade = (diff) => m.runIteration({ trigger: 'test', resume: { of: 1, from: 'review', diff, plan: plan([task('work', ['src/a.js'])]) } });
const edited = (file, extra) => ({ [file]: git('show', `${git('branch', '--list', m.config.iteration.workBranch).trim() ? m.config.iteration.workBranch : 'main'}:${file}`) + extra });
let n = 0;
const small = (file = 'src/a.js') => patchOf(edited(file, `console.log(${++n});\n`));

test('without a saved rule a change lands as it always did', async () => {
  const r = await grade(small());
  assert.equal(r.status, 'committed', r.error);
});

test('the saved minimum score raises the bar of the run, and never lowers it', async () => {
  score = 72;
  m.setKpi({ 'floor.review': 0 });
  assert.equal((await grade(small())).status, 'committed');
  m.setQualityGates({ minScore: 95 });
  const r = await grade(small());
  assert.equal(r.status, 'rolled_back');
  assert.match(r.error, /< threshold 95.*quality gate minScore = 95/);
  m.setKpi({ rollback_threshold: 97 });
  m.setQualityGates({ minScore: 10 });
  assert.match((await grade(small())).error, /< threshold 97/);
  m.setKpi({ rollback_threshold: 60, 'floor.review': 70 });
});

test('a change without a test is refused only when a test is asked for', async () => {
  m.setQualityGates({ requireTests: true });
  const r = await grade(small());
  assert.equal(r.status, 'rolled_back');
  assert.match(r.error, /quality gate requireTests = on/);
  const both = patchOf({ ...edited('src/a.js', 'console.log(7000);\n'), 'src/a.test.js': "import { a } from './a.js';\nif (a !== 1) throw new Error('no');\n" });
  const ok = await grade(both);
  assert.equal(ok.status, 'committed', ok.error);
  const removed = await grade(patchOf({}, { move: [['src/a.test.js', 'src/gone.js']] }));
  assert.match(removed.error, /requireTests/, 'a change that takes a test away does not count as one with a test');
});

test('a saved protected path is refused before anybody is asked to grade it, also when the file is only moved', async () => {
  m.setProtectedPaths(['src/pay/**', 'src/network.js']);
  for (const diff of [small('src/pay/rates.js'), patchOf({}, { move: [['src/pay/rates.js', 'src/rates.js']] }), small('src/network.js')]) {
    model.requests.length = 0;
    const r = await grade(diff);
    assert.equal(r.status, 'rolled_back');
    assert.match(r.error, /protected path/);
    // The words of a file name must not decide what kind of failure it is: network.js is not a dropped connection.
    assert.equal(r.failure.kind, 'implementation');
    assert.match(r.failure.explanation, /src\/(pay|network)/);
    assert.equal(model.requests.length, 0);
  }
});

test('the built-in list lands, waits for a person and is never released by itself', async () => {
  const r = await grade(patchOf({ 'src/migrations/1.sql': 'select 1;\n' }));
  assert.equal(r.status, 'committed', r.error);
  const [item] = m.listReviewQueue();
  assert.equal(item.status, 'pending');
  assert.ok(item.reasons.some((x) => /protected path/.test(x) && x.includes('src/migrations/1.sql')), item.reasons.join('; '));
  assert.deepEqual(item.files, ['src/migrations/1.sql']);
});

test('a break in what other software uses reaches the review, with what broke', async () => {
  const without = patchOf({ 'src/lib.go': 'package x\n\nfunc Open() {}\n' });
  const refused = await grade(without);
  assert.equal(refused.status, 'rolled_back');
  assert.match(refused.error, /regression veto — 1 public item/);

  // The plan said so. It lands, and a person has the last word: a model wrote that plan.
  const r = await m.runIteration({ trigger: 'test', resume: { of: 1, from: 'review', diff: without, plan: plan([task('work', ['src/lib.go'], { breaks: ['Close'] })]) } });
  assert.equal(r.status, 'committed', r.error);
  const [item] = m.listReviewQueue();
  assert.equal(item.status, 'pending');
  assert.ok(item.reasons.some((x) => /declared breaking.*src\/lib\.go/.test(x)), item.reasons.join('; '));
});

test('a change nobody judged is kept, not landed', async () => {
  for (const [silent, how] of [[() => { throw new Error('model busy'); }, /the review was not made — .*model busy/], [() => 'I like it', /answered without a score/]]) {
    model.answer = silent;
    const r = await grade(small());
    assert.equal(r.status, 'interrupted', r.error);
    assert.match(r.error, how);
    assert.equal(r.failure.kind, 'interruption');
    const kept = m.db.prepare('SELECT resumable, resume_from, pending_diff FROM iterations ORDER BY id DESC LIMIT 1').get();
    assert.deepEqual([kept.resumable, kept.resume_from, !!kept.pending_diff], [1, 'review', true]);
  }
  // The review answered, and the security one did not: that alone is enough.
  model.answer = (request) => { if (/security/i.test(request.messages[0].content.slice(0, 200))) throw new Error('gone'); return '{"score": 90, "reason": "fine"}'; };
  const r = await grade(small());
  assert.match(r.error, /the security review was not made/);
  model.answer = () => `${score}\nfine`;
});

test('the reviewer is told what the change was for, and how to tell that it worked', async () => {
  await m.runIteration({ trigger: 'test', resume: { of: 1, from: 'review', diff: small(), plan: plan([task('Faster desk', ['src/a.js'], { rationale: 'it is slow', acceptance: 'one query instead of ten' })]) } });
  const asked = model.requests.map((q) => q.messages.map((x) => x.content).join('\n'));
  const review = asked.find((x) => x.includes('It has worked when'));
  assert.match(review, /Faster desk[\s\S]*it is slow[\s\S]*It has worked when: one query instead of ten/);
  assert.ok(model.requests.some((q) => q.format?.properties?.score), 'the shape of the answer is asked for');
});

test('a class member defined twice by the change is refused', async () => {
  const twice = 'export class Box {\n  size() { return 1; }\n  size() { return 2; }\n}\n';
  model.answer = (request) => {
    if (!request.tools?.length) return '90\nfine';
    return { toolCalls: request.messages.some((x) => x.role === 'tool') ? [{ name: 'finish', args: { summary: 'done' } }] : [{ name: 'write_file', args: { path: 'src/box.js', content: twice } }] };
  };
  const r = await m.runIteration({ trigger: 'test', resume: { of: 1, from: 'implement', diff: null, plan: plan([task('box', ['src/box.js'])]) } });
  model.answer = () => `${score}\nfine`;
  assert.equal(r.status, 'rolled_back', r.error || 'it landed');
  assert.match(r.error, /duplicate-member veto.*src\/box\.js.*Box\.size/);
});

test('a task aimed at a protected path is set aside, and work replayed from before the rule loses only that part', async () => {
  m.setProtectedPaths(['src/pay/**']);
  const out = m.setAsideProtected(plan([task('rates', ['src/pay/rates.js']), task('a', ['src/a.js'])]));
  assert.deepEqual(out.tasks.map((t) => t.title), ['a']);
  assert.match(out.rejected[0].pathIssue, /src\/pay\/rates\.js is protected by the operator \(src\/pay\/\*\*\)/);

  model.answer = (request) => (request.tools?.length ? { toolCalls: [{ name: 'finish', args: { summary: 'done' } }] } : '90\nfine');
  const both = patchOf({ ...edited('src/a.js', `console.log(${++n});\n`), ...edited('src/pay/rates.js', '// x\n') });
  const r = await m.runIteration({ trigger: 'test', resume: { of: 1, from: 'implement', diff: both, plan: plan([task('a', ['src/a.js'])]) } });
  model.answer = () => `${score}\nfine`;
  assert.equal(r.status, 'committed', r.error);
  const landed = git('show', '--name-only', '--format=', m.config.iteration.workBranch).trim().split('\n');
  assert.deepEqual(landed, ['src/a.js'], 'neither the protected file nor the link to the dependencies');
});

test('an interrupted run is a warning, and a refused one teaches under the name the measure reads', async () => {
  const seen = [];
  const listen = (e) => { if (e.type === 'log' || e.level) seen.push(e); };
  m.bus.on('event', listen);
  m.bus.on('log', listen);
  const stop = AbortSignal.abort();
  const r = await m.runIteration({ trigger: 'test', signal: stop, resume: { of: 1, from: 'review', diff: small(), plan: plan([task('work', ['src/a.js'])]) } });
  assert.equal(r.status, 'interrupted');
  const line = seen.filter((e) => /interrupted/i.test(e.message || e.msg || '')).at(-1);
  assert.equal(line?.level, 'warn', JSON.stringify(seen.slice(-3)));

  const unused = await grade(patchOf({ 'src/nobody.js': 'export const nobody = 1;\n' }));
  assert.equal(unused.failure.code, 'dead-code', unused.error);
  const sources = m.db.prepare("SELECT DISTINCT source FROM memory WHERE kind = 'pitfall'").all().map((x) => x.source);
  assert.deepEqual(sources, ['lesson:dead-code']);
  m.bus.off('event', listen);
  m.bus.off('log', listen);
});

test('a fall of the health past the guard is announced once', async () => {
  const seen = [];
  const listen = (e) => { if (e.type === 'health.dropped') seen.push(e); };
  m.bus.on('event', listen);
  m.db.exec('DELETE FROM health_snapshots');
  const snap = (s) => m.db.prepare('INSERT INTO health_snapshots (ts, score, components) VALUES (?, ?, ?)').run(Date.now(), s, '{}');
  snap(99); snap(98);
  assert.equal(m.announceHealthDrop(), false, 'one point is within the guard');
  snap(80);
  assert.equal(m.announceHealthDrop(), true);
  snap(79);
  assert.equal(m.announceHealthDrop(), false, 'already said');
  m.db.exec('DELETE FROM health_snapshots');
  for (let i = 0; i < 3; i++) snap(200);
  await grade(small());
  m.bus.off('event', listen);
  assert.equal(seen.length, 2, 'a run that lands looks at its own snapshot');
  assert.ok(seen[1].drop >= seen[1].guard);
});
