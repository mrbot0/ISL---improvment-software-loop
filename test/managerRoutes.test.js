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

let base, server, managers;
let user = { id: 'admin', email: 'a@example.test', role: 'admin' };
before(async () => {
  openProjectDb(path.join(dir, 'p.sqlite'));
  upsertAgent({ id: 'security', name: 'Security', description: 'test' });
  managers = startManagers();
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.user = user; next(); });
  const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message }));
  mountManagerRoutes(app, { wrap, managers: () => managers, setManagerEnabled, refresh: () => {} });
  server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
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
  assert.equal(capabilityFor('POST', '/api/context/glossary'), 'backlog.write');
  assert.equal(capabilityFor('POST', '/api/services/try'), 'loop.run');
  assert.equal(capabilityFor('GET', '/api/managers/today'), null);
  assert.ok(['list_managers', 'ask_manager', 'decide_advice'].every((n) => CHAT_TOOLS.some((t) => t.function.name === n)));
});
