import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { attachUser } from '../src/platform/authMiddleware.js';
import { enforceAccess, requireSession } from '../src/platform/accessPolicy.js';
import { attempt, forgetAttempts, succeeded } from '../src/platform/loginGuard.js';
import { verifyPassword } from '../src/platform/passwords.js';
import { listAudit, pdb } from '../src/platform/platformDb.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import { setWhoNeedsIt } from '../src/platform/secondFactor.js';
import { trustedProxies } from '../src/platform/securityHeaders.js';
import { isSealed, seal, unseal } from '../src/platform/secretBox.js';
import { codeAt, stepNow } from '../src/platform/totp.js';
import * as users from '../src/platform/users.js';

/** Getting in: the invitation, the waits after wrong attempts and the second factor, through the real routes. */
const app = express();
app.set('trust proxy', trustedProxies('1'));
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());
beforeEach(() => { forgetAttempts(); setWhoNeedsIt('nobody', 'test'); });

const secret = () => randomBytes(9).toString('hex');
const call = async (method, url, body, { cookie, from = '198.51.100.1', proto } = {}) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': from, ...(proto ? { 'x-forwarded-proto': proto } : {}), ...(cookie ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json(), headers: res.headers, cookie: res.headers.getSetCookie()[0]?.split(';')[0] };
};
const login = (as, how) => call('POST', '/api/auth/login', as, how);
let n = 0;
const person = (more = {}) => { const password = secret(); return { password, ...users.createUser({ email: `s${++n}@example.test`, password, ...more }) }; };
const audited = (action, target) => listAudit(200).filter((r) => r.action === action && r.target === target).length;

test('an invited person chooses the password with the code, once', async () => {
  const invited = users.createUser({ email: 'new@example.test' });
  const password = secret();
  const wrong = await login({ email: invited.email, password });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, (await login({ email: 'nobody@example.test', password })).body.error, 'an account without a password looks like one that is not there');
  assert.equal((await login({ email: invited.email, password: 'short', inviteCode: invited.inviteCode })).status, 400);
  assert.equal((await login({ email: person().email, password, inviteCode: invited.inviteCode })).status, 401, 'the code is of one account');
  const [a, b] = await Promise.all([1, 2].map(() => login({ email: invited.email, password, inviteCode: invited.inviteCode.toLowerCase().replaceAll('-', ' ') })));
  assert.deepEqual([a.status, b.status].sort(), [200, 401]);
  assert.equal((await login({ email: invited.email, password })).status, 200);
  assert.equal(users.getUser(invited.id).status, 'active');
});

test('an invitation expires, and a new code makes the old one useless', async () => {
  const p = users.createUser({ email: 'late@example.test' });
  const next = users.renewInvite(p.id, 'test');
  assert.equal((await login({ email: p.email, password: secret(), inviteCode: p.inviteCode })).status, 401);
  pdb.prepare('UPDATE users SET invite_expires = 1 WHERE id = ?').run(p.id);
  assert.equal((await login({ email: p.email, password: secret(), inviteCode: next.inviteCode })).status, 401);
  assert.throws(() => users.renewInvite(person().id), { status: 409 }, 'who has a password is not invited');
});

test('after a few wrong passwords whoever is trying waits, and nobody else does', async () => {
  const p = person();
  for (let i = 0; i < 5; i++) assert.equal((await login({ email: p.email, password: 'not this one' })).status, 401);
  const held = await login({ email: p.email, password: p.password });
  assert.equal(held.status, 429, 'even the right password');
  assert.ok(Number(held.headers.get('retry-after')) > 0);
  assert.equal((await login({ email: p.email, password: p.password }, { from: '198.51.100.2' })).status, 200, 'the owner, from another place');
  assert.equal(audited('user.login_stopped', p.email), 1, 'written once, not at every attempt');
});

test('attempts sent together are counted one by one', async () => {
  const p = person();
  const all = await Promise.all(Array.from({ length: 12 }, () => login({ email: p.email, password: 'not this one' })));
  assert.equal(all.filter((r) => r.status === 401).length, 5);
});

