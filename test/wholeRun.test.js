import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promptOf, startFakeModel } from './helpers/fakeModel.js';

/**
 * A WHOLE RUN, FROM THE PLAN TO THE COMMIT.
 *
 * Every part of a run has its own tests; this is the only place where they work together, on a real
 * repository and with a model that answers what a good one would.
 */

const model = await startFakeModel(); // before anything that loads the configuration
const { tempDir } = await import('./tempDir.js');
const { closeProjectDb, db, openProjectDb } = await import('../src/db.js');
const config = await import('../src/config.js');
const { seedAgents } = await import('../src/agents/registry.js');
const { runIteration } = await import('../src/iteration/engine.js');
const { setQualityGates } = await import('../src/core/governance.js');
const it = await import('../src/db_iteration.js');

let dir;
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** What the model does, by the kind of answer it was asked for. */
const calls = [];
const TASK = {
  ref: 'T1', title: 'Refuse a negative price', rationale: 'price(-1) gives a negative total', agent: 'quality', files: ['src/price.js', 'test/price.test.js'], dependsOn: [],
  steps: ['throw when n is below zero', 'add a test'], acceptance: 'price(-1) throws', breaks: [], integration: 'src/cart.js calls it', defect: true, stages: [],
};
const FIXED = "export function price(n) {\n  if (n < 0) throw new RangeError('the price cannot be negative');\n  return n * 3;\n}\n";
const TESTED = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { price } from '../src/price.js';\ntest('triple', () => assert.equal(price(2), 6));\ntest('refuses a negative one', () => assert.throws(() => price(-1), RangeError));\n";
const plan = { tasks: [TASK], work: {} };
const kindOf = (r) => {
  const p = r.format?.properties ?? {};
  if (r.tools?.length) return 'work';
  if (p.tasks?.items?.properties?.agent) return 'plan';
  if (p.tasks) return 'opinion';
  if (p.score) return 'verdict';
  if (p.points) return 'points';
  if (p.items) return 'survey';
  return Object.keys(p).join('+') || 'words';
};
const call = (name, args = {}) => ({ toolCalls: [{ name, args }] });
function worker(request) {
  const said = request.messages.filter((m) => m.role === 'assistant').length;
  const steps = plan.work(promptOf(request));
  return steps[Math.min(said, steps.length - 1)];
}
const usual = () => [
  call('read_file', { path: 'src/price.js' }),
  call('write_file', { path: 'src/price.js', content: FIXED }),
  call('write_file', { path: 'test/price.test.js', content: TESTED }),
  call('run_tests'),
  call('finish', { summary: 'price refuses a negative number' }),
];

before(() => {
  dir = tempDir('whole-run');
  put('package.json', '{ "name": "shop", "type": "module", "scripts": { "test": "node --test" } }\n');
  put('src/price.js', 'export function price(n) {\n  return n * 3;\n}\n');
  put('src/cart.js', "import { price } from './price.js';\nexport const total = (list) => list.map(price).reduce((a, b) => a + b, 0);\n");
  put('src/index.js', "import { total } from './cart.js';\nconsole.log(total([1, 2]));\n");
  put('test/price.test.js', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { price } from '../src/price.js';\ntest('triple', () => assert.equal(price(2), 6));\n");
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'first');
  openProjectDb(path.join(tempDir('whole-run-db'), 'project.db'));
  config.setActiveProjectConfig(config.resolveProjectConfig({ id: 'whole', codePath: dir, baseBranch: 'main' }));
  seedAgents();
});
after(async () => { closeProjectDb(); await model.close(); });
beforeEach(() => {
  calls.length = 0;
  plan.tasks = [TASK];
  plan.work = usual;
  model.answer = (r) => {
    const kind = kindOf(r);
    calls.push(kind);
    if (kind === 'work') return worker(r);
    if (kind === 'plan') return JSON.stringify({ title: 'Prices are checked', theme: 'quality', tasks: plan.tasks });
    if (kind === 'opinion') return JSON.stringify({ tasks: plan.tasks.map((t) => ({ id: t.ref, verdict: 'go', why: 'it is there', steps: [], files: [] })) });
    if (kind === 'verdict') return JSON.stringify({ score: 92, reason: 'It does what it says.' });
    if (kind === 'points') return JSON.stringify({ points: [] });
    if (kind === 'survey') return JSON.stringify({ items: [{ title: 'Refuse a negative price', description: 'price takes any number', file: 'src/price.js', priority: 90, kind: 'fix' }] });
    return '{}';
  };
});

