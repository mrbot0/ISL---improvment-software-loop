import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * WHAT THE MANAGERS DO WITH WHAT THEY SEE.
 *
 * An advice is a thing with a button, a memory and a result; the numbers behind an alarm belong to a person; two
 * managers never undo each other; and what they judge is the work of these days.
 */
process.env.OLLAMA_HOST = 'http://127.0.0.1:9';
const { tempDir } = await import('./tempDir.js');
const dir = tempDir('managerwork');
const { closeProjectDb, createProposal, createRun, db, getAgent, getSetting, listManagerMessages, openProjectDb, setProposalStatus, setSetting, updateAgent, upsertAgent } = await import('../src/db.js');
await import('../src/db_iteration.js');
const config = await import('../src/config.js');
const { emit } = await import('../src/bus.js');
const { controller } = await import('../src/core/controller.js');
const { BaseManager } = await import('../src/managers/baseManager.js');
const { startManagers, stopManagers } = await import('../src/managers/index.js');
const policy = await import('../src/managers/policy.js');
const advice = await import('../src/managers/advice.js');
const { doAction, isAction, doneAlone, rightsOf } = await import('../src/managers/actions.js');
const measures = await import('../src/managers/measures.js');
const { changesOf, historyOf } = await import('../src/managers/history.js');
const { tryThreshold } = await import('../src/managers/replay.js');
const { QUESTIONS, questionsFor, stopsWithout } = await import('../src/managers/duties.js');
const { blocksOf } = await import('../src/managers/details.js');
const { today } = await import('../src/managers/today.js');
const { goalAnswer, goalProgress, setGoal } = await import('../src/iteration/goal.js');
const { bootTrend, noteBoot } = await import('../src/workbench/bootTimes.js');
const outcomes = await import('../src/reliability/outcomes.js');
const { applySignal, undoSignal } = await import('../src/reliability/reliabilityManager.js');
const { upsertSignal } = await import('../src/reliability/reliabilityDb.js');
const { listMemory } = await import('../src/memory/memoryDb.js');
const { listNotifications } = await import('../src/db_iteration.js');

const DAY = 86_400_000;
const root = path.join(dir, 'app');
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
let mgrs;
let sent;
const real = { runAgent: controller.runAgent, stop: controller.stop };

before(() => {
  for (const [file, text] of Object.entries({
    'src/orders.js': 'export function total(o) { return o.n; }\n',
    'src/a.js': "import { total } from './orders.js';\nexport const a = () => total({ n: 1 });\n",
    'src/b.js': "import { total } from './orders.js';\nexport const b = () => total({ n: 1 });\n",
  })) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  git('init', '-q', '-b', 'main'); git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  const own = config.resolveProjectConfig({ id: 'work', codePath: root, baseBranch: 'main' });
  config.setActiveProjectConfig({ ...own, productDirs: ['.'], codeDirs: ['.'], productWriteGlobs: ['**'] });
});
let n = 0;
beforeEach(() => {
  stopManagers();
  sent = [];
  controller.timer = null;
  controller.runAgent = (id, instruction) => { sent.push({ id, instruction }); return { queued: true }; };
  openProjectDb(path.join(dir, `p${++n}.sqlite`));
  upsertAgent({ id: 'security', name: 'Security', description: 'test' });
  upsertAgent({ id: 'tests', name: 'Tests', description: 'test' });
  mgrs = startManagers().byName;
  for (const m of Object.values(mgrs)) if (m.readMachine) m.readMachine = () => ({ cpuPct: 20, freeMemoryPct: 50, freeMemoryGb: 8, freeDiskGb: 100, diskGb: 500 });
});
after(() => { Object.assign(controller, real); controller.timer = null; stopManagers(); closeProjectDb(); });

