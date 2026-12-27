import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';

/** Whole runs in a real repository, with a model that does what each test tells it: what a run leaves behind. */

let model;
let dir;
let repo;
let m;

const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const FILES = {
  'package.json': '{ "name": "x", "type": "module" }\n',
  'src/a.js': 'export const a = 1;\n',
  'src/b.js': 'export const b = 1;\n',
  'src/use.js': "import { a } from './a.js';\nimport { b } from './b.js';\nconsole.log(a, b);\n",
  'src/pay/rates.js': 'export const rate = 1;\n',
  'src/network.js': 'export const host = 1;\nconsole.log(host);\n',
  'src/c.js': "console.log('c');\n",
  'src/d.js': "console.log('d');\n",
  'src/e.js': "console.log('e');\n",
};

before(async () => {
  model = await startFakeModel();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-attack-'));
  repo = path.join(dir, 'repo');
  for (const [f, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), text);
  }
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'first');
  m = {
    ...(await import('../src/db.js')),
    ...(await import('../src/db_iteration.js')),
    ...(await import('../src/iteration/engine.js')),
    ...(await import('../src/core/governance.js')),
    ...(await import('../src/core/reviewQueue.js')),
    config: await import('../src/config.js'),
  };
  m.config.ollama.embedModel = '';
  m.openProjectDb(path.join(dir, 'p.sqlite'));
  const own = m.config.resolveProjectConfig({ id: 'attack', codePath: repo, baseBranch: 'main' });
  m.config.setActiveProjectConfig({ ...own, productDirs: ['src'], codeDirs: ['src'], productWriteGlobs: ['src/**'], worktreeDir: path.join(dir, 'worktrees') });
});