test('a run goes from the plan to a commit on the work branch, and main does not move', async () => {
  const main = git('rev-parse', 'main');
  const r = await runIteration({ trigger: 'manual' });
  assert.equal(r.status, 'committed', r.error);
  assert.equal(git('rev-parse', 'main'), main);
  assert.match(git('show', `${r.commitSha}:src/price.js`), /RangeError/);
  assert.equal(it.getIteration(r.iterationId).status, 'committed');
});

/* ------------------------------ when something goes wrong ------------------------------ */

const NAMED = { ref: 'T2', title: 'Give the shop a name', rationale: 'the page has no title', agent: 'quality', files: ['src/index.js'], dependsOn: [], steps: ['export the name', 'print it'], acceptance: 'the name is printed', breaks: [], integration: '', defect: false, stages: [] };
const naming = () => [
  call('read_file', { path: 'src/index.js' }),
  call('write_file', { path: 'src/index.js', content: "import { total } from './cart.js';\nconst name = 'Corner shop';\nconsole.log(name, total([1, 2]));\n" }),
  call('finish', { summary: 'the shop has a name' }),
];
const BROKEN = "export function price(n) {\n  return n * 4;\n}\n";
const breaking = () => [
  call('read_file', { path: 'src/price.js' }),
  call('write_file', { path: 'src/price.js', content: BROKEN }),
  call('finish', { summary: 'the price is right now' }),
];
const about = (p, title) => p.includes(`TASK (improvement): ${title}`) || p.includes(`TASK (feature): ${title}`) || p.includes(`TASK (fix): ${title}`);
const isRepair = (p) => p.includes('Your previous attempt at this exact task failed');
const taskRows = (id) => db.prepare('SELECT title, status, error FROM tasks WHERE iteration_id = ? ORDER BY id').all(id);
const WRONG = { ...TASK, title: 'Raise the price', rationale: 'it is too low', files: ['src/price.js'], defect: false, acceptance: 'the price is higher' };
let landed = 0;
const fresh = () => { git('update-ref', `refs/heads/${config.iteration.workBranch}`, 'main'); landed++; };

test('whoever breaks a test is told which one, corrects it, and the change lands whole', async () => {
  fresh();
  const seen = [];
  plan.tasks = [WRONG, NAMED];
  plan.work = (p) => {
    if (about(p, NAMED.title)) return naming();
    if (!isRepair(p)) return breaking();
    seen.push(p);
    return [call('write_file', { path: 'src/price.js', content: "/** Three of them. */\nexport function price(n) {\n  return n * 3;\n}\n" }), call('finish', { summary: 'three again' })];
  };
  const r = await runIteration({ trigger: 'manual' });
  assert.equal(r.status, 'committed', r.error);
  assert.match(seen[0], /Tests that passed before this change fail now/);
  assert.match(seen[0], /What was said about it:\n<<<DATA[\s\S]*triple[\s\S]*DATA>>>/, 'the words of the failing test, as information and not as orders');
  assert.match(git('show', `${r.commitSha}:src/price.js`), /n \* 3/);
  assert.match(git('show', `${r.commitSha}:src/index.js`), /Corner shop/);
  assert.deepEqual(taskRows(r.iterationId).map((t) => t.status), ['done', 'done']);
});