test('the wait grows, and ends with the right answer', () => {
  const key = ['account:x|1'];
  let now = 1000;
  const waits = [];
  for (let i = 0; i < 9; i++) { assert.equal(attempt(key, now), 0); const w = attempt(key, now); if (w) { waits.push(w); now += w; } else i++; }
  assert.deepEqual(waits.slice(0, 3), [30_000, 60_000, 120_000]);
  succeeded(key);
  assert.equal(attempt(key, now), 0);
});

test('an account that does not exist takes as long as one that does', async () => {
  const p = person();
  const { pass_hash: hash } = pdb.prepare('SELECT pass_hash FROM users WHERE id = ?').get(p.id);
  const time = async (h) => { const t = process.hrtime.bigint(); assert.equal(await verifyPassword('wrong', h), false); return Number(process.hrtime.bigint() - t) / 1e6; };
  await time(hash);
  const best = async (h) => Math.min(await time(h), await time(h), await time(h));
  const [there, missing] = [await best(hash), await best(undefined)];
  assert.ok(missing > there / 3, `${missing} ms against ${there} ms`);
});

async function withSecondFactor(more) {
  const p = person(more);
  const { cookie } = await login(p);
  const { body: { secret: key } } = await call('POST', '/api/auth/second-factor/start', { password: p.password }, { cookie });
  const code = codeAt(key, stepNow());
  const on = await call('POST', '/api/auth/second-factor/on', { code }, { cookie });
  assert.equal(on.status, 200);
  return { ...p, cookie, key, turnedOnWith: code, codes: on.body.codes };
}

test('with the second factor the password is not enough, and a code is good once', async () => {
  const p = await withSecondFactor();
  const first = await login(p);
  assert.deepEqual([first.status, first.body.needsCode, first.cookie], [401, true, undefined]);
  assert.equal((await login({ ...p, password: 'not this one', code: codeAt(p.key, stepNow()) })).body.needsCode, undefined, 'a wrong password says nothing about the code');
  assert.equal((await login({ ...p, code: p.turnedOnWith })).status, 401, 'the code that turned it on was used'); // not the one of now: thirty seconds may have passed
  const next = codeAt(p.key, stepNow() + 1);
  assert.equal((await login({ ...p, code: next })).status, 200);
  assert.equal((await login({ ...p, code: next })).status, 401);
  assert.deepEqual((await Promise.all([1, 2].map(() => login({ ...p, code: p.codes[0].toLowerCase() })))).map((r) => r.status).sort(), [200, 401], 'a recovery code too');
  assert.equal((await call('GET', '/api/auth/second-factor', null, p)).body.codesLeft, 9);
});

test('guessing the code is stopped for the account, wherever it comes from', async () => {
  const p = await withSecondFactor();
  const seen = [];
  for (let i = 0; i < 9; i++) seen.push((await login({ ...p, code: '000000' }, { from: `198.51.100.${10 + i}` })).status);
  assert.deepEqual([seen.slice(0, 8).every((s) => s === 401), seen[8]], [true, 429]);
});

test('and it is the same count from inside the account', async () => {
  const p = await withSecondFactor();
  const guess = (what) => call('POST', `/api/auth/second-factor/${what}`, { password: p.password, code: '000000' }, p).then((r) => r.status);
  const seen = [];
  for (let i = 0; i < 9; i++) seen.push(await guess(i % 2 ? 'off' : 'codes'));
  assert.deepEqual([seen.slice(0, 8).every((s) => s === 400), seen[8]], [true, 429]);
  assert.equal((await login({ ...p, code: codeAt(p.key, stepNow() + 1) })).status, 429);
});

test('turning it on asks the password again, and turning it off a code too', async () => {
  const p = await withSecondFactor();
  const other = person();
  const { cookie } = await login(other);
  assert.equal((await call('POST', '/api/auth/second-factor/start', { password: 'not this one' }, { cookie })).status, 400);
  assert.equal((await call('POST', '/api/auth/second-factor/off', { password: p.password, code: '000000' }, p)).status, 400);
  assert.equal((await call('POST', '/api/auth/second-factor/codes', { password: 'not this one' }, p)).status, 400);
  assert.equal((await call('POST', '/api/auth/second-factor/codes', { password: p.password }, p)).status, 400, 'the password alone would get past the second factor');
  const { body: { codes } } = await call('POST', '/api/auth/second-factor/codes', { password: p.password, code: p.codes[0] }, p);
  assert.equal((await call('POST', '/api/auth/second-factor/off', { password: p.password, code: p.codes[1] }, p)).status, 400, 'the old codes are gone');
  assert.equal((await call('POST', '/api/auth/second-factor/off', { password: p.password, code: codes[1] }, p)).status, 200);
  assert.equal((await login(p)).status, 200);
});

