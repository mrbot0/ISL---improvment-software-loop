import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * WHAT RELIABILITY REMEMBERS ABOUT A FAILURE, AND WHEN IT LETS GO.
 *
 * It counted the same failure twice, could not say which check had failed, kept its alarm for ever after
 * one bad evening, lost all recurring errors but one, and brought back at the next event the advice the
 * operator had just dismissed.
 */
process.env.OLLAMA_HOST = 'http://127.0.0.1:9'; // no model server: choosing models must not reach a real one
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-reliability-'));
const { openProjectDb, closeProjectDb, upsertAgent, updateAgent, createRun, createProposal, setProposalStatus } = await import('../src/db.js');
const { startIteration, updateIteration, startTask } = await import('../src/db_iteration.js');
const { db } = await import('../src/db.js');
const { emit } = await import('../src/bus.js');
const { log } = await import('../src/logger.js');
const { remember, memoryBlurb } = await import('../src/memory/memoryDb.js');
const { lessonImpact, lessonsNotLanding } = await import('../src/memory/lessonImpact.js');
const { FAILURE_LESSONS } = await import('../src/memory/lessons.js');
const { startManagers, stopManagers, setManagerEnabled } = await import('../src/managers/index.js');
const { applySignal, setSignalStatus } = await import('../src/reliability/reliabilityManager.js');
const { listErrors, listAnomalies, listSignals, errorClusters, upsertSignal } = await import('../src/reliability/reliabilityDb.js');

