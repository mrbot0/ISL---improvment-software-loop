import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { attachUser } from '../src/platform/authMiddleware.js';
import { enforceAccess, requireSession } from '../src/platform/accessPolicy.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import { listAudit, pdb } from '../src/platform/platformDb.js';
import * as users from '../src/platform/users.js';

/** The accounts, through the real routes: who stays an administrator, and what a new password ends. */
const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});

let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const secret = () => randomBytes(9).toString('hex');
const call = async (method, url, body, cookie) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json(), cookie: res.headers.getSetCookie()[0]?.split(';')[0] };
};
const signIn = async (email, password) => (await call('POST', '/api/auth/login', { email, password })).cookie;
const isIn = async (cookie) => (await call('GET', '/api/auth/me', null, cookie)).status === 200;
const audited = (action, target) => listAudit(100).filter((r) => r.action === action && r.target === target);
let count = 0;
const person = (more = {}) => {
  const password = secret();
  return { password, ...users.createUser({ email: `p${++count}@example.test`, password, ...more }) };
};
const root = person({ role: 'admin' });
const rootCookie = () => signIn(root.email, root.password);

test('the last administrator stays one, whatever the new role is called', async () => {
  const cookie = await rootCookie();
  for (const patch of [{ role: 'user' }, { role: 'viewer' }, { role: 'editor' }, { status: 'disabled' }, { status: 'gone' }, { status: 'pending' }]) {
    const r = await call('PATCH', `/api/admin/users/${root.id}`, patch, cookie);
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.deepEqual([users.getUser(root.id).role, users.getUser(root.id).status], ['admin', 'active']);
  }
  const second = person({ role: 'admin' });
  assert.equal((await call('PATCH', `/api/admin/users/${second.id}`, { role: 'viewer' }, cookie)).status, 200, 'not the last one');
  assert.equal((await call('PATCH', `/api/admin/users/${second.id}`, { role: 'editor' }, cookie)).status, 400, 'not a role');
});

test('changing your own password ends the other sessions, keeps this one and is recorded', async () => {
  const p = person();
  const [here, there] = [await signIn(p.email, p.password), await signIn(p.email, p.password)];
  const other = person();
  const elsewhere = await signIn(other.email, other.password);
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'not this one', newPassword: secret() }, here)).status, 400);
  assert.ok(await isIn(there), 'a refused change ends nothing');
  const next = secret();
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: p.password, newPassword: next }, here)).status, 200);
  assert.deepEqual([await isIn(here), await isIn(there), await isIn(elsewhere)], [true, false, true]);
  const [row] = audited('user.password_changed', p.email);
  assert.equal(row.actor, p.email);
  assert.ok(!JSON.stringify(row).includes(next));
});

test('a password reset by an administrator ends every session of that person and is recorded', async () => {
  const p = person();
  const theirs = await signIn(p.email, p.password);
  const cookie = await rootCookie();
  const next = secret();
  assert.equal((await call('PATCH', `/api/admin/users/${p.id}`, { password: next }, cookie)).status, 200);
  assert.deepEqual([await isIn(theirs), await isIn(cookie)], [false, true]);
  assert.equal(audited('user.password_reset', p.email)[0].actor, root.email);
  assert.ok(await signIn(p.email, next));
  assert.equal((await call('PATCH', `/api/admin/users/${p.id}`, { password: 'short' }, cookie)).status, 400, 'nobody could sign in with it');
});

test('a new password does not let a suspended person in, and giving access back does not revive old sessions', async () => {
  const p = person();
  const old = await signIn(p.email, p.password);
  const cookie = await rootCookie();
  const next = secret();
  await call('PATCH', `/api/admin/users/${p.id}`, { status: 'disabled' }, cookie);
  assert.equal((await call('PATCH', `/api/admin/users/${p.id}`, { password: next }, cookie)).body.status, 'disabled');
  assert.equal(await signIn(p.email, next), undefined);
  await call('PATCH', `/api/admin/users/${p.id}`, { status: 'active' }, cookie);
  assert.equal(await isIn(old), false);
  assert.ok(await signIn(p.email, next), 'the new password works once access is given back');
});

test('an invited person who was suspended is invited again, not active without a password', async () => {
  const p = users.createUser({ email: 'invited@example.test' });
  const cookie = await rootCookie();
  await call('PATCH', `/api/admin/users/${p.id}`, { status: 'disabled' }, cookie);
  assert.equal((await call('PATCH', `/api/admin/users/${p.id}`, { status: 'active' }, cookie)).body.status, 'pending');
});

test('the database holds a fingerprint of a session, never the session', async () => {
  const p = person();
  const token = users.createSession(p.id);
  const stored = pdb.prepare('SELECT token FROM sessions WHERE user_id = ?').get(p.id).token;
  assert.ok(stored.includes(createHash('sha256').update(token).digest('hex')));
  assert.ok(!stored.includes(token));
  assert.equal(users.resolveSession(token)?.id, p.id);
  assert.equal(users.resolveSession(stored), null, 'what is read in the database opens nothing');
  users.destroySession(token);
  assert.equal(users.resolveSession(token), null);
});

test('a session opened before the update still works after it', () => {
  const p = person();
  const token = randomBytes(32).toString('hex');
  pdb.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(token, p.id, Date.now(), Date.now() + 60_000);
  users.hashStoredSessions();
  users.hashStoredSessions(); // at every start
  assert.equal(users.resolveSession(token)?.id, p.id);
  assert.equal(pdb.prepare('SELECT COUNT(*) n FROM sessions WHERE token = ?').get(token).n, 0);
});