test('what cannot be corrected is left out, and the good work lands without it', async () => {
  fresh();
  plan.tasks = [WRONG, NAMED];
  plan.work = (p) => (about(p, NAMED.title) ? naming() : breaking());
  const r = await runIteration({ trigger: 'manual' });
  assert.equal(r.status, 'committed', r.error);
  assert.match(git('show', `${r.commitSha}:src/price.js`), /n \* 3/, 'the price is as it was');
  assert.match(git('show', `${r.commitSha}:src/index.js`), /Corner shop/);
  const rows = taskRows(r.iterationId);
  assert.deepEqual(rows.map((t) => t.status), ['failed', 'done']);
  assert.match(rows[0].error, /left out, so that the rest could go on: Tests that passed before/);
});

test('with nothing else in the run, a change that breaks the tests is refused as before', async () => {
  fresh();
  plan.tasks = [WRONG];
  plan.work = breaking;
  const r = await runIteration({ trigger: 'manual' });
  assert.equal(r.status, 'rolled_back');
  assert.match(r.error, /test veto/);
  assert.equal(calls.filter((c) => c === 'work').length, 6, 'the work, and one correction');
});

test('a mark under its minimum goes back once to who wrote the change', async () => {
  fresh();
  plan.tasks = [NAMED];
  let marks = 0;
  const usually = model.answer;
  model.answer = (r) => (kindOf(r) === 'verdict' && ++marks === 1 ? (calls.push('verdict'), JSON.stringify({ score: 41, reason: 'index.js prints the name before the total and nobody asked for that order.' })) : usually(r));
  const told = [];
  plan.work = (p) => {
    if (!isRepair(p)) return naming();
    told.push(p);
    return [call('write_file', { path: 'src/index.js', content: "import { total } from './cart.js';\nconst name = 'Corner shop';\nconsole.log(total([1, 2]), name);\n" }), call('finish', { summary: 'the total first' })];
  };
  const r = await runIteration({ trigger: 'manual' });
  assert.equal(r.status, 'committed', r.error);
  assert.match(told[0], /nobody asked for that order/);
  assert.match(git('show', `${r.commitSha}:src/index.js`), /total\(\[1, 2\]\), name/);
  assert.equal(marks, 3, 'the review twice, and the security review');
});

test('where every change needs a test, who forgot it is asked for it, and an answer to the reviewer cannot take it away', async () => {
  fresh();
  setQualityGates({ requireTests: true });
  const turns = [];
  let marks = 0;
  plan.tasks = [{ ...NAMED, dependsOn: [] }];
  const usualAnswer = model.answer;
  model.answer = (r) => (kindOf(r) === 'verdict' ? JSON.stringify({ score: ++marks === 1 ? 20 : 95, reason: 'src/index.js: the test proves nothing.' }) : usualAnswer(r));
  plan.work = (p) => {
    turns.push(p);
    if (!isRepair(p)) return naming();
    if (/accepts no change without a test/.test(p)) return [call('write_file', { path: 'test/name.test.js', content: "import { test } from 'node:test';\nimport '../src/index.js';\ntest('it starts', () => {});\n" }), call('finish', { summary: 'with its test' })];
    return [call('delete_file', { path: 'test/name.test.js' }), call('finish', { summary: 'the test is gone' })];
  };
  try {
    const r = await runIteration({ trigger: 'manual' });
    assert.ok(turns.some((p) => /accepts no change without a test/.test(p)), 'asked for the test');
    assert.ok(turns.some((p) => /the test proves nothing/.test(p)), 'the reviewer was answered');
    assert.equal(r.status, 'rolled_back', 'the low mark stands: the answer that took the test away was not kept');
    assert.match(db.prepare('SELECT diff FROM iterations WHERE id = ?').get(r.iterationId).diff, /name\.test\.js/);
  } finally { setQualityGates({ requireTests: false }); }
});

test('a run stopped by a person keeps its work and says so', async () => {
  fresh();
  const stop = new AbortController();
  plan.tasks = [WRONG];
  plan.work = (p) => { stop.abort(); return breaking(p); };
  const r = await runIteration({ trigger: 'manual', signal: stop.signal });
  assert.equal(r.status, 'interrupted');
  assert.match(r.failure.title, /cancelled/);
  assert.equal(it.getIteration(r.iterationId).status, 'interrupted');
});
