import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { startFakeModel } from './helpers/fakeModel.js';

/** The team that comes with ISL: every project has it, each agent has a manager, and it is called when the work is about what it knows. */
const model = await startFakeModel({ answer: () => '{"points": []}' });
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { closeProjectDb, getAgent, getSetting, initCoreSchema, listAgents, openProjectDb, setSetting, updateAgent } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');

const root = tempDir('team-project');
fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.writeFileSync(path.join(root, 'package.json'), '{"name":"shop"}');
fs.writeFileSync(path.join(root, 'src', 'login.js'), 'export function login(user) {\n  return user;\n}\n');
setActiveProjectConfig({ ...resolveProjectConfig({ id: 'team', codePath: root, baseBranch: 'main' }), productDirs: ['src'], worktreeDir: path.join(tempDir('team-wt'), 'w') });
openProjectDb(path.join(tempDir('team-db'), 'p.db'));
initCoreSchema();

const { seedAgents } = await import('../src/agents/registry.js');
const { TEAM, findPlugins, readGuide, readPlugin } = await import('../src/agents/pluginFolder.js');
const { bringTeam, importPlugin } = await import('../src/agents/plugins.js');
const { PLACES, suits } = await import('../src/agents/teamWork.js');
const { TRADE_GUIDES, colleaguesOf, guideHandlers, guideTools, writersNear } = await import('../src/agents/roles.js');
const { BUILT_IN, loopAgents, specialistsFor, whoElse } = await import('../src/agents/specialists.js');
const { removeAgent } = await import('../src/agents/custom.js');
const { agentsOf, managerOf, reviewAssignments } = await import('../src/core/modelAssignments.js');
const { getQualityGates, setQualityGates } = await import('../src/core/governance.js');
const { askAdvisers, whoAdvises } = await import('../src/iteration/planAdvice.js');
const { secondOpinion } = await import('../src/iteration/planReview.js');
const { matchesAny } = await import('../src/glob.js');
const { NAMES } = await import('../src/managers/policy.js');
const { helperOf } = await import('../src/managers/duties.js');
const { today } = await import('../src/managers/today.js');
const { noteAdvice } = await import('../src/managers/advice.js');
const { startManagers, stopManagers, setManagerEnabled } = await import('../src/managers/index.js');
const { askHelper, mountManagerRoutes } = await import('../src/platform/routes/managerRoutes.js');
const { capabilityFor } = await import('../src/platform/accessPolicy.js');

seedAgents();
const team = readPlugin(TEAM);
const first = bringTeam();
const mine = () => listAgents().filter((a) => a.custom?.plugin);

let managers, server, base;
before(async () => {
  managers = startManagers();
  await new Promise((r) => { setTimeout(r, 300); });
  managers.all.forEach((m) => m.stop());
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.user = { id: 'a', email: 'a@example.test', role: 'admin' }; next(); });
  mountManagerRoutes(app, { wrap: (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message })), managers: () => managers, setManagerEnabled, refresh: () => {} });
  server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  server.keepAliveTimeout = 0;
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.closeAllConnections(); server.close(); stopManagers(); model.close?.(); closeProjectDb(); });

test('the whole team comes in by itself, each with its trade, a manager and its guides', () => {
  assert.ok(team.agents.length >= 80, `${team.agents.length} agents`);
  assert.equal(first.added.length, team.agents.length);
  assert.equal(mine().length, team.agents.length);
  const names = new Set(team.agents.map((a) => a.name));
  const placed = Object.values(PLACES.owners);
  assert.deepEqual([...names].filter((n) => !PLACES.owners[n]), [], 'every one has a manager');
  assert.deepEqual([...Object.keys(PLACES.owners), ...Object.keys(PLACES.called)].filter((n) => !names.has(n)), [], 'and nobody is placed that is not there');
  assert.deepEqual([...new Set(placed)].filter((m) => !NAMES.includes(m)), []);
  for (const a of mine()) {
    assert.ok(NAMES.includes(managerOf(a.id)), `${a.id} belongs to ${managerOf(a.id)}`);
    for (const g of a.custom.guides) assert.ok(readGuide(TEAM, g)?.length > 40, `${a.id} can open ${g}`);
  }
  for (const m of NAMES) assert.ok(agentsOf(m).length, `${m} looks after somebody`);
  assert.equal(agentsOf('Costs').includes('cloud-cost-finops'), true);
  for (const m of NAMES) assert.doesNotThrow(() => reviewAssignments(m));
});

