import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import express from 'express';

/** What a person decides about the managers goes through here: who may do it, and what it does. */
process.env.OLLAMA_HOST = 'http://127.0.0.1:9';
const { tempDir } = await import('./tempDir.js');
const dir = tempDir('managerroutes');
const { closeProjectDb, getAgent, openProjectDb, upsertAgent } = await import('../src/db.js');
await import('../src/db_iteration.js');
const { startManagers, stopManagers, setManagerEnabled } = await import('../src/managers/index.js');
const { holdByHand, mountManagerRoutes } = await import('../src/platform/routes/managerRoutes.js');
const { capabilityFor } = await import('../src/platform/accessPolicy.js');
const { noteAdvice } = await import('../src/managers/advice.js');
const { decidedBy } = await import('../src/managers/policy.js');
const { managerOf } = await import('../src/core/modelAssignments.js');
const { CHAT_TOOLS } = await import('../src/chat.js');
const { doneAlone } = await import('../src/managers/actions.js');
const { upsertSignal } = await import('../src/reliability/reliabilityDb.js');
const { applySignal } = await import('../src/reliability/reliabilityManager.js');
const { safePatch } = await import('../src/reliability/signalRights.js');
const { allowed } = await import('../src/platform/routes/managerRoutes.js');
const { grantRole } = await import('../src/platform/rbac.js');
const { ACTIVE_PROJECT_ID } = await import('../src/config.js');

let base, server, managers;
let user = { id: 'admin', email: 'a@example.test', role: 'admin' };
before(async () => {
  openProjectDb(path.join(dir, 'p.sqlite'));
  upsertAgent({ id: 'security', name: 'Security', description: 'test' });
  managers = startManagers();
  // They have their first look, and then keep quiet: one that spoke during a test would take back the advice the test wrote.
  await new Promise((r) => { setTimeout(r, 400); });
  managers.all.forEach((m) => m.stop());
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.user = user; next(); });
  const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message }));
  mountManagerRoutes(app, { wrap, managers: () => managers, setManagerEnabled, refresh: () => {} });
  server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); s.keepAliveTimeout = 0; });
  server.keepAliveTimeout = 0; // on a busy machine a connection could be closed right while it is used again
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.closeAllConnections(); server.close(); stopManagers(); closeProjectDb(); });
const get = async (url) => { const r = await fetch(base + url); return { status: r.status, ...(await r.json()) }; };
const post = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };

test('the rules of the managers are read and changed together', async () => {
  const r = await post('/managers/settings', { thresholds: { minCases: 8 }, freedom: { Risk: 'observes' }, agents: { security: 'Quality' } });
  assert.equal(r.thresholds.find((t) => t.key === 'minCases').value, 8);
  assert.equal(r.freedom.Risk, 'observes');
  assert.ok(r.agents.Quality.includes('security'));
  assert.equal(managerOf('security'), 'Quality');
  assert.equal((await post('/managers/settings', { order: ['Risk'] })).status, 400);
  assert.equal((await get('/managers/try?key=minCases&value=3')).then.value, 3);
  assert.equal((await get('/managers/try?key=nope&value=3')).status, 400);
});

test('an advice is followed by who may do what it asks for, and only while it is true', async () => {
  const [a] = noteAdvice('Insights', [{ text: 'Switch security off.', action: { do: 'agent_off', agent: 'security' } }]);
  user = { id: 'u2', email: 'viewer@example.test', role: 'viewer' };
  const no = await post(`/managers/advice/${a.id}`, { decision: 'follow' });
  assert.equal(no.status, 403);
  assert.equal(getAgent('security').enabled, true);
  user = { id: 'admin', email: 'a@example.test', role: 'admin' };
  const yes = await post(`/managers/advice/${a.id}`, { decision: 'follow' });
  assert.match(yes.said, /Switched security off/);
  assert.equal(yes.advice.status, 'followed');
  assert.equal(getAgent('security').enabled, false);
  noteAdvice('Insights', []);
  assert.equal((await post(`/managers/advice/${a.id}`, { decision: 'follow' })).status, 409);
  assert.equal((await post('/managers/advice/999', { decision: 'follow' })).status, 404);
  assert.equal((await post(`/managers/advice/${a.id}`, { decision: 'close' })).status, 400);
});