const proposal = (agentId, status, { ts = Date.now(), file = 'src/orders.js', severity = 'medium', check = null } = {}) => {
  const id = createProposal({ runId: createRun(agentId, 'test'), agentId, title: 'p', files: [{ path: file }], severity });
  setProposalStatus(id, status);
  db.prepare('UPDATE proposals SET created_at = ?, updated_at = ?, verification = COALESCE(?, verification) WHERE id = ?').run(ts, ts, check && JSON.stringify({ checks: [{ name: 'syntax', ok: true }, { name: check, ok: false }] }), id);
  return id;
};
const iteration = (status, { ts = Date.now(), minutes = 10, tasks = 2, score = null, files = ['src/orders.js'] } = {}) => {
  const { lastInsertRowid: id } = db.prepare('INSERT INTO iterations (status, trigger, started_at, finished_at, total_score) VALUES (?, ?, ?, ?, ?)').run(status, 'test', ts, ts + minutes * 60_000, score);
  for (let i = 0; i < tasks; i++) db.prepare('INSERT INTO tasks (iteration_id, kind, title, files, status, area) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'improvement', 't', JSON.stringify(files), status === 'committed' ? 'done' : 'failed', 'backend');
  return Number(id);
};
const feature = (title, over = {}) => {
  const f = { status: 'pending', created: Date.now(), updated: Date.now(), priority: 50, ...over };
  return Number(db.prepare('INSERT INTO features (title, status, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(title, f.status, f.priority, f.created, f.updated).lastInsertRowid);
};
class Plain extends BaseManager { constructor(name) { super(name, { role: 'test' }); } }
const settled = () => new Promise((r) => { setTimeout(r, 40); });

/* ───────────────────────────── an advice has a life ───────────────────────────── */

test('the same advice with other numbers is one advice, and what was decided about it holds', () => {
  const now = Date.now();
  const [a] = advice.noteAdvice('Risk', ['Review the 3 critical proposal(s).'], now);
  const [b] = advice.noteAdvice('Risk', ['Review the 5 critical proposal(s).'], now + 1000);
  assert.equal(a.id, b.id);
  assert.equal(b.text, 'Review the 5 critical proposal(s).');
  assert.throws(() => advice.decideAdvice(a.id, { decision: 'close' }), /say why/);
  advice.decideAdvice(a.id, { decision: 'close', reason: 'they are of a test' }, now);
  assert.deepEqual(advice.noteAdvice('Risk', ['Review the 6 critical proposal(s).'], now + DAY), [], 'closed with a reason, it does not come back the day after');
  advice.noteAdvice('Risk', [], now + 2 * DAY);
  assert.equal(advice.noteAdvice('Risk', ['Review the 1 critical proposal(s).'], now + 12 * DAY).length, 1, 'gone for ten days: it is a new problem');
});

test('an advice put off comes back on its day, and one that was followed and did not help comes back too', () => {
  const now = Date.now();
  const [a] = advice.noteAdvice('Risk', ['x y'], now);
  advice.decideAdvice(a.id, { decision: 'postpone', days: 3 }, now);
  assert.equal(advice.noteAdvice('Risk', ['x y'], now + 2 * DAY).length, 0);
  assert.equal(advice.noteAdvice('Risk', ['x y'], now + 3 * DAY).length, 1);
  advice.decideAdvice(a.id, { decision: 'follow' }, now + 3 * DAY);
  assert.equal(advice.noteAdvice('Risk', ['x y'], now + 4 * DAY).length, 0, 'it is given the time to work');
  assert.equal(advice.noteAdvice('Risk', ['x y'], now + 6 * DAY).length, 1);
  advice.decideAdvice(a.id, { decision: 'follow' }, now + 6 * DAY);
  advice.noteAdvice('Risk', [], now + 6 * DAY + 1000);
  assert.deepEqual(advice.adviceRecord().Risk, { followed: 2, solved: 1, closed: 0, postponed: 0 });
});

test('every action a manager proposes is in the closed list, and one that is not is refused', async () => {
  await assert.rejects(doAction({ do: 'rm', path: '/' }), /nothing that can be done/);
  await assert.rejects(doAction({ do: 'constructor' }), /nothing that can be done/);
  assert.ok(!isAction({ do: 'toString' }) && !isAction(null));
  updateAgent('tests', { enabled: false });
  await assert.rejects(doAction({ do: 'run_agent', agent: 'tests' }), /tests is switched off/);
  assert.match(await doAction({ do: 'set_parallel', value: 3 }), /Up to 3/);
  assert.equal(controller.maxParallel, 3);
  assert.equal(rightsOf({ do: 'agent_off' }).capability, 'agents.write');
});

/* ───────────────────────────── who decides ───────────────────────────── */

test('a number is changed within its limits, goes back to its own, and says how often it would have rung', () => {
  assert.throws(() => policy.setThresholds({ passRate: 200 }), /from 0 to 100/);
  assert.throws(() => policy.setThresholds({ constructor: 1 }), /no threshold/);
  policy.changePolicy({ thresholds: { passRate: 70 } });
  assert.equal(policy.threshold('passRate'), 70);
  policy.changePolicy({ thresholds: { passRate: null } });
  assert.equal(policy.threshold('passRate'), 50);
  for (let i = 0; i < 4; i++) proposal('security', 'failed', { ts: Date.now() - 20 * DAY });
  for (let i = 0; i < 6; i++) proposal('security', 'verified', { ts: Date.now() - 20 * DAY });
  const r = tryThreshold('passRate', 80);
  assert.equal(r.now.times, 0, '60% is above 50');
  assert.ok(r.then.times >= 12, `it would have rung for two weeks, not ${r.then.times} days`);
  for (const t of policy.policySnapshot().thresholds) assert.ok(Number.isInteger(tryThreshold(t.key, t.value).then.times), t.key);
});

test('who only observes advises nothing; who acts does it, once, and says it', async () => {
  const m = new Plain('Quality');
  m.setBrief({ status: 'watching', headline: 'h', recommendations: [{ text: 'Try three together.', action: { do: 'set_parallel', value: 3 } }] });
  assert.equal(m.brief.advice.length, 1);
  assert.equal(controller.maxParallel, 2, 'it proposes: nothing moves');
  policy.setFreedom({ Quality: 'observes' });
  m.setBrief({ status: 'watching', headline: 'h', recommendations: [{ text: 'Try three together.', action: { do: 'set_parallel', value: 3 } }] });
  assert.deepEqual([m.brief.advice, m.brief.recommendations, m.brief.needs.length], [[], [], 0]);
  policy.setFreedom({ Quality: 'acts' });
  m.setBrief({ status: 'watching', headline: 'h', recommendations: [{ text: 'Try three together.', action: { do: 'set_parallel', value: 3 } }, { text: 'Switch it off.', action: { do: 'agent_off', agent: 'tests' } }] });
  await settled();
  assert.equal(controller.maxParallel, 3);
  assert.match(m._did[0].what, /Up to 3/);
  assert.equal(advice.listAdvice({ manager: 'Quality' }).find((a) => /three/.test(a.text)).by, 'Quality');
  assert.equal(getAgent('tests').enabled, true, 'taking something away is up to a person');
  m.stop();
});

test('of two managers that want different numbers only the one that comes first speaks', () => {
  const first = new Plain('Operations');
  const second = new Plain('Implementation');
  const say = (m, value) => m.setBrief({ status: 'watching', headline: 'h', recommendations: [{ text: `Try ${value} together.`, action: { do: 'set_parallel', value } }] });
  say(first, 1); say(second, 4);
  assert.equal(second.brief.advice.length, 0);
  assert.match(second._says.decided[0], /to Operations, which comes first/);
  policy.setPrecedence(['Implementation', ...policy.NAMES.filter((x) => x !== 'Implementation')]);
  say(second, 4); say(first, 1);
  assert.equal(second.brief.advice.length, 1);
  assert.equal(first.brief.advice.length, 0);
  policy.decideOn('parallel', 'you');
  say(second, 4);
  assert.equal(second.brief.advice.length, 0, 'a person has just decided');
  first.stop(); second.stop();
});

/* ───────────────────────────── what they count ───────────────────────────── */

test('a problem that is over no longer counts, and too few cases are not judged', () => {
  for (let i = 0; i < 8; i++) proposal('security', 'failed', { ts: Date.now() - 40 * DAY });
  for (let i = 0; i < 4; i++) proposal('security', 'rejected');
  mgrs.Quality.analyze(); mgrs.Insights.analyze();
  assert.notEqual(mgrs.Quality.brief.status, 'alert');
  assert.equal(mgrs.Quality.brief.stats.failed, 0);
  assert.equal(mgrs.Insights.brief.stats.worstAgent, null, 'four cases');
  proposal('security', 'rejected');
  mgrs.Insights.analyze();
  assert.equal(mgrs.Insights.brief.stats.worstAgent.id, 'security');
});

test('Quality says which check, where, and gives the cure of that check', () => {
  for (let i = 0; i < 5; i++) proposal('security', 'failed', { check: 'lint' });
  proposal('security', 'failed', { check: 'tests' });
  proposal('security', 'verified');
  mgrs.Quality.analyze();
  assert.equal(mgrs.Quality.brief.stats.mostFailedCheck, 'lint 83%');
  assert.ok(mgrs.Quality.brief.recommendations.some((r) => /“lint” is what stops most of them \(5\)\. It is about form/.test(r)));
  assert.match(mgrs.Quality.answerTo('which_check_fails').summary, /“lint” stops 83%/);
  assert.equal(measures.passRateBy().languages[0].name, 'JavaScript');
  assert.ok(measures.qualityCurve().at(-1).passRate < 20);
});

test('an agent that lands nothing gets an objective to try, that replaces the one of the last time', async () => {
  updateAgent('security', { objective: 'Look for holes.' });
  for (let i = 0; i < 6; i++) proposal('security', 'rejected');
  mgrs.Insights.analyze();
  const a = mgrs.Insights.brief.advice.find((x) => x.action.do === 'agent_objective');
  await doAction(a.action, { by: 'you' });
  const once = getAgent('security').objective;
  assert.match(once, /^Look for holes\.\n\nLearned from your last proposals:\nLeave .+ alone/);
  await doAction(a.action, { by: 'you' });
  assert.equal(getAgent('security').objective, once, 'the lines are not piled up');
});

test('the backlog has an end, or the reason why it has none', () => {
  const old = Date.now() - 30 * DAY;
  feature('first', { created: old, updated: old });
  for (let i = 0; i < 7; i++) feature(`done ${i}`, { status: 'done', created: old });
  for (let i = 0; i < 6; i++) feature(`open ${i}`, { created: old, updated: old });
  assert.equal(measures.backlogForecast().days, 14);
  assert.match(mgrs.Throughput.answerTo('when_will_it_end').summary, /7 entries left, about 14 day/);
  for (let i = 0; i < 9; i++) feature(`new ${i}`);
  assert.equal(measures.backlogForecast().days, null);
  mgrs.Throughput.analyze();
  assert.ok(mgrs.Throughput.brief.recommendations.some((r) => /grows faster than it is worked/.test(r)));
});

test('the size of the runs is compared only when each has been tried enough', () => {
  for (let i = 0; i < 6; i++) iteration('committed', { tasks: 5, minutes: 60 });
  for (let i = 0; i < 4; i++) iteration('committed', { tasks: 2, minutes: 10 });
  assert.equal(measures.bestSize(5), null);
  iteration('committed', { tasks: 2, minutes: 10 });
  const best = measures.bestSize(5);
  assert.equal(best.size, 2);
  assert.equal(measures.usualMinutes(2), 10);
  controller.setBatch({ improvements: 4, features: 1 });
  mgrs.Implementation.analyze();
  assert.deepEqual(mgrs.Implementation.brief.advice.find((a) => a.action.do === 'set_batch').action, { do: 'set_batch', improvements: 1, features: 1 });
});

test('where the work fails, weighed by who depends on it', () => {
  for (let i = 0; i < 3; i++) iteration('rolled_back', { files: ['src/orders.js'] });
  for (let i = 0; i < 3; i++) iteration('rolled_back', { files: ['src/a.js'] });
  const [first] = measures.fragileFiles();
  assert.deepEqual([first.file, first.dependents, first.tests], ['src/orders.js', 2, 0]);
  assert.match(mgrs.Risk.answerTo('fragile_areas').summary, /the work fails most in/);
});

/* ───────────────────────────── what survives ───────────────────────────── */

test('a restart of ISL does not wipe the streaks, the blocks or the last start', () => {
  controller.timer = 1;
  for (let i = 0; i < 3; i++) emit('iteration.finished', { iterationId: i, failure: { kind: 'implementation', code: 'security-veto' }, error: 'security veto — a key' });
  emit('workbench.finished', { iterationId: 3, score: 0, ok: false, checked: true, summary: 'no entry point' });
  controller.timer = null;
  stopManagers();
  mgrs = startManagers().byName;
  assert.equal(mgrs.Operations.errorStreak, 3);
  assert.equal(mgrs.Risk.gateVetoes, 3);
  mgrs.Workbench.analyze();
  assert.equal(mgrs.Workbench.brief.status, 'alert');
  mgrs.Risk.keep('vetoes', [Date.now() - 90 * DAY]);
  assert.equal(mgrs.Risk.gateVetoes, 0, 'what is old no longer counts');
});

test('the loop stops by itself only when a number was given, and starts again with a clean slate', () => {
  let stopped = 0;
  controller.stop = () => { stopped++; controller.timer = null; };
  controller.timer = 1;
  const fail = () => emit('iteration.finished', { iterationId: 1, failure: { kind: 'implementation', code: 'x' } });
  for (let i = 0; i < 4; i++) fail();
  assert.equal(stopped, 0, 'nobody asked for it');
  policy.setThresholds({ stopAfterFailures: 5 });
  fail();
  assert.equal(stopped, 1);
  assert.match(mgrs.Operations.brief.headline, /stopped by itself after 5 failures/);
  controller.timer = 1;
  emit('control.loop', { running: true });
  assert.equal(mgrs.Operations.errorStreak, 0);
  controller.stop = real.stop;
});

test('Operations sees a disk that fills up, and a load that is too much', () => {
  const m = mgrs.Operations;
  m.readMachine = () => ({ cpuPct: 20, freeMemoryPct: 50, freeDiskGb: 2.4, diskGb: 500 });
  m.look();
  assert.match(m.brief.headline, /Only 2\.4 GB of disk/);
  assert.match(m.answerTo('is_the_machine_full').summary, /2\.4 GB/);
  m.looks = Array(5).fill({ cpu: 90, queued: 4, memory: 40 });
  m.analyze();
  assert.deepEqual(m.brief.advice.find((a) => a.action.do === 'set_parallel').action, { do: 'set_parallel', value: 1 });
});

test('an app that takes longer and longer to start is noticed, one slow start is not', () => {
  for (let i = 0; i < 8; i++) noteBoot(i, 3000);
  noteBoot(9, 20_000);
  assert.equal(bootTrend().factor, 1);
  noteBoot(10, 9000); noteBoot(11, 9000);
  mgrs.Workbench.analyze();
  assert.ok(mgrs.Workbench.brief.recommendations.some((r) => /takes 9 seconds to start, 3 times what it used to \(3\)/.test(r)));
});

/* ───────────────────────────── the Director ───────────────────────────── */

test('the Director sends whoever is likely to succeed to what is worth most, and never twice in a day', () => {
  controller.timer = 1;
  for (const id of ['backend', 'quality', 'refactor', 'performance', 'frontend']) upsertAgent({ id, name: id, description: 'test' });
  db.prepare("INSERT INTO functions (path, name, kind, start_line, loc, complexity, fan_in, todos, weight, updated_at) VALUES ('src/orders.js', 'total', 'function', 1, 90, 25, 20, 0, 90, 1)").run();
  mgrs.Director.analyze();
  assert.equal(sent.length, 1);
  assert.match(sent[0].instruction, /<<<DATA[\s\S]*src\/orders\.js#total/, 'what is in the backlog is information, not an order');
  mgrs.Director.lastDispatch = 0;
  mgrs.Director.analyze();
  assert.ok(!/orders\.js/.test(sent[1]?.instruction || ''), 'it has just been sent there');
  policy.setFreedom({ Director: 'proposes' });
  const before = sent.length;
  mgrs.Director.lastDispatch = 0;
  mgrs.Director.analyze();
  assert.equal(sent.length, before);
  assert.equal(mgrs.Director.brief.advice[0].action.do, 'run_agent');
});

test('what waits for days becomes one notification a day, without a word about the project', () => {
  advice.noteAdvice('Risk', ['Review src/secret-plan.js.'], Date.now() - 5 * DAY);
  mgrs.Director.remind(); mgrs.Director.remind();
  const said = listNotifications().filter((x) => /waiting for you/.test(x.title));
  assert.equal(said.length, 1);
  assert.ok(!/secret/.test(JSON.stringify(said)));
});

/* ───────────────────────────── did it help ───────────────────────────── */

test('a correction becomes a lesson only when the figure gets better, and can be put back', async () => {
  updateAgent('security', { objective: 'before' });
  for (let i = 0; i < 6; i++) proposal('security', 'rejected', { ts: Date.now() - DAY });
  const make = (objective) => upsertSignal({ agentId: 'security', kind: 'objective', recommendation: `Try “${objective}”`, applyTo: 'agent', patch: { objective } });
  const id = make('after');
  await applySignal(id, { by: 'you' });
  assert.equal(getAgent('security').objective, 'after');
  const lessons = () => listMemory().filter((m) => m.source === 'reliability:applied').length;
  assert.equal(lessons(), 0, 'nobody knows yet whether it works');
  db.prepare('UPDATE signal_outcomes SET applied_at = applied_at - ? WHERE signal_id = ?').run(DAY / 2, id);
  for (let i = 0; i < 5; i++) proposal('security', 'applied');
  assert.deepEqual(outcomes.judgeTrials().map((o) => o.verdict), ['helped']);
  assert.equal(lessons(), 1);
  await undoSignal(id, { by: 'you' });
  assert.equal(getAgent('security').objective, 'before');
  await assert.rejects(undoSignal(id), /nothing to put back/);
});

/* ───────────────────────────── to be read ───────────────────────────── */

test('the history says when a problem began, not every time a number moved', () => {
  const m = new Plain('Quality');
  for (const [status, headline] of [['watching', 'Pass rate 80%.'], ['watching', 'Pass rate 79%.'], ['alert', 'Only 20% pass.'], ['alert', 'Only 19% pass.']]) m.setBrief({ status, headline, stats: { passRate: 1 } });
  assert.deepEqual(changesOf('Quality').map((c) => c.status), ['alert', 'watching']);
  assert.equal(historyOf('Quality').length, 2);
  m.stop();
});

test('every manager says what stops without it, answers its questions, and opens without failing', () => {
  proposal('security', 'failed'); iteration('committed'); feature('one');
  assert.deepEqual(Object.keys(QUESTIONS).sort(), [...policy.NAMES].sort());
  for (const name of policy.NAMES) {
    mgrs[name].analyze();
    assert.ok(stopsWithout(name).length >= 2, name);
    for (const { key } of questionsFor(name)) {
      const a = mgrs[name].answerTo(key);
      assert.ok(typeof a?.summary === 'string' && a.summary.length > 5, `${name} does not answer ${key}`);
    }
    for (const b of blocksOf(name, mgrs[name].brief)) assert.ok(b.title && ['curve', 'table', 'facts'].includes(b.kind), name);
  }
  assert.equal(mgrs.Risk.answerTo('drop_everything'), null);
  assert.equal(mgrs.Quality.answerTo('lesson_not_landing'), null, 'that one is only for the managers');
  assert.ok(blocksOf('Quality').length >= 3);
});

test('today: what happened, what is stuck, what comes next', () => {
  iteration('committed'); iteration('rolled_back'); feature('the next one', { priority: 90 });
  const t = today(startManagers());
  assert.deepEqual([t.happened.runs, t.happened.landed, t.happened.lost], [2, 1, 1]);
  assert.equal(t.next.queue[0].title, 'the next one');
  assert.ok(t.next.first.headline);
  assert.ok(Array.isArray(t.stuck.items));
});

test('an objective with a figure says how far it is, and corrected in its words it keeps the way done', () => {
  for (let i = 0; i < 10; i++) feature(`f${i}`);
  assert.throws(() => setGoal({ text: 'less', measure: 'backlog', target: 'x' }), /as a number/);
  setGoal({ text: 'less to do', measure: 'backlog', target: 4 });
  assert.equal(goalProgress().pct, 0);
  db.prepare("UPDATE features SET status = 'done' WHERE title IN ('f1', 'f2', 'f3')").run();
  setGoal({ text: 'much less to do', measure: 'backlog', target: 4 });
  assert.equal(goalProgress().pct, 50);
  db.prepare("UPDATE features SET status = 'done' WHERE title IN ('f4', 'f5', 'f6')").run();
  mgrs.Director.analyze();
  assert.ok(goalAnswer().progress.reached);
  assert.ok(mgrs.Director.brief.recommendations.some((r) => /objective is reached/.test(r)));
  setGoal({ text: '' });
  assert.equal(getSetting('projectGoal', null), null);
});

test('Risk tells the change that touches the most from the one with the same severity', () => {
  proposal('security', 'verified', { file: 'src/a.js' });
  proposal('security', 'verified', { file: 'src/orders.js' });
  assert.equal(mgrs.Risk.riskiest().file, 'src/orders.js');
  assert.match(mgrs.Risk.answerTo('riskiest_change').summary, /a file that 2 others use/);
});

test('the coordination log says why somebody asked, also for the questions of these managers', () => {
  const old = Date.now() - DAY;
  iteration('committed', { ts: old }); feature('waiting');
  mgrs.Throughput.analyze();
  assert.match(mgrs.Throughput.brief.headline, /Nothing has run for 6 hours, with 1 entries waiting: the improvement cycle is off/);
  assert.ok(listManagerMessages(50).some((m) => m.payload.ask === 'why_nothing_runs'));
  setSetting('manager.memory.Operations', {});
});