let mgrs;
let n = 0;
beforeEach(() => {
  stopManagers();
  openProjectDb(path.join(dir, `${n++}.sqlite`));
  for (const id of ['security', 'tests', 'refactor', 'resilience']) upsertAgent({ id, name: id, description: 'test' });
  mgrs = startManagers().byName;
});
after(() => {
  stopManagers();
  closeProjectDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const failed = (iterationId, code = 'tests', title = 'the test suite fails') =>
  emit('iteration.finished', { iterationId, status: 'rolled_back', error: title, failure: { kind: 'implementation', code, title, explanation: 'why' }, resumable: true });

/** Runs in order, oldest first: each entry is a failure code, or null for one that landed. */
function history(codes, { agent = 'refactor', from = 1 } = {}) {
  codes.forEach((code, i) => {
    const id = startIteration('test');
    startTask(id, { kind: 'improvement', title: 't', agent });
    updateIteration(id, code ? { status: 'rolled_back', failureKind: 'implementation', failureCode: code } : { status: 'committed' });
    db.prepare('UPDATE iterations SET started_at = ? WHERE id = ?').run(from + i, id);
  });
}
const taught = (code, at, source = `lesson:${code}`) => {
  const id = remember({ scope: 'global', kind: 'pitfall', title: FAILURE_LESSONS[code].title, content: 'do it differently', source });
  db.prepare('UPDATE memory SET created_at = ? WHERE id = ?').run(at, id);
};
const every = (count, code, k) => Array.from({ length: count }, (_, i) => (i % k === 0 ? code : null));

/* ─────────────────────────────── errors ─────────────────────────────── */

test('a failed check is recorded with its name and its agent', () => {
  emit('verify.finished', { proposalId: 1, agentId: 'tests', ok: false, failed: 'lint' });
  const [e] = listErrors();
  assert.equal(e.message, 'verification failed at lint');
  assert.equal(e.agent_id, 'tests');
});

test('a failure and the log line about it are one error', () => {
  emit('agent.error', { runId: 4, agentId: 'tests', error: 'disk full' });
  log.error('tests', 'run #4 failed: disk full', { agentId: 'tests', runId: 4 });
  assert.equal(listErrors().length, 1);
  log.error('tests', 'something else', { agentId: 'tests' });
  emit('agent.error', { runId: 5, agentId: 'tests', error: 'disk full' });
  assert.equal(listErrors().length, 3, 'two different errors, and the same one happening again, all count');
});

test('a run somebody stopped is not an error, even if the engine logs it as one', () => {
  emit('iteration.finished', { iterationId: 3, status: 'interrupted', error: 'interrupted', failure: { kind: 'interruption', code: 'cancelled', title: 'Interrupted — the run was cancelled', explanation: 'x' }, resumable: true });
  log.error('iteration', '#3 interrupted — Interrupted — the run was cancelled: x', { runId: 3 });
  assert.equal(listErrors().length, 0);
});

/* ─────────────────────────────── anomalies ─────────────────────────────── */

test('a streak is one anomaly, and a change that lands ends the alarm', () => {
  for (let i = 1; i <= 5; i++) failed(i);
  const open = listAnomalies();
  assert.equal(open.length, 1);
  assert.match(open[0].message, /^5 consecutive/);
  assert.equal(mgrs.Reliability.brief.status, 'alert');
  emit('iteration.finished', { iterationId: 6, status: 'committed', total: 90, rolledBack: false, improvements: 1, securityFindings: [] });
  assert.equal(listAnomalies().length, 0);
  assert.notEqual(mgrs.Reliability.brief.status, 'alert', 'it stayed in alarm for good');
});

test('runs that end without touching a file are reported', () => {
  failed(1, 'empty', 'no edits');
  assert.equal(listAnomalies().length, 0);
  failed(2, 'empty', 'no edits');
  assert.match(listAnomalies()[0].message, /2 runs in a row ended without changing a file/);
});

/* ─────────────────────────────── advice ─────────────────────────────── */

test('two recurring errors are two signals', () => {
  for (let i = 0; i < 3; i++) emit('agent.error', { runId: i, error: 'disk full' });
  for (let i = 0; i < 3; i++) emit('agent.error', { runId: i, error: 'certificate expired' });
  mgrs.Reliability.analyze();
  assert.equal(listSignals().filter((s) => s.kind === 'reliability').length, 2, 'the last one overwrote the others');
});

test('answering a recurring error closes it, until it happens again', () => {
  const again = () => { for (let i = 0; i < 3; i++) emit('agent.error', { runId: i, error: 'disk full' }); mgrs.Reliability.analyze(); };
  again();
  setSignalStatus(listSignals()[0].id, 'dismissed');
  mgrs.Reliability.analyze();
  assert.equal(listSignals().length, 0, 'it came back at the next event');
  assert.equal(errorClusters().length, 0);
  again();
  assert.equal(listSignals().length, 1, 'the same error after the answer is news');
});

test('advice that was dismissed, or applied, does not come back at the next event', async () => {
  const reject = (agentId) => setProposalStatus(createProposal({ runId: createRun(agentId, 'test'), agentId, title: 'p', files: [{ path: 'a' }], severity: 'low' }), 'rejected');
  for (let i = 0; i < 4; i++) { reject('security'); reject('tests'); }
  mgrs.Reliability.analyze();
  const [a, b] = listSignals().filter((s) => s.kind === 'disable');
  assert.ok(a && b);
  setSignalStatus(a.id, 'dismissed');
  await applySignal(b.id);
  mgrs.Reliability.analyze();
  assert.equal(listSignals().filter((s) => s.kind === 'disable').length, 0);
});

test('advice that is no longer true leaves the list; what a model proposed stays', () => {
  upsertSignal({ agentId: 'tests', kind: 'objective', recommendation: 'from the advisor' });
  for (let i = 0; i < 4; i++) setProposalStatus(createProposal({ runId: createRun('security', 'test'), agentId: 'security', title: 'p', files: [{ path: 'a' }], severity: 'low' }), 'rejected');
  mgrs.Reliability.analyze();
  assert.equal(listSignals().length, 2);
  updateAgent('security', { enabled: false });
  mgrs.Reliability.analyze();
  assert.deepEqual(listSignals().map((s) => s.recommendation), ['from the advisor']);
});

test('switching off a manager that does not exist is an error, not a success', async () => {
  const id = upsertSignal({ kind: 'reliability', recommendation: 'x', applyTo: 'manager', patch: { manager: 'Nobody', enabled: false } });
  await assert.rejects(applySignal(id), /Unknown manager: Nobody/);
  assert.equal(listSignals().length, 1);
});

/* ─────────────────────────────── lessons ─────────────────────────────── */

test('a lesson is judged on the latest runs, so one that is forgotten stops counting as learned', () => {
  history(every(10, 'empty', 2), { from: 1 });
  taught('empty', 100);
  history(Array(35).fill(null), { from: 101 });
  assert.equal(lessonImpact()[0].verdict, 'learned');
  assert.equal(memoryBlurb(), '', 'a learned lesson leaves room for the others');
  history(every(30, 'empty', 2), { from: 200 });
  assert.notEqual(lessonImpact()[0].verdict, 'learned', 'the window never moved past the first runs');
  assert.match(memoryBlurb(), /do it differently/);
});

test('a lesson the engine taught is measured too', () => {
  history(every(10, 'dead-code', 5), { from: 1 });
  taught('dead-code', 100, 'engine:dead-code');
  history(every(10, 'dead-code', 2), { from: 101 });
  const [l] = lessonsNotLanding();
  assert.equal(l.verdict, 'not-landing');
  assert.equal(l.agent, 'refactor');
});

test('a lesson that does not land goes to the manager of the agent, which answers and tells a person', () => {
  history(every(10, 'refactor-duplication', 5), { from: 1 });
  taught('refactor-duplication', 100);
  history(every(10, 'refactor-duplication', 2), { from: 101 });
  mgrs.Reliability.analyze();
  mgrs.Reliability.analyze();

  const owner = mgrs.Implementation; // it answers for `refactor`
  assert.equal(owner.inbox({ kind: 'request', limit: 20 }).filter((m) => m.payload.ask === 'lesson_not_landing').length, 1, 'handed over once');
  owner._publish();
  assert.ok(owner.brief.needs.some((x) => x.who === 'you' && /refactor.*from 20% to 50%/s.test(x.what)), JSON.stringify(owner.brief.needs));
  const asked = mgrs.Reliability.brief.asks.find((q) => q.to === 'Implementation');
  assert.equal(asked.status, 'answered');
  assert.match(asked.answer, /found by a person/);
  assert.ok(listSignals().some((s) => s.kind === 'lesson' && s.agentId === 'refactor'));
  assert.equal(mgrs.Reliability.brief.stats.lessonsNotLanding, 1);

  // It starts working: the manager lets it go and the signal leaves the list.
  history(Array(30).fill(null), { from: 200 });
  mgrs.Reliability.analyze();
  owner._publish();
  assert.ok(!owner.brief.needs.some((x) => /refactor/.test(x.what)));
  assert.ok(!listSignals().some((s) => s.kind === 'lesson'));
});

test('a lesson about its own agent is not a message Reliability sends to itself', () => {
  history(every(10, 'empty', 5), { from: 1, agent: 'resilience' });
  taught('empty', 100);
  history(every(10, 'empty', 2), { from: 101, agent: 'resilience' });
  mgrs.Reliability.analyze();
  assert.ok(mgrs.Reliability.brief.needs.some((x) => /resilience/.test(x.what)));
  assert.equal(mgrs.Reliability.brief.asks.length, 0);
});

test('when the owner is switched off, the lesson is shown as not answered', () => {
  setManagerEnabled('Implementation', false);
  history(every(10, 'empty', 5), { from: 1 });
  taught('empty', 100);
  history(every(10, 'empty', 2), { from: 101 });
  mgrs.Reliability.analyze();
  assert.ok(mgrs.Reliability.brief.needs.some((x) => x.who === 'Implementation' && /switched off/.test(x.what)));
});