after(async () => {
  m.closeProjectDb();
  await model.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

beforeEach(() => {
  m.db.exec('DELETE FROM settings; DELETE FROM review_queue; DELETE FROM memory; DELETE FROM features; DELETE FROM functions;');
  model.answer = () => '90\nfine';
  model.requests.length = 0;
});

const plan = (tasks) => ({ title: 'A change', theme: '', tasks, byAgent: { quality: tasks.length } });
const task = (title, files, more = {}) => ({ ref: title, kind: 'improvement', title, files, agent: 'quality', area: 'src', steps: [], dependsOn: [], ...more });
const implement = (tasks, more = {}) => m.runIteration({ trigger: 'test', resume: { of: 1, from: 'implement', diff: null, plan: plan(tasks), ...more } });
/** A model that follows a script per task: `steps[title]` is a list of tool calls, or an Error. */
const script = (steps) => {
  const at = {};
  model.answer = (request) => {
    if (!request.tools?.length) return '90\nfine';
    const text = request.messages.find((x) => x.role === 'user').content;
    const title = Object.keys(steps).find((t) => text.includes(`: ${t}`));
    const n = at[title] ?? 0;
    at[title] = n + 1;
    const next = steps[title][n] ?? { name: 'finish', args: { summary: 'done' } };
    if (next instanceof Error) throw next;
    return { toolCalls: [next] };
  };
};
const write = (p, content) => ({ name: 'write_file', args: { path: p, content } });
const finish = (args = {}) => ({ name: 'finish', args: { summary: 'done', ...args } });
const landed = () => git('show', '--name-only', '--format=', m.config.iteration.workBranch).trim().split('\n').filter(Boolean);
const feature = (title, failures = 0) => {
  const id = m.addFeature({ title });
  m.db.prepare('UPDATE features SET failures = ? WHERE id = ?').run(failures, id);
  return id;
};
const featureRow = (id) => ({ ...m.db.prepare('SELECT status, failures FROM features WHERE id = ?').get(id) });

test('work refused for the third time stays out of the queue', async () => {
  const id = feature('unused', 2);
  script({ unused: [write('src/nobody.js', 'export const nobody = 1;\n'), finish(), finish()] });
  const r = await implement([task('unused', ['src/nobody.js'], { featureId: id })]);
  assert.match(r.error, /dead-code veto/);
  assert.deepEqual(featureRow(id), { status: 'deferred', failures: 3 });
});

test('work that was already done is closed, not offered again', async () => {
  const id = feature('exists');
  script({ exists: [finish({ alreadySatisfied: true, summary: 'src/a.js does it' })] });
  const r = await implement([task('exists', ['src/a.js'], { featureId: id })]);
  assert.match(r.error, /already satisfied/);
  assert.equal(featureRow(id).status, 'done');
});

test('a refusal is a refusal whatever the refused file is called', async () => {
  script({ net: [write('src/networkTimeouts.js', 'export const nobody = 1;\n'), finish(), finish()] });
  const r = await implement([task('net', ['src/networkTimeouts.js'])]);
  assert.match(r.error, /dead-code veto/);
  assert.equal(r.failure.kind, 'implementation');
  assert.equal(r.failure.code, 'dead-code');
  assert.equal(r.status, 'rolled_back');
});

test('a plan with nothing but protected files is a failure of the plan, not a dropped connection', async () => {
  m.setProtectedPaths(['src/network.js']);
  const id = feature('net', 2);
  const r = await implement([task('net', ['src/network.js'], { featureId: id })]);
  assert.match(r.error, /protected by the operator/);
  assert.equal(r.failure.kind, 'implementation', r.failure.explanation);
  assert.equal(featureRow(id).status, 'deferred');
});

test('a task cut short leaves nothing half made in the change that lands', async () => {
  script({
    half: [write('src/a.js', 'export const a = 1;\nexport const half = 1;\n'), new Error('model unloaded')],
    whole: [write('src/b.js', 'export const b = 1;\nconsole.log("whole");\n'), finish()],
  });
  const r = await implement([task('half', ['src/a.js']), task('whole', ['src/b.js'], { dependsOn: ['half'] })]);
  assert.equal(r.status, 'committed', r.error);
  assert.deepEqual(landed(), ['src/b.js']);
});

test('a task that waited for one set aside by the operator is told so', async () => {
  m.setProtectedPaths(['src/pay/**']);
  const out = m.setAsideProtected(plan([task('rates', ['src/pay/rates.js']), task('a', ['src/a.js'], { dependsOn: ['rates'] })]));
  assert.deepEqual(out.tasks[0].dependsOn, []);
  assert.match(out.tasks[0].integration || '', /rates.*not in this batch/);
});

test('a run whose model went away does not count against the work', async () => {
  const id = feature('gone', 2);
  script({ gone: [new Error('fetch failed'), new Error('fetch failed'), new Error('fetch failed'), new Error('fetch failed')] });
  const r = await implement([task('gone', ['src/a.js'], { featureId: id })]);
  assert.equal(featureRow(id).failures, 2, r.error);
  assert.equal(r.failure.kind, 'interruption', r.error);
});

test('a restart does not charge again what the first run had already refused', async () => {
  const id = feature('dreamt', 1);
  script({ real: [write('src/a.js', 'export const a = 7;\n'), finish()] });
  const refused = task('dreamt', ['src/not/here.js'], { featureId: id, pathIssue: 'no such folder' });
  const r = await m.runIteration({ trigger: 'test', resume: { of: 1, from: 'implement', diff: null, plan: { ...plan([task('real', ['src/a.js'])]), rejected: [refused] } } });
  assert.equal(r.status, 'committed', r.error);
  assert.equal(featureRow(id).failures, 1);
});

test('braces in a rule', () => {
  m.setProtectedPaths(['**/{*.pem,*.key}', 'src/{pay,bill*}/**']);
  assert.equal(m.protectedViolations(['certs/a.pem']).length, 1);
  assert.equal(m.protectedViolations(['src/billing/x.js']).length, 1);
});

/** The patch of a run that went no further: `edit` is what its agents had written. */
const patchOf = (edit) => {
  const from = git('rev-parse', 'HEAD').trim();
  for (const [f, text] of Object.entries(edit)) fs.writeFileSync(path.join(repo, f), text);
  git('add', '-A');
  const diff = git('diff', '--cached');
  git('reset', '-q', '--hard', from);
  return diff;
};
const replay = (diff, from, tasks, more = {}) => m.runIteration({ trigger: 'test', resume: { of: 1, from, diff, plan: plan(tasks), ...more } });

test('work saved from a failed run comes back whole, however large', async () => {
  const saved = patchOf({ 'src/c.js': `console.log(${JSON.stringify('x'.repeat(1_500_000))});\n` });
  const r = await replay(saved, 'review', [task('big', ['src/c.js'])]);
  // Too long for anybody to read, so it does not land: but it was all there, and it still is for the next try.
  assert.match(r.error, /too long to be read whole \(15001\d\d characters\)/);
  assert.equal(m.getPendingDiff(r.iterationId) === saved, true, 'a patch cut in the middle applies nowhere');
});

test('work that does not come back whole is done again, not graded as it is', async () => {
  const diff = patchOf({ 'src/d.js': "console.log('d2');\n", 'src/e.js': "console.log('e2');\n" }).replace("-console.log('e');", "-console.log('older');");
  script({ again: [write('src/e.js', "console.log('e3');\n"), finish()] });
  const r = await replay(diff, 'review', [task('again', ['src/e.js'])]);
  assert.equal(r.status, 'committed', r.error);
  assert.ok(model.requests.some((q) => q.tools?.length), 'an agent worked on it');
  assert.deepEqual(landed(), ['src/d.js', 'src/e.js'], 'what git could not apply is not left behind as a file');
});

test('a task that is tried again is told how the last run failed, unless the work was not to blame', async () => {
  const told = () => model.requests.filter((q) => q.tools?.length).some((q) => JSON.stringify(q.messages).includes('unused export nobody'));
  const failure = { kind: 'implementation', title: 'New code nobody uses', explanation: 'unused export nobody in src/nobody.js' };
  script({ more: [write('src/a.js', 'export const a = 21;\n'), finish()] });
  await replay(null, 'implement', [task('more', ['src/a.js'])], { failure });
  assert.equal(told(), true);
  model.requests.length = 0;
  script({ more: [write('src/a.js', 'export const a = 22;\n'), finish()] });
  await replay(null, 'implement', [task('more', ['src/a.js'])], { failure: { ...failure, kind: 'interruption' } });
  assert.equal(told(), false);
});
