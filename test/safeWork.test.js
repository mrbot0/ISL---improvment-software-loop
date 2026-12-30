import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig, authCfg } = await import('../src/config.js');
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { lookAsRole, seenAs } = await import('../src/platform/lookAs.js');
const { enforceAccess, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');
const { mountPlatformRoutes } = await import('../src/platform/routes.js');
const { allNotices, noticesNow, saveNotice } = await import('../src/platform/companyNotices.js');
const { createProject } = await import('../src/platform/projects.js');
const { can, closeProject, createRole, grantRole } = await import('../src/platform/rbac.js');
const { setWhoNeedsIt } = await import('../src/platform/secondFactor.js');
const users = await import('../src/platform/users.js');

/** What keeps somebody from losing work, or from doing in one ISL what was meant for another. */
const app = express();
app.use(express.json(), attachUser, lookAsRole, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
mountFeatureRoutes(app, {});
let server, base, shop;
before(async () => {
  shop = createProject({ name: 'Shop', codePath: tempDir('safe') });
  setActiveProjectConfig(resolveProjectConfig(shop));
  openProjectDb(`${tempDir('safe-db')}/agents.db`);
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); closeProjectDb(); });

let n = 0;
function person({ role = null, account = 'viewer', rights } = {}) {
  const password = `${randomBytes(9).toString('hex')}Aa1`; // for an account that lives as long as this test
  const u = users.createUser({ email: `s${++n}@example.test`, name: `Person ${n}`, password, role: account, ...(rights ? { rights } : {}) });
  if (role) grantRole(shop.id, u.id, role);
  return { ...u, password, cookie: `isl_session=${users.createSession(u.id)}` };
}
const call = async (as, method, url, body, more = {}) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(as ? { cookie: as.cookie } : {}), ...more }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => null), cookies: res.headers.getSetCookie() };
};

test('looking as a role gives what that role gets, changes nothing, and is only for who could give it', async () => {
  const admin = person({ account: 'admin' });
  const as = (id) => ({ 'x-isl-as': id });
  const narrow = createRole({ name: 'Reads the scores', capabilities: ['project.read'] });
  const me = (await call(admin, 'GET', '/api/auth/me', null, as(narrow.id))).body.user;
  assert.deepEqual([me.role, me.rights, me.asRole.name, me.email], ['user', [], 'Reads the scores', admin.email]);
  assert.deepEqual((await call(admin, 'GET', '/api/governance/roles', null, as(narrow.id))).body.you.capabilities, ['project.read']);
  assert.equal((await call(admin, 'GET', '/api/governance/audit', null, as(narrow.id))).status, 403, 'what the role does not read');
  assert.equal((await call(admin, 'GET', '/api/admin/users', null, as('owner'))).status, 403, 'a role of a project is not an administrator');
  assert.equal((await call(admin, 'GET', '/api/admin/users')).status, 200, 'and without it everything is as before');
  assert.match((await call(admin, 'POST', '/api/goal', { text: 'x' }, as('owner'))).body.error, /nothing is changed/);
  assert.match((await call(admin, 'POST', '/api/auth/logout', null, as('owner'))).body.error, /nothing is changed/);

  for (const [who, role] of [[person({ role: 'viewer' }), 'viewer'], [person({ role: 'operator' }), 'owner']]) {
    const r = await call(who, 'GET', '/api/auth/me', null, as(role));
    assert.deepEqual([r.status, r.body.notAs], [403, true], 'who cannot give a role cannot put it on');
  }
  assert.equal((await call(admin, 'GET', '/api/auth/me', null, as('nothing'))).status, 403);
  assert.equal((await call(null, 'GET', '/api/auth/me', null, as('owner'))).status, 401);
});

test('a role that is put on is good only in its project, and does not go around what the account still has to do', async () => {
  const other = createProject({ name: 'Books', codePath: tempDir('books') });
  const boss = person({ account: 'admin' });
  closeProject(other.id, boss, true);
  const owner = person({ role: 'owner' }); // of the shop, and of nothing else
  const dressed = seenAs(owner, 'owner');
  assert.deepEqual([can(shop.id, dressed, 'code.read'), can(other.id, owner, 'project.read'), can(other.id, dressed, 'project.read')], [true, false, false]);
  const names = async (more) => (await call(owner, 'GET', '/api/projects', null, more)).body.list.map((p) => p.name).sort();
  assert.deepEqual(await names({ 'x-isl-as': 'owner' }), await names(), 'no project more than without it');

  setWhoNeedsIt('admins', 'test');
  try {
    for (const more of [{}, { 'x-isl-as': 'owner' }]) {
      const r = await call(boss, 'GET', '/api/projects', null, more);
      assert.deepEqual([r.status, r.body.mustEnrol], [403, true], 'an administrator without the second factor sets it up first, whatever they put on');
    }
  } finally { setWhoNeedsIt('nobody', 'test'); }
});

