import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';

const { pdb } = await import('../src/platform/platformDb.js');
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountBrowserReportRoutes } = await import('../src/platform/routes/browserReportRoutes.js');
const { createSession, createUser } = await import('../src/platform/users.js');

const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountBrowserReportRoutes(app, { wrap: (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } } });
let server, base;
const person = (role) => { const u = createUser({ email: `${randomBytes(4).toString('hex')}@example.test`, role, password: randomBytes(9).toString('hex') }); return { ...u, cookie: `isl_session=${createSession(u.id)}` }; };
const boss = person('admin'), ada = person('user'), bob = person('user');
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const call = async (method, url, { as, body, agent = CHROME } = {}) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'user-agent': agent, ...(as && { cookie: as.cookie }) }, ...(body && { body: JSON.stringify(body) }) });
  return [r.status, await r.json()];
};
const tell = (as, ...reports) => call('POST', '/api/browser-reports', { as, body: { reports } });
const read = async () => (await call('GET', '/api/admin/browser-reports', { as: boss }))[1];

before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); });

test('the same thing that goes wrong again is counted, and so is how many people it happened to', async () => {
  const broken = { kind: 'error', page: 'fleet', what: 'Cannot read properties of undefined', detail: 'TypeError\n    at Fleet (http://localhost/assets/Fleet.js:1:20)' };
  assert.deepEqual(await tell(ada, broken), [200, { on: true }]);
  await tell(ada, broken);
  await call('POST', '/api/browser-reports', { as: bob, body: { reports: [broken] }, agent: 'Mozilla/5.0 Firefox/146.0' });
  const { on, list } = await read();
  assert.equal(on, true);
  assert.equal(list.length, 1);
  const { id, version, firstAt, lastAt, ...r } = list[0];
  assert.deepEqual(r, { ...broken, browsers: ['Chrome', 'Firefox'], people: 2, times: 3, slowestMs: 0 });
  assert.ok(id && version && firstAt <= lastAt);
  // Who it was is nowhere: not by address, not by the number of the account.
  const kept = JSON.stringify(pdb.prepare('SELECT * FROM browser_reports').all());
  for (const u of [ada, bob]) for (const mark of [u.email, u.id]) assert.ok(!kept.includes(mark), mark);
  assert.equal((await call('POST', '/api/admin/browser-reports/forget', { as: boss, body: { ids: [id] } }))[1].list.length, 0);
});

test('what was written in the page does not come with it', async () => {
  const key = `sk-ant-api03-${randomBytes(30).toString('hex')}`;
  await tell(ada,
    { kind: 'error', page: 'settings', what: `No answer for ada@example.test from https://api.example.test/v1?token=${key}`, detail: `Error: ${key}\n  at x (https://isl.example.test/assets/a.js?who=ada:1:2)` },
    { kind: 'error', page: 'settings', what: 'Unexpected token \'h\', "how much we pay Bob" is not valid JSON', detail: 'SyntaxError: "how much we pay Bob" is not valid JSON' },
    { kind: 'answer', page: 'iterations', what: '/api/iterations/42/diff?file=src/secret.js', ms: 5200 },
    { kind: 'answer', page: 'iterations', what: '/api/iterations/43/diff', ms: 9100 });
  const { list } = await read();
  const kept = JSON.stringify(list);
  for (const theirs of [key, 'ada@example.test', 'secret.js', 'who=ada', 'pay Bob']) assert.ok(!kept.includes(theirs), theirs);
  const answer = list.find((r) => r.kind === 'answer');
  assert.deepEqual([answer.what, answer.times, answer.slowestMs], ['/api/iterations/:id/diff', 2, 9100]);
  await call('POST', '/api/admin/browser-reports/forget', { as: boss, body: { ids: list.map((r) => r.id) } });
});

test('what is not a report is left out, and one person cannot fill the list', async () => {
  for (const strange of [null, 'x', { kind: 'spy', page: 'fleet', what: 'x' }, { kind: 'error', page: '<b>', what: 'x' }, { kind: 'error', page: 'fleet' }]) assert.equal((await tell(bob, strange))[0], 200);
  assert.equal((await call('POST', '/api/browser-reports', { as: bob, body: { reports: 'all' } }))[0], 200);
  assert.equal((await read()).list.length, 0);
  for (let i = 0; i < 6; i++) await tell(bob, ...Array.from({ length: 30 }, (_, n) => ({ kind: 'error', page: 'fleet', what: `Error ${String.fromCharCode(97 + i)}${String.fromCharCode(97 + n)}` })));
  const { list } = await read();
  assert.ok(list.length > 0 && list.length <= 60, String(list.length));
});

test('only who looks after ISL reads them and decides whether they are collected', async () => {
  assert.equal((await tell(null, { kind: 'freeze', page: 'fleet', ms: 900 }))[0], 401);
  assert.equal((await call('GET', '/api/admin/browser-reports', { as: ada }))[0], 403);
  assert.equal((await call('PUT', '/api/admin/browser-reports', { as: ada, body: { on: false } }))[0], 403);
  assert.equal((await call('POST', '/api/admin/browser-reports/forget', { as: ada, body: { ids: [] } }))[0], 403);
  const before = (await read()).list.length;
  assert.equal((await call('PUT', '/api/admin/browser-reports', { as: boss, body: { on: false } }))[1].on, false);
  assert.deepEqual(await tell(ada, { kind: 'freeze', page: 'fleet', ms: 900 }), [200, { on: false }]);
  assert.equal((await read()).list.length, before);
  await call('PUT', '/api/admin/browser-reports', { as: boss, body: { on: true } });
});

test('one that has not happened for a month is no longer kept', async () => {
  pdb.prepare('UPDATE browser_reports SET last_at = last_at - ?').run(31 * 86_400_000);
  assert.equal((await read()).list.length, 0);
  await tell(ada, { kind: 'freeze', page: 'deploy', ms: 900 });
  assert.equal(pdb.prepare('SELECT COUNT(*) AS n FROM browser_reports').get().n, 1);
});
