import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeModel, promptOf } from './helpers/fakeModel.js';

/**
 * What the planner, the surveyor, the documentation verifier and the compliance check actually send to
 * the model, and what they keep when the model does not answer.
 */

let model;
let dir;
let m; // the modules under test, imported after the fake model has an address

const PROFILE = {
  whatItIs: 'A library lending system with holds and branch transfers.',
  areas: [{ name: 'core', path: 'src', responsibility: 'Lending rules' }],
  invariants: ['An item is never lent to two members at once.'],
  risks: ['Closing days are easy to forget.'],
};

before(async () => {
  model = await startFakeModel();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-prompts-'));
  fs.mkdirSync(path.join(dir, 'repo', 'src'), { recursive: true });
  for (const f of ['a.py', 'b.py', 'c.py', 'd.py']) fs.writeFileSync(path.join(dir, 'repo', 'src', f), 'def lend():\n    return 1\n');
  fs.mkdirSync(path.join(dir, 'repo', 'tests'));
  const long = 'x = 1\n'.repeat(80);
  fs.writeFileSync(path.join(dir, 'repo', 'src', 'rates.py'), `# TODO: round once\n${long}try:\n    pay()\nexcept OSError:\n    pass\n`);
  fs.writeFileSync(path.join(dir, 'repo', 'src', 'fines.py'), long);
  fs.writeFileSync(path.join(dir, 'repo', 'tests', 'test_rates.py'), 'def test_rates(): pass\n');
  fs.writeFileSync(path.join(dir, 'repo', 'README.md'), 'See src/gone.py and src/lost.py for the lending rules.\n');
  await import('../src/db_iteration.js');
  m = {
    ...(await import('../src/db.js')),
    ...(await import('../src/db_iteration.js')),
    ...(await import('../src/context/contextDb.js')),
    ...(await import('../src/context/contextManager.js')),
    ...(await import('../src/bestpractices/complianceDb.js')),
    ...(await import('../src/bestpractices/complianceManager.js')),
    config: await import('../src/config.js'),
    plan: (await import('../src/iteration/planner.js')).plan,
    survey: (await import('../src/iteration/surveyor.js')).survey,
    planWaves: (await import('../src/core/scheduler.js')).planWaves,
  };
  m.openProjectDb(path.join(dir, 'p.sqlite'));
  m.initCoreSchema();
  m.useProject = (id) => m.config.setActiveProjectConfig({
    ...m.config.resolveProjectConfig({ id, codePath: path.join(dir, 'repo') }),
    productDirs: ['src'], codeDirs: ['src'], productWriteGlobs: ['src/**'],
  });
});