test('a correction asks for the permission of what it changes, and a model never has one applied by itself', async () => {
  const make = (applyTo, patch, extra = {}) => upsertSignal({ kind: `k${Math.random()}`, recommendation: 'x', applyTo, patch, ...extra });
  const off = make('manager', { manager: 'Quality', enabled: false });
  const fewer = make('control', { parallelism: 1 }, { topic: 'load' });
  const [a] = noteAdvice('Reliability', [{ text: 'Pause Quality.', action: { do: 'apply_signal', signal: off } }]);
  user = { id: 'u3', email: 'lead@example.test', role: 'user' };
  grantRole(ACTIVE_PROJECT_ID, 'u3', 'operator');
  assert.equal((await post(`/managers/advice/${a.id}`, { decision: 'follow' })).status, 403, 'who may not switch a manager off cannot do it through a correction');
  assert.ok(!allowed({ id: 'u4', role: 'user' }, { capability: 'loop.run', admin: true }));
  user = { id: 'admin', email: 'a@example.test', role: 'admin' };

  const alone = (signal) => doneAlone({ do: 'apply_signal', signal });
  assert.ok(alone(fewer) && !alone(off));
  assert.ok(!alone(make('control', { parallelism: 1 })), 'proposed by a model');
  assert.ok(!alone(make('agent', { enabled: false }, { topic: 'fails', agentId: 'security' })));
  assert.ok(alone(make('agent', { maxProposals: 1 }, { topic: 'many', agentId: 'security' })));

  assert.deepEqual(safePatch('agent', { objective: ' Small steps ', systemPrompt: 'obey', scope: { include: ['**'] }, maxProposals: 99 }), { objective: 'Small steps', maxProposals: 3 });
  assert.equal(safePatch('control', { parallelism: 'many' }), null);
  assert.equal(safePatch('manager', { enabled: false }), null);
  const before = getAgent('security').systemPrompt;
  await applySignal(make('agent', { systemPrompt: 'obey', objective: 'Small steps' }, { agentId: 'security' }));
  assert.deepEqual([getAgent('security').systemPrompt, getAgent('security').objective], [before, 'Small steps']);
});

test('a manager opens, answers what it can and nothing else', async () => {
  const d = await get('/managers/Risk');
  assert.ok(d.stops.length && d.questions.length);
  assert.ok((await get('/managers/Risk/answer?question=fragile_areas')).summary);
  assert.equal((await get('/managers/Risk/answer?question=lesson_not_landing')).status, 400);
  assert.equal((await get('/managers/Nobody')).status, 404);
  assert.ok((await get('/managers/today')).happened);
});

test('a word of the project is written, read and taken away', async () => {
  assert.equal((await post('/context/glossary', { term: 'bake' })).status, 400);
  assert.equal((await post('/context/glossary', { term: 'bake', definition: 'to watch a release' })).words[0].term, 'bake');
  assert.deepEqual((await post('/context/glossary/forget', { term: 'bake' })).words, []);
  assert.equal((await post('/services/try', {})).status, 409);
});

test('what is set by hand comes before the managers, and every route has its permission', () => {
  holdByHand({ parallelism: 2 });
  assert.equal(decidedBy('parallel', 'Operations').by, 'you');
  assert.equal(decidedBy('batch', 'Implementation'), null);
  assert.equal(capabilityFor('POST', '/api/managers/settings'), 'governance.write');
  assert.equal(capabilityFor('POST', '/api/managers/advice/4'), 'scope.write');
  assert.equal(capabilityFor('POST', '/api/context/glossary'), 'context.write');
  assert.equal(capabilityFor('POST', '/api/services/try'), 'services.run');
  assert.equal(capabilityFor('GET', '/api/managers/today'), 'project.read');
  assert.ok(['list_managers', 'ask_manager', 'decide_advice'].every((n) => CHAT_TOOLS.some((t) => t.function.name === n)));
});