test('it is given once: who was deleted stays away, and who was rewritten keeps the words of the person', () => {
  assert.equal(bringTeam(), null);
  const gone = removeAgent('support-triage');
  updateAgent('prototyping', { systemPrompt: 'Only paper prototypes, and never more than one screen at a time, please.' }, { by: 'me' });
  assert.equal(bringTeam(), null);
  assert.ok(!getAgent('support-triage'));
  // A later version of ISL brings a different team: it says which one was given last.
  setSetting('agents.team', { ...getSetting('agents.team', {}), mark: 'an earlier one' });
  const later = bringTeam();
  assert.deepEqual([later.added, later.kept, later.same], [[], [], team.agents.length - 1], 'the words of the team are the same: theirs stay in use');
  assert.ok(!getAgent('support-triage'));
  assert.match(getAgent('prototyping').systemPrompt, /paper prototypes/);
  gone.putBack();
  const again = importPlugin(TEAM);
  assert.deepEqual([again.added.length, again.kept], [0, []]);
  assert.equal(findPlugins(TEAM)[0].root, TEAM);
});

test('the agents of ISL can open the guides of their trade, and nothing else', async () => {
  assert.deepEqual(Object.keys(TRADE_GUIDES).filter((id) => !BUILT_IN.includes(id)), []);
  for (const [id, guides] of Object.entries(TRADE_GUIDES)) {
    assert.deepEqual(guideTools(id)[0].function.parameters.properties.name.enum, guides);
    for (const g of guides) assert.ok(readGuide(TEAM, g)?.length > 40, `${id} can open ${g}`);
  }
  const { read_guide: open } = guideHandlers('security');
  assert.match(await open({ name: 'threat-modeling' }), /\w{4}/);
  for (const bad of ['tdd-cycle', '../security', 'threat-modeling/../../x', '']) assert.match(String(await open({ name: bad })), /no guide|not|cannot/i);
});

test('the planner hears of the ones the work is about, not of all of them', () => {
  const lines = (work) => whoElse(work).join('\n');
  const writers = mine().filter((a) => a.custom.role === 'writes').map((a) => a.id);
  const named = (text) => writers.filter((id) => new RegExp(`\\b${id}\\b`).test(text));
  assert.deepEqual(named(lines([])), []);
  const infra = named(lines([{ files: ['infra/main.tf'], text: 'Give the bucket a lifecycle rule', feature: false }]));
  assert.deepEqual(infra, ['infrastructure-provisioning']);
  assert.ok(named(lines([{ files: ['Dockerfile'], text: 'Smaller image', feature: false }])).includes('container-orchestration'));
  const all = named(lines([{ files: ['a.tf', 'Dockerfile', 'src/App.jsx', 'src/auth/x.js', 'package.json', 'ios/a.swift'], text: 'api webhook prototype porting manual tracing etl playwright', feature: true }]));
  assert.ok(all.length > 3 && all.length <= 8, `${all.length} at most eight`);
});

test('an agent of the team is considered for the files of its kind, and gets the others when it is named', () => {
  assert.ok(specialistsFor(['infra/main.tf']).includes('infrastructure-provisioning'));
  assert.ok(!specialistsFor(['src/login.js']).includes('infrastructure-provisioning'));
  assert.ok(specialistsFor(['src/login.js'], 'backend-engineer').includes('backend-engineer'));
  assert.ok(!specialistsFor(['infra/main.tf']).includes('iac-architect'), 'who advises writes nothing');
  assert.ok(loopAgents().includes('infrastructure-provisioning') && !loopAgents().includes('iac-architect'));
});

test('an agent can turn to the ones of its manager and to who has a task beside it, not to fifty names', () => {
  const near = writersNear('refactor');
  assert.ok(near.length < 30 && BUILT_IN.every((id) => near.includes(id)), `${near.length} names`);
  assert.ok(near.includes('frontend-engineer') && !near.includes('data-engineer'));
  assert.ok(writersNear('data-engineer').includes('data-engineer'));
  assert.ok(colleaguesOf('refactor').includes('architecture-design-pattern') && !colleaguesOf('refactor').includes('data-engineer'));
  assert.ok(colleaguesOf('refactor', [{ agent: 'data-engineer' }]).includes('data-engineer'));
});

test('what an agent is called for is read in words, not in pieces of them', () => {
  const at = (tags) => ({ globs: [], words: [], facts: [], tags });
  assert.equal(suits(at(['iam']), { text: 'Move the diamond icon' }, matchesAny), 0);
  assert.equal(suits(at(['iam']), { text: 'Tighten the IAM role' }, matchesAny), 2);
  assert.equal(suits(at(['data model']), { text: 'the data-model of an order' }, matchesAny), 2);
  assert.equal(suits(null, { text: 'anything' }, matchesAny), 0);
});

const task = (more) => ({ title: 'Ask for the password again before the email changes', rationale: 'authentication', kind: 'feature', agent: 'security', files: ['src/login.js'], newFiles: [], steps: ['Ask'], ...more });