after(async () => {
  m.closeProjectDb();
  await model.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

beforeEach(() => {
  model.requests.length = 0;
  model.answer = () => '{}';
  m.useProject('one');
  m.db.exec('DELETE FROM functions; DELETE FROM features; DELETE FROM tasks; DELETE FROM iterations; DELETE FROM doc_findings; DELETE FROM compliance_findings; DELETE FROM compliance_runs;');
  m.setProfile(PROFILE);
});

const fn = (file, name = 'lend', weight = 100) => Number(m.db
  .prepare(`INSERT INTO functions (path, name, kind, signature, start_line, loc, complexity, fan_in, todos, weight, status, failures, updated_at)
            VALUES (?, ?, 'function', '()', 0, 0, 1, 0, 0, ?, 'pending', 0, 0)`)
  .run(`src/${file}`, name, weight).lastInsertRowid);

/* ── the planner ──────────────────────────────────────────────────────────── */

test('the second, short request to the planner still says what the project is', async () => {
  fn('a.py');
  model.answer = () => 'I would rather talk about it.';
  await m.plan();

  assert.equal(model.requests.length, 2, 'an answer that cannot be read is asked again once');
  assert.match(promptOf(model.requests[1]), /never lent to two members/, 'the retry keeps the project briefing');
});

test('a task that follows a dropped one is told so, and does not name it any more', async () => {
  const [a, b] = [fn('a.py'), fn('b.py', 'giveBack', 90)];
  model.answer = () => JSON.stringify({ title: 't', tasks: [
    { ref: 'explore:9', title: 'Add the calendar helper', files: ['nowhere/x/y/calendar.py'], steps: [] },
    { ref: `fn:${a}`, title: 'Use the calendar helper', files: ['src/a.py'], dependsOn: ['explore:9'], steps: ['call it'] },
    { ref: `fn:${b}`, title: 'Unrelated', files: ['src/b.py'], dependsOn: [`fn:${a}`], steps: [] },
  ] });
  const { tasks, rejected } = await m.plan();

  assert.equal(rejected.length, 1);
  const use = tasks.find((t) => t.ref === `fn:${a}`);
  assert.deepEqual(use.dependsOn, [], 'nothing is left to wait for');
  assert.match(use.integration, /Add the calendar helper/, 'whoever writes it knows the helper will not be there');
  assert.deepEqual(tasks.find((t) => t.ref === `fn:${b}`).dependsOn, [`fn:${a}`], 'a dependency that exists is kept');
  assert.equal(m.planWaves(tasks, 2).flat().length, tasks.length);
  assert.equal(m.planWaves(tasks, 2).notes, undefined, 'the scheduler has no unknown name to skip');
});

test('a task the model repeats is planned once, and an impossible one takes nobody\'s place', async () => {
  const [a, b] = [fn('a.py'), fn('b.py', 'giveBack', 90)];
  model.answer = () => JSON.stringify({ title: 't', tasks: [
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ ref: `explore:${n}`, title: `Impossible ${n}`, files: [`nowhere/x/y/${n}.py`] })),
    { ref: `fn:${a}`, title: 'Check the dates', files: ['src/a.py'] },
    { ref: `fn:${a}`, title: 'Check the dates again', files: ['src/a.py'] },
    { ref: `fn:${b}`, title: 'Unrelated', files: ['src/b.py'] },
  ] });
  const { tasks } = await m.plan();
  assert.deepEqual(tasks.map((t) => t.title), ['Check the dates', 'Unrelated']);
});

test('what a task removes on purpose is written in the plan, and "none" is not a name', async () => {
  const [a, b] = [fn('a.py'), fn('b.py', 'giveBack', 90)];
  model.answer = () => JSON.stringify({ title: 't', tasks: [
    { ref: `fn:${a}`, title: 'Drop the old way', files: ['src/a.py'], steps: ['x'], breaks: ['lendAll', ' lendAll ', 'None'], acceptance: 'one way to lend' },
    { ref: `fn:${b}`, title: 'Unrelated', files: ['src/b.py'], steps: [], breaks: 'n/a' },
  ] });
  const { tasks } = await m.plan();
  assert.deepEqual(tasks.map((t) => t.breaks), [['lendAll'], []]);
  assert.equal(tasks[0].acceptance, 'one way to lend');
  assert.ok(model.requests[0].format?.properties?.tasks, 'the shape of the plan is asked for');
});

test('the planner reads why the last attempt on a target did not land', async () => {
  const a = fn('a.py');
  const run = Number(m.db.prepare("INSERT INTO iterations (status, error, started_at) VALUES ('rolled_back', 'veto', 0)").run().lastInsertRowid);
  m.db.prepare("INSERT INTO tasks (iteration_id, kind, title, files, function_id, agent, status, error) VALUES (?, 'improvement', 'Rewrite lend', '[]', ?, 'quality', 'failed', 'the closing days were lost')").run(run, a);
  await m.plan();
  assert.match(promptOf(model.requests[0]), /TRIED BEFORE: .*Rewrite lend.*the closing days were lost/);
});

/* ── the surveyor ─────────────────────────────────────────────────────────── */

test('the surveyor gets the briefing its prompt speaks of, and evidence from any language', async () => {
  await m.survey();
  const prompt = promptOf(model.requests[0]);
  assert.match(prompt, /never lent to two members/);
  assert.match(prompt, /Languages: Python/);
  assert.ok(!/javascript/i.test(prompt), 'nothing here is JavaScript');
  assert.match(prompt, /src\/rates\.py:1 — round once/, 'a TODO after a # is a TODO');
  assert.match(prompt, /SWALLOWED ERRORS[^:]*:\n- src\/rates\.py:/);
  const gaps = prompt.split('COVERAGE GAPS')[1].split('\n\n')[0];
  assert.match(gaps, /src\/fines\.py/);
  assert.ok(!gaps.includes('src/rates.py'), 'rates.py has its test in tests/test_rates.py');
});