test('whoever has to have it can do nothing else until it is on', async () => {
  const p = person({ role: 'admin' });
  const { cookie } = await login(p);
  setWhoNeedsIt('admins', 'test');
  assert.equal((await call('GET', '/api/auth/me', null, { cookie })).body.user.mustEnrol, true);
  assert.deepEqual([(await call('GET', '/api/admin/users', null, { cookie })).status, (await call('GET', '/api/admin/users', null, { cookie })).body.mustEnrol], [403, true]);
  const { cookie: viewer } = await login(person({ role: 'viewer' }));
  assert.equal((await call('GET', '/api/auth/me', null, { cookie: viewer })).body.user.mustEnrol, false);
  const { body: { secret: key } } = await call('POST', '/api/auth/second-factor/start', {}, { cookie });
  await call('POST', '/api/auth/second-factor/on', { code: codeAt(key, stepNow()) }, { cookie });
  assert.equal((await call('GET', '/api/admin/users', null, { cookie })).status, 200);
  assert.equal((await call('POST', '/api/auth/second-factor/off', { password: p.password, code: codeAt(key, stepNow() + 1) }, { cookie })).status, 409, 'it is required');
});

test('an administrator resets the second factor of somebody else, and their sessions end', async () => {
  const p = await withSecondFactor();
  const { cookie } = await login(person({ role: 'admin' }));
  assert.equal((await call('DELETE', `/api/admin/users/${p.id}/second-factor`, null, { cookie })).body.secondFactor, false);
  assert.equal((await call('GET', '/api/auth/me', null, p)).status, 401);
  assert.equal((await login(p)).status, 200);
  const mine = (await call('GET', '/api/auth/me', null, { cookie })).body.user;
  assert.equal((await call('DELETE', `/api/admin/users/${mine.id}/second-factor`, null, { cookie })).status, 400);
});

test('the key of the app is not readable in the database, nor on another machine', async () => {
  const p = await withSecondFactor();
  const row = pdb.prepare('SELECT * FROM users WHERE id = ?').get(p.id);
  assert.ok(isSealed(row.totp_secret));
  for (const s of [p.key, ...p.codes]) assert.ok(!JSON.stringify(row).includes(s));
  assert.equal(unseal(row.totp_secret), p.key);
  const sealed = seal('x');
  assert.notEqual(sealed, seal('x'));
  assert.equal(unseal(`${sealed.slice(0, -4)}AAAA`), null, 'a changed one does not open');
});

test('over https the cookie is never sent in the clear', async () => {
  const p = person();
  const flags = async (proto) => (await login(p, { proto })).headers.getSetCookie()[0];
  assert.match(await flags('https'), /^__Host-isl_session=.*Path=\/;.*; Secure/, 'a name that no neighbour can give');
  assert.doesNotMatch(await flags('http'), /Secure|__Host/);
  const [, token] = /=([^;]+)/.exec(await flags('http'));
  const who = async (cookie, proto) => (await (await fetch(`${base}/api/auth/me`, { headers: { cookie, 'x-forwarded-proto': proto } })).json()).user?.email ?? null;
  assert.deepEqual([await who(`isl_session=${token}`, 'http'), await who(`isl_session=${token}`, 'https'), await who(`isl_session=x; __Host-isl_session=${token}`, 'https')], [p.email, null, p.email]);
  const { userFromCookieHeader } = await import('../src/platform/authMiddleware.js');
  const live = (cookie, secure) => userFromCookieHeader(cookie, { secure })?.email ?? null;
  assert.deepEqual([live(`isl_session=${token}`, true), live(`\u00a0__Host-isl_session=${token}`, true), live(`a=1;\t__Host-isl_session=${token} `, true), live(`isl_session=${token}`, false)], [null, null, p.email, p.email], 'the live connection too, and by the name a browser would read');
  assert.deepEqual([trustedProxies(''), trustedProxies('2'), trustedProxies('loopback, 10.0.0.0/8')], [false, 2, ['loopback', '10.0.0.0/8']]);
});