test('a page knows in how long its session ends, and going on ends the one before', async () => {
  const p = person();
  const { endsIn } = (await call(p, 'GET', '/api/auth/me')).body;
  assert.ok(endsIn > authCfg.sessionTtlMs - 60_000 && endsIn <= authCfg.sessionTtlMs, String(endsIn));
  const again = await call(p, 'POST', '/api/auth/login', { email: p.email, password: p.password });
  assert.equal(again.status, 200);
  assert.ok(again.body.endsIn > authCfg.sessionTtlMs - 60_000);
  assert.equal((await call(p, 'GET', '/api/auth/me')).status, 401, 'the one that was about to end');
  const cookie = again.cookies.find((c) => c.startsWith('isl_session=')).split(';')[0];
  assert.equal((await call({ cookie }, 'GET', '/api/auth/me')).status, 200);
  // Somebody else at the same computer: the session of the first one is theirs to close.
  const other = person();
  assert.equal((await call({ cookie }, 'POST', '/api/auth/login', { email: other.email, password: other.password })).status, 200);
  assert.equal((await call({ cookie }, 'GET', '/api/auth/me')).status, 200);
});

test('a message of the company is there from its hour to its end, and only who looks after ISL writes it', async () => {
  const [admin, reader, keeper] = [person({ account: 'admin' }), person({ role: 'viewer' }), person({ rights: ['platform.settings'] })];
  const now = Date.now();
  const HOUR = 3_600_000;
  assert.equal((await call(reader, 'POST', '/api/company-notices', { text: 'Hello' })).status, 403);
  assert.equal((await call(reader, 'GET', '/api/company-notices/all')).status, 403);
  assert.equal((await call(null, 'GET', '/api/company-notices')).status, 401);
  const made = await call(keeper, 'POST', '/api/company-notices', { text: '  Off on\nSaturday ', tone: 'warn', until: now + HOUR, link: 'https://example.test/when' });
  assert.equal(made.status, 201);
  await call(admin, 'POST', '/api/company-notices', { text: 'Later', from: now + 2 * HOUR });
  const seen = (await call(reader, 'GET', '/api/company-notices')).body;
  assert.deepEqual(seen.list.map((m) => [m.text, m.tone, m.link]), [['Off on Saturday', 'warn', 'https://example.test/when']]);
  assert.equal(seen.list[0].by, undefined, 'who wrote it is for who writes them');
  assert.ok(seen.changesIn > 0 && seen.changesIn <= HOUR, 'the page knows when to ask again');
  assert.deepEqual(noticesNow(now + 90 * 60_000).list, []);
  assert.deepEqual(noticesNow(now + 3 * HOUR).list.map((m) => m.text), ['Later']);
  assert.deepEqual((await call(admin, 'GET', '/api/company-notices/all')).body.list.map((m) => m.state), ['waiting', 'shown']);

  const { id } = seen.list[0];
  const same = (await call(admin, 'PUT', `/api/company-notices/${id}`, { tone: 'bad' })).body.list.find((m) => m.text === 'Off on Saturday');
  assert.deepEqual([same.id, same.tone, same.until], [id, 'bad', now + HOUR], 'what is not named stays');
  const other = (await call(admin, 'PUT', `/api/company-notices/${id}`, { text: 'Off on Sunday', until: null })).body.list.find((m) => m.text === 'Off on Sunday');
  assert.ok(other.id !== id && other.until === null, 'other words have not been read by who had put it away');
  for (const [body, why] of [[{ text: ' ' }, /Write the message/], [{ text: 'x'.repeat(401) }, /too long/], [{ text: 'a', tone: 'loud' }, /how much it weighs/], [{ text: 'a', link: 'javascript:alert(1)' }, /begins with https/],
    [{ text: 'a', until: now - 1 }, /before it begins/], [{ text: 'a', from: now - HOUR, until: now - 1 }, /already ended/], [{ text: 'a', until: now + 900 * 86_400_000 }, /within a year/]]) {
    assert.match((await call(admin, 'POST', '/api/company-notices', body)).body.error, why);
  }
  assert.equal((await call(admin, 'DELETE', `/api/company-notices/${other.id}`)).status, 200);
  assert.equal((await call(admin, 'DELETE', `/api/company-notices/${other.id}`)).status, 404);
  for (let i = allNotices().list.length; i < 20; i++) saveNotice(null, { text: `m${i}` }, { by: 'x' });
  assert.throws(() => saveNotice(null, { text: 'one more' }, { by: 'x' }), (e) => e.status === 409);
});

test('which ISL this is can be read before signing in, and what the machine says counts more than a copy of the database', async () => {
  const admin = person({ account: 'admin' });
  const place = async () => (await call(null, 'GET', '/api/look')).body.place;
  assert.equal(await place(), null);
  assert.equal((await call(admin, 'PUT', '/api/look', { place: { name: ' Production ', tone: 'bad' } })).status, 200);
  assert.deepEqual(await place(), { name: 'Production', tone: 'bad', fixed: false });
  await call(admin, 'PUT', '/api/look', { name: 'Acme' });
  assert.equal((await place()).name, 'Production', 'what is not named stays');
  assert.match((await call(admin, 'PUT', '/api/look', { place: { name: 'Test', tone: 'pink' } })).body.error, /Choose the colour/);
  assert.match((await call(admin, 'PUT', '/api/look', { place: { name: 'x'.repeat(21), tone: 'bad' } })).body.error, /too long/);
  process.env.ISL_ENVIRONMENT = 'Test';
  try { assert.deepEqual(await place(), { name: 'Test', tone: 'warn', fixed: true }); } finally { delete process.env.ISL_ENVIRONMENT; }
  await call(admin, 'PUT', '/api/look', { place: null, name: null });
  assert.equal(await place(), null);
});