test('a survey the model did not answer says so', async () => {
  model.answer = () => { throw new Error('no such model'); };
  assert.match((await m.survey()).summary, /did not answer/);
});

/* ── the documentation check ──────────────────────────────────────────────── */

const messages = () => m.listFindings({ onlyOpen: true, limit: 100 }).map((f) => f.message);

test('a documentation check that fails keeps what the last one found', async () => {
  m.addDocFinding({ relPath: null, kind: 'coverage', severity: 'high', message: 'Nothing describes the holds' });
  m.addDocFinding({ relPath: 'README.md', kind: 'stale', severity: 'low', message: 'The opening hours are old' });
  model.answer = () => { throw new Error('no such model'); };
  const r = await m.verifyDocumentation();

  assert.ok(messages().includes('Nothing describes the holds'), 'a failed check says nothing about the holds');
  assert.ok(messages().includes('The opening hours are old'));
  assert.ok(r.incomplete, 'the caller can tell it did not run to the end');
  assert.equal(messages().filter((x) => /no longer exist/.test(x)).length, 1, 'what ISL computes by itself is up to date');

  await m.verifyDocumentation();
  assert.equal(messages().length, 3, 'and a second failure does not pile up copies');
});

test('a documentation check that answers replaces the old findings', async () => {
  m.addDocFinding({ relPath: null, kind: 'coverage', severity: 'high', message: 'Nothing describes the holds' });
  model.answer = () => JSON.stringify({ findings: [{ kind: 'missing', severity: 'low', message: 'No setup guide' }] });
  const r = await m.verifyDocumentation();
  assert.equal(r.incomplete, null);
  assert.ok(messages().includes('No setup guide'));
  assert.ok(!messages().includes('Nothing describes the holds'));
});

test('a documentation check does not write into a project opened in the meantime', async () => {
  m.addDocFinding({ relPath: null, kind: 'coverage', severity: 'high', message: 'Nothing describes the holds' });
  model.answer = () => { m.useProject('two'); return JSON.stringify({ findings: [{ kind: 'missing', severity: 'low', message: 'No setup guide' }] }); };
  await m.verifyDocumentation();
  assert.deepEqual(messages(), ['Nothing describes the holds']);
});

/* ── the compliance check ─────────────────────────────────────────────────── */

const open = () => m.listComplianceFindings({ onlyOpen: true }).map((f) => f.title);

test('a compliance check with no answer keeps the findings and is not a pass', async () => {
  m.addComplianceFinding({ language: 'python', relPath: 'src/a.py', title: 'Bare except', message: 'x' });
  model.answer = () => { throw new Error('no such model'); };
  const r = await m.runComplianceCheck();
  assert.equal(r.score, null);
  assert.ok(r.incomplete);
  assert.deepEqual(open(), ['Bare except']);
  assert.equal(m.lastComplianceRun(), null, 'no run is recorded, so no score of 100 either');
});

test('a compliance check of one language leaves the others alone, and a file with no answer too', async () => {
  let refused = null;
  model.answer = (request) => {
    const file = /FILE: (\S+)/.exec(promptOf(request))[1];
    refused ??= file;
    if (file === refused) throw new Error('refused');
    return '{"violations":[]}';
  };
  await m.runComplianceCheck({ languages: ['python'] });
  fs.writeFileSync(path.join(dir, 'repo', 'x.cbl'), 'STOP RUN.\n');
  m.addComplianceFinding({ language: 'cobol', relPath: 'x.cbl', title: 'Old COBOL', message: 'x' });
  m.addComplianceFinding({ language: 'cobol', relPath: 'gone.cbl', title: 'About a file that is gone', message: 'x' });
  m.addComplianceFinding({ language: 'python', relPath: refused, title: 'Unread', message: 'x' });
  m.addComplianceFinding({ language: 'python', relPath: 'src/elsewhere.py', title: 'Repaired', message: 'x' });
  const r = await m.runComplianceCheck({ languages: ['python'] });
  assert.match(r.incomplete, /1 file/);
  assert.deepEqual(open().sort(), ['Old COBOL', 'Unread']);
});
