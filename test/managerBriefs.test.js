import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * WHAT A MANAGER TELLS, TO WHOM, AND WHEN IT STOPS.
 *
 * The brief answers three questions (what it sees, what it did, what it needs), it is published when it
 * changes and not every eight seconds, a question to a peer ends as an answer or as "not answered", and
 * nothing a manager knows about one project follows it into the next.
 */
process.env.OLLAMA_HOST = 'http://127.0.0.1:9'; // no model server: choosing models must not reach a real one
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-briefs-'));
const { openProjectDb, closeProjectDb, upsertAgent, createRun, finishRun, createProposal, setProposalStatus, getAllManagerBriefs, listManagerMessages, updateAgent } = await import('../src/db.js');
const { bus, emit } = await import('../src/bus.js');
const { BaseManager } = await import('../src/managers/baseManager.js');
const { startManagers, stopManagers, setManagerEnabled } = await import('../src/managers/index.js');
const { controller } = await import('../src/core/controller.js');
const { listMemory } = await import('../src/memory/memoryDb.js');
const getManagerBrief = (name) => getAllManagerBriefs().find((b) => b.name === name) ?? null;

let mgrs;
let sent; // agents the Director sent to work
const realRunAgent = controller.runAgent;
before(() => { controller.runAgent = (id) => { sent.push(id); return { queued: true }; }; });
beforeEach((t) => {
  stopManagers();
  sent = [];
  controller.timer = null;
  openProjectDb(path.join(dir, `${t.name.replace(/\W+/g, '-').slice(0, 60)}.sqlite`));
  upsertAgent({ id: 'security', name: 'Security', description: 'test' });
  upsertAgent({ id: 'tests', name: 'Tests', description: 'test' });
  mgrs = startManagers().byName;
});
after(() => {
  stopManagers();
  controller.timer = null;
  controller.runAgent = realRunAgent;
  closeProjectDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const heard = (event, fn) => { const got = []; const on = (e) => got.push(structuredClone(e)); bus.on(event, on); try { fn(); } finally { bus.off(event, on); } return got; };
const newProposal = (agentId, status, severity = 'medium') => {
  const id = createProposal({ runId: createRun(agentId, 'test'), agentId, title: 'p', files: [{ path: 'src/a.txt' }], severity });
  setProposalStatus(id, status);
};
class Plain extends BaseManager {
  constructor(name) { super(name, { role: 'test' }); }
}

/* ─────────────────────────────── the loop ─────────────────────────────── */

test('Implementation reacts when the loop is switched on and off', () => {
  mgrs.Implementation.analyze();
  assert.match(mgrs.Implementation.brief.headline, /^Loop idle/);
  controller.timer = 1; // on, without starting a real run
  emit('control.loop', { running: true, intervalSeconds: 60 });
  assert.match(mgrs.Implementation.brief.headline, /^Loop armed/, 'it listened for an event nobody emits');
  assert.equal(mgrs.Implementation.brief.stats.loopRunning, true);
  controller.timer = null;
  emit('control.loop', { running: false });
  assert.match(mgrs.Implementation.brief.headline, /^Loop idle/);
});

test('Operations says why a loop that is on starts nothing', () => {
  controller.timer = 1;
  emit('control.tick', { skipped: 'daily_cap', todayCount: 5, maxPerDay: 5 });
  assert.match(mgrs.Operations.brief.headline, /limit of 5 run\(s\) a day/);
  emit('iteration.started', { iterationId: 1 });
  emit('control.tick', {});
  assert.doesNotMatch(mgrs.Operations.brief.headline, /limit of/);
});

/* ─────────────────────────────── the brief ─────────────────────────────── */

test('a brief says what was observed, what was decided and what is needed', () => {
  const m = new Plain('Alfa');
  m.start();
  m.did('Sent somebody to look.');
  m.setBrief({ status: 'watching', headline: 'Three things are waiting.', recommendations: ['Look at them.'], decided: 'Not touching them.' });
  const b = getManagerBrief('Alfa');
  assert.equal(b.observed, 'Three things are waiting.');
  assert.deepEqual(b.decided.map((d) => d.what), ['Not touching them.', 'Sent somebody to look.']);
  assert.equal(b.decided[0].at, null, 'still in force');
  assert.ok(b.decided[1].at > 0, 'done at a moment');
  assert.deepEqual(b.needs.map(({ who, what }) => ({ who, what })), [{ who: 'you', what: 'Look at them.' }]);
  assert.ok(b.needs[0].id > 0, 'it can be followed, put off or closed');
  // The next brief replaces it: advice that is not repeated is over.
  m.setBrief({ status: 'idle', headline: 'Nothing is waiting.' });
  assert.deepEqual(getManagerBrief('Alfa').needs, []);
  assert.deepEqual(getManagerBrief('Alfa').recommendations, []);
  m.stop();
});

test('every manager publishes the three answers', () => {
  for (const m of Object.values(mgrs)) {
    m.analyze();
    const b = getManagerBrief(m.name);
    assert.ok(b.observed && Array.isArray(b.decided) && Array.isArray(b.needs) && Array.isArray(b.asks), `${m.name} does not`);
    assert.equal(b.enabled, true);
  }
});

test('the same brief is published once, and a different one straight away', () => {
  const m = new Plain('Beta');
  m.start();
  const briefs = heard('manager.brief', () => {
    m.setBrief({ status: 'watching', headline: 'one' });
    m._publish(); // what the timer does every few seconds
    m._publish();
    m.setBrief({ status: 'watching', headline: 'one' });
    m.setBrief({ status: 'watching', headline: 'two' });
  }).filter((e) => e.manager === 'Beta');
  assert.deepEqual(briefs.map((e) => e.brief.headline), ['one', 'two']);
  m.stop();
});

test('a condition that lasts is announced once, and again only when it changes or comes back', () => {
  const alerts = () => listManagerMessages(200).filter((m) => m.from === 'Risk' && m.payload.reason === 'critical_open').length;
  newProposal('security', 'verified', 'critical');
  for (let i = 0; i < 5; i++) mgrs.Risk.analyze();
  assert.equal(alerts(), 1, 'the same alert was sent at every event');
  newProposal('security', 'verified', 'critical');
  mgrs.Risk.analyze();
  assert.equal(alerts(), 2);
});

test('an alarm leaves the memory of the agents when it is over', () => {
  const inMemory = () => listMemory().filter((m) => /does not start/.test(m.title)).length;
  emit('workbench.finished', { iterationId: 1, score: 0, ok: false, summary: 'no entry point' });
  emit('workbench.finished', { iterationId: 1, score: 0, ok: false, summary: 'no entry point' });
  assert.equal(mgrs.Workbench.brief.status, 'alert');
  assert.equal(inMemory(), 1);
  emit('workbench.finished', { iterationId: 2, score: 100, ok: true, summary: 'It runs.' });
  assert.equal(inMemory(), 0, 'every prompt would keep saying that the app does not start');
});

/* ───────────────────────── questions between peers ───────────────────────── */

test('a question nobody can answer ends as not answered, with the reason, where a person sees it', () => {
  const { Quality, Insights } = mgrs;
  const unknown = Quality.ask('Insights', 'the_meaning_of_it_all', {}, { title: 'What is the meaning of it all?' });
  assert.equal(unknown.status, 'unanswered');
  Quality.setBrief({ status: 'watching', headline: 'x' });
  assert.match(getManagerBrief('Quality').needs.find((n) => n.who === 'Insights').what, /meaning of it all\? Not answered: /);
  assert.equal(getManagerBrief('Quality').asks[0].status, 'unanswered');

  const empty = Quality.ask('Insights', 'agents_failing_verification');
  assert.equal(empty.status, 'unanswered', 'no failed proposal: it must say so, not stay silent');
  assert.ok(Insights.inbox({ kind: 'request' }).length >= 2);

  setManagerEnabled('Insights', false);
  const off = Quality.ask('Insights', 'why_no_output', { runs: 3 }, { title: 'Why?' });
  assert.match(off.said, /switched off/);
  const nobody = Quality.ask('Nobody', 'anything');
  assert.match(nobody.said, /no manager called Nobody/);
  assert.ok(listManagerMessages(50).some((m) => m.kind === 'unanswered' && m.to === 'Insights'), 'it must be in the coordination log too');
});

test('a question with no reply at all expires', () => {
  const m = new Plain('Gamma');
  m.start();
  const q = m.ask('Delta', 'anything', {}, { title: 'Anything?' }); // no peer list: it cannot know Delta is not there
  assert.equal(q.status, 'waiting');
  m._publish();
  assert.deepEqual(getManagerBrief('Gamma').needs, [{ who: 'Delta', what: 'Anything?' }]);
  q.at -= 120_000;
  m._publish();
  assert.equal(q.status, 'unanswered');
  assert.match(getManagerBrief('Gamma').needs[0].what, /Not answered: no reply within 60 seconds/);
  m.stop();
});

test('an unanswered question to somebody who is off is not repeated at every event', () => {
  setManagerEnabled('Insights', false);
  for (let i = 0; i < 5; i++) mgrs.Quality.ask('Insights', 'why_no_output', { runs: 3 });
  assert.equal(listManagerMessages(200).filter((m) => m.kind === 'request' && m.payload.ask === 'why_no_output').length, 1);
});

test('Insights leaves the alarm when Quality no longer needs the answer', () => {
  newProposal('security', 'verified');
  for (let i = 0; i < 4; i++) newProposal('security', 'failed');
  mgrs.Quality.analyze();
  mgrs.Insights.analyze();
  assert.equal(mgrs.Insights.brief.status, 'alert');
  for (let i = 0; i < 20; i++) newProposal('tests', 'verified');
  mgrs.Quality.analyze();
  mgrs.Insights.analyze();
  assert.notEqual(mgrs.Insights.brief.status, 'alert', 'a closed question kept it in alarm until twenty messages later');
});

test('zero proposals: Insights tells runs that broke from runs that found nothing', () => {
  for (let i = 0; i < 3; i++) finishRun(createRun('security', 'test'), { status: 'error', error: 'model not reachable' });
  mgrs.Throughput.analyze();
  assert.match(mgrs.Throughput.brief.headline, /3 of the last 3 broke before finishing, 3 with “model not reachable”/);
  assert.match(mgrs.Throughput.brief.recommendations[0], /objectives would not help/);
  for (let i = 0; i < 9; i++) finishRun(createRun('security', 'test'), { status: 'done', summary: 'nothing' });
  mgrs.Throughput.analyze();
  assert.match(mgrs.Throughput.brief.headline, /9 of the last 12 finished normally/);
});

test('Operations asks Reliability what keeps failing and says it', () => {
  controller.timer = 1;
  for (let i = 0; i < 3; i++) emit('agent.error', { runId: i, agentId: 'tests', error: 'disk quota exceeded' });
  assert.equal(mgrs.Operations.brief.status, 'alert');
  assert.match(mgrs.Operations.brief.headline, /3 failures in a row.*disk quota exceeded/);
  emit('agent.finished', { runId: 9, agentId: 'tests', status: 'done' });
  mgrs.Operations.analyze();
  assert.equal(mgrs.Operations.brief.stats.errorStreak, 0);
});

test('a pass that will be retried, or that a person stopped, is not a failure of the fleet', () => {
  emit('agent.error', { agentId: 'tests', jobId: 1, error: 'busy', attempt: 1, maxAttempts: 3, willRetry: true });
  emit('agent.error', { agentId: 'tests', jobId: 1, error: 'cancelled by operator' });
  assert.equal(mgrs.Operations.errorStreak, 0);
});

/* ──────────────────────────────── vetoes ──────────────────────────────── */

test('Risk counts a change the security gate blocked', () => {
  emit('iteration.finished', { iterationId: 7, status: 'rolled_back', error: 'security veto — a password was written in the code', failure: { kind: 'implementation', code: 'security-veto', title: 'x', explanation: 'y' }, resumable: true });
  assert.equal(mgrs.Risk.gateVetoes, 1);
  assert.match(mgrs.Risk.brief.headline, /blocked 1 unsafe change.*a password was written/);
  assert.match(getManagerBrief('Risk').decided[0].what, /blocked a change/);
});

/* ───────────────────────── switched off, stopped, moved ───────────────────────── */

test('a manager that is switched off does not analyse, whoever asks', () => {
  controller.timer = 1;
  setManagerEnabled('Director', false);
  mgrs.Director.analyze(); // what the server does after a project switch
  assert.deepEqual(sent, []);
  assert.equal(getManagerBrief('Director').enabled, false);
  setManagerEnabled('Director', true);
  assert.equal(sent.length, 1);
});

test('the Director does not send an agent the operator switched off', () => {
  controller.timer = 1;
  updateAgent('security', { enabled: false });
  mgrs.Director.analyze();
  assert.deepEqual(sent, ['tests']);
  updateAgent('tests', { enabled: false });
  mgrs.Director.lastDispatch = 0;
  mgrs.Director.analyze();
  assert.deepEqual(sent, ['tests']);
  assert.match(mgrs.Director.brief.recommendations[0], /switched off/);
});

test('another project starts from nothing: no alarm, no question, no memory of the previous one', () => {
  const holder = startManagers();
  emit('project.activated', { projectId: 'one', name: 'one', repoRoot: '/one' });
  emit('workbench.finished', { iterationId: 1, score: 0, ok: false, summary: 'no entry point' });
  const old = holder.byName.Workbench;
  assert.equal(old.brief.status, 'alert');

  emit('project.activated', { projectId: 'one', name: 'one', repoRoot: '/one' });
  assert.equal(holder.byName.Workbench, old, 'opening the same project again must not forget');

  openProjectDb(path.join(dir, 'another.sqlite'));
  emit('project.activated', { projectId: 'two', name: 'two', repoRoot: '/two' });
  assert.equal(startManagers(), holder, 'the server keeps this object');
  assert.notEqual(holder.byName.Workbench, old);
  holder.all.forEach((m) => m.analyze?.());
  old.analyze();
  old.setBrief({ status: 'alert', headline: 'from the project before' });
  assert.equal(getManagerBrief('Workbench').status, 'idle');
  assert.ok(!listMemory().some((m) => m.source === 'alarm:Workbench'), 'the alarm of the other project was written here');
});

test('stopped managers leave no timer and no listener behind', async () => {
  const before = bus.listenerCount('iteration.finished');
  assert.ok(before > 0);
  emit('proposal.created', { proposalId: 1 }); // leaves debounced analyses in flight
  const all = Object.values(mgrs);
  stopManagers();
  assert.equal(bus.listenerCount('iteration.finished'), 0);
  assert.equal(bus.listenerCount('project.activated'), 2, 'only the queue of the orchestrator and the desk of who looks online are left');
  let published = 0;
  const count = () => { published++; };
  bus.on('manager.brief', count);
  all.forEach((m) => m._publish());
  await wait(900);
  bus.off('manager.brief', count);
  assert.equal(published, 0);
});