test('the one the plan is about reads it first, and the second reader decides on what it says', async () => {
  assert.deepEqual(whoAdvises([task()], { most: 1 }).map((r) => r.agent.id), ['threat-modeling']);
  assert.deepEqual(whoAdvises([task({ kind: 'improvement', title: 'Rename a variable', rationale: '', files: ['src/cart.js'] })], { most: 3 }), []);
  const asked = [];
  const answer = { text: '```json\n{"points":[{"task":"[t1]","problem":"The old session stays open","do":"Close the others","sure":90},{"task":"T1","problem":"A guess","sure":20},{"task":"T9","problem":"No such task","sure":99}]}\n```', usage: { promptTokens: 7, evalTokens: 3 } };
  const advisers = (o) => askAdvisers({ ...o, ask: async (r) => { asked.push(r); return answer; } });
  let read;
  const said = await secondOpinion([task()], { advisers, ask: async (r) => { read = r.user; return { data: { tasks: [{ id: 'T1', verdict: 'ok' }] }, usage: { promptTokens: 1, evalTokens: 1 } }; } });
  assert.equal(asked.length, 1);
  assert.match(asked[0].system, /do not write code/);
  assert.match(asked[0].user, /password again/);
  assert.match(read, /\[T1\] threat-modeling: The old session stays open To do: Close the others/);
  assert.doesNotMatch(read, /A guess|No such task/);
  assert.deepEqual(said.advice.map((a) => [a.id, a.points.length, a.points[0].title]), [['threat-modeling', 1, task().title]]);
  assert.deepEqual([said.tokensIn, said.tokensOut, said.tasks.length], [8, 4, 1]);
  assert.equal(getAgent('threat-modeling').custom.called.points, 1);
});

test('one that does not answer stops nothing, and with none asked for nobody is called', async () => {
  const quiet = { warn() {}, info() {} };
  const ids = new Map([['T1', task()]]);
  const broken = await askAdvisers({ tasks: [task()], ids, plan: 'x', logger: quiet, ask: async () => { throw new Error('no line'); } });
  assert.deepEqual([broken.notes, broken.read[0].error, broken.read[0].points], ['', 'no line', []]);
  assert.equal(getQualityGates().advisers, 1);
  setQualityGates({ ...getQualityGates(), advisers: 0 });
  assert.deepEqual((await askAdvisers({ tasks: [task()], ids, plan: 'x', logger: quiet, ask: () => assert.fail('nobody is called') })).read, []);
  setQualityGates({ ...getQualityGates(), advisers: 9 });
  assert.equal(getQualityGates().advisers, 3);
  setQualityGates({ ...getQualityGates(), advisers: '' });
  assert.equal(getQualityGates().advisers, 1);
});

test('the Director does not send the team on rounds: it works when there is work for it', () => {
  const d = managers.byName.Director;
  const guests = mine().filter((a) => a.custom.role === 'writes').map((a) => a.id);
  assert.equal(d.worthiest(guests)?.ref?.startsWith('agent:') ?? false, false);
  assert.equal(d.worthiest([...guests, 'docs']).owner, 'docs');
});

test('a manager offers the one of its agents that can look into what it says, and a person sends it', async () => {
  assert.equal(helperOf('Reliability').id, 'debugging-rca');
  updateAgent('debugging-rca', { enabled: false });
  assert.equal(helperOf('Reliability').id, 'resilience', 'the next one, when it is off');
  updateAgent('debugging-rca', { enabled: true });
  assert.equal(helperOf('Reviews'), null);

  const r = managers.byName.Reliability;
  r._stopped = false;
  r.setBrief({ status: 'watching', headline: 'x', recommendations: ['The same error came back three times.', { text: 'Go and look.', action: { do: 'open', page: 'runs' } }, { text: 'Decide on it.', action: { do: 'open', page: 'proposals' } }], stats: {} });
  assert.deepEqual(r.brief.advice.map((a) => a.helper?.id), ['debugging-rca', 'debugging-rca', undefined], 'nobody can decide in place of a person');
  assert.equal(r.brief.advice[0].action, null, 'nothing a manager could do by itself');
  r._stopped = true;
  assert.ok(today(managers).stuck.advice.some((a) => a.manager === 'Reliability' && a.helper?.id === 'debugging-rca'), 'also on the first page');

  const [a] = noteAdvice('Reliability', ['The same error came back three times.']);
  assert.equal(capabilityFor('POST', `/api/managers/advice/${a.id}`), 'scope.write');
  await assert.rejects(askHelper(a.id, { user: { id: 'v', email: 'v@test', role: 'viewer' }, by: 'v' }), /does not allow/);
  const res = await fetch(`${base}/managers/advice/${a.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'ask' }) });
  const said = await res.json();
  assert.equal(res.status, 200, said.error);
  assert.match(said.said, /debugging-rca|Debug/i);
  assert.equal(said.advice.status, 'open', 'the advice waits for what it finds');
  const [b] = noteAdvice('Reviews', ['Something to read.']);
  await assert.rejects(askHelper(b.id, { user: { role: 'admin', id: 'a' }, by: 'a' }), /nobody this manager looks after/);
  noteAdvice('Reliability', []);
  await assert.rejects(askHelper(a.id, { user: { role: 'admin', id: 'a' }, by: 'a' }), /no longer true/);
});
