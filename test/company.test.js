import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomBytes } from 'node:crypto';
import express from 'express';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { enforceAccess, rejectForeignOrigin, requireFreshPassword, requireSession } from '../src/platform/accessPolicy.js';
import { attachUser } from '../src/platform/authMiddleware.js';
import { groupsOf, listGroups } from '../src/platform/groups.js';
import { forgetAttempts } from '../src/platform/loginGuard.js';
import { listAudit, pdb, setPlatformSetting, verifyAuditChain } from '../src/platform/platformDb.js';
import { createProject } from '../src/platform/projects.js';
import { accessOf, closeProject, giveRole, grantRole, roleFor } from '../src/platform/rbac.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import { seal } from '../src/platform/secretBox.js';
import { forgetTheService, identitiesOf } from '../src/platform/sso.js';
import { newSecret } from '../src/platform/totp.js';
import * as users from '../src/platform/users.js';
import { fakeCompany } from './helpers/fakeCompany.js';
import { tempDir } from './tempDir.js';

/** ISL in a company: its sign-in, its directory, its groups, its rules for passwords, and what the law asks about people. */
const app = express();
app.use(express.json({ type: ['application/json', 'application/scim+json'] }), attachUser, rejectForeignOrigin, requireSession, enforceAccess, requireFreshPassword);
mountPlatformRoutes(app, {});
let server, base, firm;
before(async () => {
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  firm = await fakeCompany();
  setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Open one', codePath: tempDir('open') })));
});
after(async () => { server.close(); server.closeAllConnections(); await firm.close(); });
beforeEach(() => { forgetAttempts(); firm.bend = {}; firm.answers = true; firm.onlyInForm = false; firm.ways = undefined; });

let n = 0;
const secretWord = () => `${randomBytes(9).toString('hex')}Aa1`;
function person(more = {}) {
  const password = secretWord();
  const u = users.createUser({ email: `c${++n}@example.test`, password, ...more });
  const token = users.createSession(u.id);
  return { ...u, password, token, cookie: `isl_session=${token}` };
}
const boss = () => person({ role: 'admin' });
const call = async (as, method, url, body, headers = {}) => {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(as?.cookie ? { cookie: as.cookie } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: /json/.test(res.headers.get('content-type') ?? '') && text ? JSON.parse(text) : text };
};
const project = (name) => createProject({ name, codePath: tempDir('p') }).id;
const said = (action) => listAudit().filter((a) => a.action === action);

/* ---------------------------------- groups --------------------------------- */

test('a group gives its role to who is in it, several add up, and what was given to one person counts more', async () => {
  const [a, p, q] = [boss(), person({ role: 'viewer' }), project('Shop')];
  const make = async (name) => (await call(a, 'POST', '/api/admin/groups', { name })).body.groups.find((g) => g.name === name).id;
  const [ship, watch] = [await make('Release'), await make('Control')];
  assert.equal((await call(a, 'POST', '/api/admin/groups', { name: 'release' })).status, 409, 'the same name twice');
  for (const [g, r] of [[ship, 'approver'], [watch, 'auditor']]) {
    assert.equal((await call(a, 'PUT', `/api/admin/groups/${g}/roles/${q}`, { role: r })).status, 200);
    assert.equal((await call(a, 'PUT', `/api/admin/groups/${g}/members/${p.id}`)).status, 200);
  }
  const both = accessOf(q, p);
  assert.ok(both.capabilities.includes('review.decide') && both.capabilities.includes('audit.read'), 'both of them');
  assert.match(both.roleName, / \+ /);
  assert.deepEqual((await call(a, 'GET', `/api/admin/users/${p.id}`)).body.projects.find((x) => x.id === q).groups, ['Control', 'Release']);

  grantRole(q, p.id, 'viewer', 'boss');
  assert.equal(roleFor(q, p), 'viewer');
  assert.ok(!accessOf(q, p).capabilities.includes('review.decide'), 'the one of the person, also when it is less');
  await call(a, 'DELETE', `/api/admin/users/${p.id}/roles/${q}`);
  assert.equal((await call(a, 'DELETE', `/api/admin/groups/${ship}`)).status, 200);
  assert.equal(roleFor(q, p), 'auditor');
});

test('in every project means every one that is not closed', async () => {
  const [a, p, open, shut] = [boss(), person({ role: 'viewer' }), project('One'), project('Two')];
  const g = (await call(a, 'POST', '/api/admin/groups', { name: 'Everybody' })).body.groups.find((x) => x.name === 'Everybody').id;
  await call(a, 'PUT', `/api/admin/groups/${g}/members/${p.id}`);
  assert.equal((await call(a, 'PUT', `/api/admin/groups/${g}/roles/*`, { role: 'owner' })).status, 200);
  closeProject(shut, a, true);
  assert.equal(roleFor(open, p), 'owner');
  assert.equal(roleFor(shut, p), null);
  await call(a, 'PUT', `/api/admin/groups/${g}/roles/${shut}`, { role: 'viewer' });
  assert.equal(roleFor(shut, p), 'viewer', 'given on purpose');
  await call(a, 'DELETE', `/api/admin/groups/${g}`);
});

test('nobody uses a group to give more than they may do, or for longer', async () => {
  const [a, hr, friend, q] = [boss(), person({ rights: ['users.manage'] }), person({ role: 'viewer' }), project('Bank')];
  const make = async (as, name) => { const r = await call(as, 'POST', '/api/admin/groups', { name }); return r.body.groups.find((g) => g.name === name).id; };
  const strong = await make(a, 'Owners of the bank');
  await call(a, 'PUT', `/api/admin/groups/${strong}/roles/${q}`, { role: 'owner' });
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${strong}/members/${friend.id}`)).status, 403, 'a friend');
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${strong}/members/${hr.id}`)).status, 403, 'themselves, who would have it once inside');
  assert.equal(groupsOf(friend.id).length + groupsOf(hr.id).length, 0, 'and nothing of it stays');
  assert.equal((await call(hr, 'DELETE', `/api/admin/groups/${strong}`)).status, 200, 'an empty one is nobody’s');

  const mine = await make(hr, 'Mine');
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${mine}/members/${friend.id}`)).status, 200);
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${mine}/roles/*`, { role: 'viewer' })).status, 403, 'everywhere is for an administrator');
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${mine}/roles/${q}`, { role: 'owner' })).status, 403);
  // An owner for three days: the group would keep the role after them.
  grantRole(q, hr.id, 'owner', 'boss', { until: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${mine}/roles/${q}`, { role: 'owner' })).status, 403);
  grantRole(q, hr.id, 'owner', 'boss');
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${mine}/roles/${q}`, { role: 'owner' })).status, 200);
  assert.equal(roleFor(q, friend), 'owner');
  // And who has the role from a group cannot be made less by who could not make them that.
  const other = person({ rights: ['users.manage'] });
  assert.equal((await call(other, 'DELETE', `/api/admin/groups/${mine}/members/${friend.id}`)).status, 403);
  assert.throws(() => giveRole(q, other, users.getUser(friend.id), 'viewer', {}), { status: 403 });
});

test('a role of one’s own, or a closed project, does not hide what a group would give later', async () => {
  const [a, hr, friend, q, shut] = [boss(), person({ rights: ['users.manage'] }), person({ role: 'viewer' }), project('Mint'), project('Cellar')];
  const make = async (name) => (await call(a, 'POST', '/api/admin/groups', { name })).body.groups.find((g) => g.name === name).id;
  const [strong, everywhere] = [await make('Owners of the mint'), await make('Owners of all')];
  await call(a, 'PUT', `/api/admin/groups/${strong}/roles/${q}`, { role: 'owner' });
  await call(a, 'PUT', `/api/admin/groups/${everywhere}/roles/*`, { role: 'viewer' });
  const soon = { until: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) };
  for (const p of [friend, hr]) grantRole(q, p.id, 'viewer', 'boss', soon);
  for (const p of [friend, hr]) assert.equal((await call(hr, 'PUT', `/api/admin/groups/${strong}/members/${p.id}`)).status, 403, 'nothing changes today, and in three days it does');
  assert.equal((await call(hr, 'PUT', `/api/admin/groups/${everywhere}/members/${friend.id}`)).status, 403, 'the projects still to come count too');
  assert.equal(groupsOf(friend.id).length + groupsOf(hr.id).length, 0);

  // Nor does anybody take the account of who will have it.
  assert.equal((await call(hr, 'PATCH', `/api/admin/users/${friend.id}`, { password: secretWord() })).status, 200);
  await call(a, 'PUT', `/api/admin/groups/${strong}/members/${friend.id}`);
  assert.equal(roleFor(q, friend), 'viewer');
  assert.equal((await call(hr, 'PATCH', `/api/admin/users/${friend.id}`, { password: secretWord() })).status, 403);
  assert.equal((await call(hr, 'DELETE', `/api/admin/groups/${strong}/members/${friend.id}`)).status, 403);
  await call(a, 'DELETE', `/api/admin/groups/${strong}`);
  await call(a, 'PUT', `/api/admin/groups/${everywhere}/roles/*`, { role: 'owner' });
  await call(a, 'PUT', `/api/admin/groups/${everywhere}/members/${friend.id}`);
  grantRole(shut, hr.id, 'viewer', 'boss');
  closeProject(shut, a, true);
  assert.equal((await call(hr, 'PATCH', `/api/admin/users/${friend.id}`, { password: secretWord() })).status, 403);
  await call(a, 'DELETE', `/api/admin/groups/${everywhere}`);
});

/* ----------------------------------- network -------------------------------- */

test('ISL answers only from the addresses of the company, and nobody shuts themselves out', async () => {
  const { isLetIn, setAllowedNetworks, throughAStranger } = await import('../src/platform/network.js');
  assert.ok(isLetIn('8.8.8.8'), 'no list, no limit');
  setAllowedNetworks(['10.20.0.0/16', '2001:db8:1::/48', '192.0.2.7']);
  for (const ip of ['10.20.3.4', '::ffff:10.20.3.4', '192.0.2.7', '2001:db8:1::5', '127.0.0.1', '::1']) assert.ok(isLetIn(ip), ip);
  for (const ip of ['10.21.0.1', '192.0.2.8', '2001:db8:2::1', '', undefined, 'nonsense']) assert.ok(!isLetIn(ip), String(ip));
  assert.ok(!isLetIn('127.0.0.1', { through: true }), 'a proxy ISL was not told about hides who it is');
  assert.ok(throughAStranger({ headers: { 'x-forwarded-for': '1.2.3.4' } }, false));
  assert.ok(!throughAStranger({ headers: { 'x-forwarded-for': '1.2.3.4' } }, 1));
  assert.throws(() => setAllowedNetworks(['10.0.0.0/8'], { from: '192.168.1.5' }), /shut out/);
  for (const bad of ['10.0.0.0/33', '10.0.0', 'office', '10.0.0.0/8/8', '::1/129', '1.2.3.4/']) assert.throws(() => setAllowedNetworks([bad]), { status: 400 }, bad);
  assert.equal((await call(boss(), 'PUT', '/api/admin/security', { network: ['10.0.0.0/8'] }, { 'x-forwarded-for': '10.0.0.1' })).status, 400);
  setAllowedNetworks([]);
  assert.ok(isLetIn('8.8.8.8'));
});

/* ---------------------------------- passwords ------------------------------- */

test('a password is what the company asks for: long, mixed, new, and changed in time', async () => {
  const a = boss();
  const set = (passwords) => call(a, 'PUT', '/api/admin/security', { passwords });
  assert.equal((await set({ min: 3 })).status, 400);
  assert.equal((await call(person({ rights: ['users.manage'] }), 'PUT', '/api/admin/security', { passwords: { min: 9 } })).status, 403);
  assert.deepEqual((await set({ min: 12, mixed: true, remember: 2 })).body.passwords, { min: 12, mixed: true, remember: 2, days: 0 });
  assert.deepEqual((await call(null, 'GET', '/api/auth/options')).body.passwords, { min: 12, mixed: true }, 'whoever is about to choose one is told');

  const p = person();
  const change = (from, to) => call(p, 'POST', '/api/auth/password', { currentPassword: from, newPassword: to });
  for (const weak of ['Short1a', 'nocapitals12345', 'NOSMALL123456', 'NoNumbersHere', 'Password1234', 'Aaaaaaaaaaaa1'.replace(/1$/, 'A')]) assert.equal((await change(p.password, weak)).status, 400, weak);
  const [second, third] = [secretWord(), secretWord()];
  assert.equal((await change(p.password, p.password)).status, 400, 'the same');
  assert.equal((await change(p.password, second)).status, 200);
  assert.equal((await change(second, third)).status, 200);
  assert.match((await change(third, p.password)).body.error, /used before/);
  assert.equal((await change(third, secretWord())).status, 200);

  await set({ days: 30 });
  pdb.prepare('UPDATE users SET pass_set_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, p.id);
  const kept = await call(p, 'GET', '/api/projects');
  assert.deepEqual([kept.status, kept.body.mustChangePassword], [403, true]);
  assert.equal((await call(p, 'GET', '/api/auth/me')).body.user.mustChangePassword, true);
  const last = secretWord();
  users.setPassword(p.id, last, { keepToken: p.token });
  assert.equal((await call(p, 'GET', '/api/projects')).status, 200);
  await set({ min: 8, mixed: false, remember: 0, days: 0 });
  assert.throws(() => users.createUser({ email: 'margherita@example.test', password: 'margherita1' }), /own name/);
});

/* ---------------------------- the sign-in of the company -------------------- */

const jar = (res) => res.headers.getSetCookie().filter((c) => !c.includes('Max-Age=0')).map((c) => c.split(';')[0]).join('; '); // a browser throws those away
const set = (a, more = {}) => call(a, 'PUT', '/api/admin/sso', { on: true, name: 'Example', issuer: firm.issuer, clientId: firm.clientId, secret: firm.secret, address: base, domains: ['example.test'], ...more });
/** All the way: to the service, back, and what the browser holds at the end. */
async function goIn(who, { as = null, again = false, change = (url) => url, keep = (c) => c } = {}) {
  const start = await call(as, 'GET', `/api/auth/sso/start${again ? '?again=1' : ''}`);
  assert.equal(start.status, 302);
  const back = change(firm.signIn(start.headers.get('location'), who));
  const res = await call({ cookie: [keep(jar(start)), as?.cookie].filter(Boolean).join('; ') }, 'GET', back.pathname + back.search);
  return { to: res.headers.get('location'), cookie: jar(res), asked: new URL(start.headers.get('location')).searchParams, res };
}
/** An administrator ties their own account to the one they have there. */
async function tie(p, who, { change = (c) => c } = {}) {
  const start = await call(p, 'POST', '/api/admin/sso/me');
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const back = firm.signIn(start.body.location, who);
  const res = await call({ cookie: change(`${jar(start)}; ${p.cookie}`, jar(start)) }, 'GET', back.pathname + back.search);
  return { to: res.headers.get('location'), cookie: jar(res), asked: new URL(start.body.location).searchParams };
}
const me = async (cookie) => (await call({ cookie }, 'GET', '/api/auth/me')).body.user;

test('only an administrator connects the sign-in, a wrong address is refused when it is written, and the secret never comes back', async () => {
  const a = boss();
  assert.equal((await call(person({ rights: ['users.manage'] }), 'GET', '/api/admin/sso')).status, 403);
  assert.equal((await call(a, 'GET', '/api/auth/options')).body.sso, null);
  assert.equal((await call(null, 'GET', '/api/auth/sso/start')).headers.get('location'), '/?signin=no-answer');
  assert.match((await set(a, { issuer: 'http://sso.example.test' })).body.error, /https/);
  assert.match((await set(a, { create: 'user', domains: [] })).body.error, /domains/);
  firm.bend = { issuer: 'https://somebody.else.test' };
  assert.match((await set(a)).body.error, /another one/);
  firm.bend = {};
  const kept = await set(a);
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.ok(!JSON.stringify(kept.body).includes(firm.secret));
  assert.equal(kept.body.hasSecret, true);
  assert.ok(!JSON.stringify(pdb.prepare('SELECT * FROM platform_settings').all()).includes(firm.secret), 'sealed in the database');
  assert.deepEqual((await call(null, 'GET', '/api/auth/options')).body.sso, { name: 'Example', only: false });
  // The secret was given for one service: it is not sent to another one.
  const other = await fakeCompany();
  assert.match((await call(a, 'PUT', '/api/admin/sso', { issuer: other.issuer })).body.error, /secret/);
  await other.close();
});

test('somebody signs in with the account of the company, and is the same person the next time, whatever their address becomes', async () => {
  const p = person();
  const first = await goIn({ sub: 'anna', email: p.email.toUpperCase(), name: 'Anna' });
  assert.equal(first.to, '/');
  assert.equal(first.asked.get('code_challenge_method'), 'S256');
  assert.equal((await me(first.cookie)).id, p.id);
  assert.equal((await me(first.cookie)).via, 'sso');
  assert.match(first.res.headers.getSetCookie().find((c) => c.startsWith('isl_session')), /HttpOnly; SameSite=Lax/);
  const later = await goIn({ sub: 'anna', email: 'married@example.test' });
  assert.equal((await me(later.cookie)).id, p.id, 'by who they are there, not by the address');
  // Somebody new was given the old address over there.
  assert.equal((await goIn({ sub: 'another-anna', email: p.email })).to, '/?signin=other-person');
  users.updateUser(p.id, { status: 'disabled' });
  assert.equal((await goIn({ sub: 'anna', email: p.email })).to, '/?signin=suspended');
});

test('who has no account gets one only when an administrator said so, and only from the domains of the company', async () => {
  const a = boss();
  assert.equal((await goIn({ sub: 'new', email: 'new@example.test' })).to, '/?signin=no-account');
  await set(a, { create: 'viewer' });
  assert.equal((await goIn({ sub: 'evil', email: 'evil@elsewhere.test' })).to, '/?signin=other-domain');
  assert.equal((await goIn({ sub: 'evil', email: 'evil@example.test', email_verified: false })).to, '/?signin=email-not-checked');
  assert.equal((await goIn({ sub: 'evil' })).to, '/?signin=no-email');
  const r = await goIn({ sub: 'new', email: 'new@example.test', name: 'New One' });
  const u = await me(r.cookie);
  assert.deepEqual([u.role, u.name, u.hasPassword, u.status, u.source], ['viewer', 'New One', false, 'active', 'sso']);
  // Entra does not say that it checked: an administrator can.
  await set(a, { create: 'no', trustEmail: true });
  const invited = users.createUser({ email: 'invited@example.test' });
  const { cookie } = await goIn({ sub: 'inv', preferred_username: 'invited@example.test', email_verified: undefined });
  assert.deepEqual([(await me(cookie)).id, (await me(cookie)).status], [invited.id, 'active'], 'no code to type');
  await set(a, { trustEmail: false });
});

test('the address of an administrator does not open their account: they tie it from inside, with their password', async () => {
  const a = boss();
  await set(a, { trustEmail: true });
  const taken = await goIn({ sub: 'whoever', email: a.email });
  assert.equal(taken.to, '/?signin=administrator');
  assert.ok(!taken.cookie.includes('isl_session='));
  await set(a, { trustEmail: false });

  assert.equal((await call(person({ rights: ['users.manage'] }), 'POST', '/api/admin/sso/me')).status, 403);
  assert.equal((await call(a, 'POST', '/api/admin/sso/me', null, { origin: 'http://elsewhere.test' })).status, 403, 'not from another page');
  assert.equal((await tie(a, { sub: 'ada', email: a.email }, { change: (_all, going) => going })).to, '/?signin=start-again', 'nobody signed in any more');
  const b = boss();
  assert.equal((await tie(a, { sub: 'ada', email: a.email }, { change: (_all, going) => `${going}; ${b.cookie}` })).to, '/?signin=start-again', 'somebody else at the same browser');
  assert.equal((await call(a, 'GET', '/api/admin/sso')).body.youAreTied, false);
  const done = await tie(a, { sub: 'ada', email: 'ada@another-address.test' });
  assert.deepEqual([done.to, done.asked.get('prompt')], ['/?signin=tied', 'login']);
  assert.ok(!done.cookie.includes('isl_session='), 'the same session');
  assert.equal((await call(a, 'GET', '/api/admin/sso')).body.youAreTied, true);
  assert.equal((await me((await goIn({ sub: 'ada', email: 'ada@another-address.test' })).cookie)).id, a.id);
  assert.equal((await tie(b, { sub: 'ada', email: b.email })).to, '/?signin=other-person', 'one account there, one here');
  pdb.prepare('UPDATE sessions SET created_at = 1, proved_at = 1 WHERE user_id = ?').run(b.id);
  assert.equal((await call(b, 'POST', '/api/admin/sso/me')).body.needsPassword, true);
});

test('an answer that was changed, repeated, or made for somebody else opens nothing', async () => {
  const p = person();
  const who = { sub: 'carl', email: p.email };
  const refused = async (word, options, why) => { const r = await goIn(who, options); assert.equal(r.to, `/?signin=${word}`, why); assert.ok(!r.cookie.includes('isl_session='), why); };
  await refused('start-again', { change: (u) => { u.searchParams.set('state', 'x'); return u; } }, 'another state');
  await refused('start-again', { keep: () => '' }, 'another browser');
  await refused('no-answer', { change: (u) => { u.searchParams.set('code', 'x'); return u; } }, 'an invented code');
  await refused('not-believed', { change: (u) => { u.searchParams.set('iss', 'https://somebody.else.test'); return u; } }, 'from another service');
  await refused('refused-there', { change: (u) => { u.searchParams.delete('code'); u.searchParams.set('error', 'access_denied'); return u; } }, 'they said no');

  const now = Math.floor(Date.now() / 1000);
  for (const [why, claims] of Object.entries({
    'another author': { iss: 'https://somebody.else.test' }, 'for another program': { aud: 'other' }, 'for two, asked by the other': { aud: [firm.clientId, 'other'], azp: 'other' },
    old: { exp: now - 600 }, 'without an end': { exp: undefined }, 'from the future': { iat: now + 3600 }, 'not yet': { nbf: now + 3600 }, 'another question': { nonce: 'x' }, 'about nobody': { sub: '' },
  })) { firm.bend = { claims }; await refused('not-believed', {}, why); }

  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const pub = firm.keys[0].publicKey.export({ type: 'spki', format: 'pem' });
  for (const [why, token] of Object.entries({
    'not signed': (c) => `${b64({ alg: 'none' })}.${b64(c)}.`,
    'signed with what everybody knows': (c) => { const t = `${b64({ alg: 'HS256', kid: 'first' })}.${b64(c)}`; return `${t}.${crypto.createHmac('sha256', pub).update(t).digest('base64url')}`; },
    'signed by somebody else': (c) => firm.sign(c, { key: { kid: 'first', ...crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) } }),
    'changed after it was signed': (c) => { const [h, , s] = firm.sign(c).split('.'); return `${h}.${b64({ ...c, email: 'x@example.test' })}.${s}`; },
    'asks for something unknown': (c) => firm.sign(c, { header: { crit: ['x'] } }),
  })) { firm.bend = { token }; await refused('not-believed', {}, why); }
  firm.bend = {};
  assert.ok(said('user.sso_refused').length > 5, 'and it is written down');
  assert.equal((await goIn(who)).to, '/');
});

test('the service changes its keys, wants the secret in another place, or does not answer', async () => {
  const p = person();
  const who = { sub: 'dora', email: p.email };
  assert.equal((await goIn(who)).to, '/');
  firm.newKey('second');
  assert.equal((await goIn(who)).to, '/?signin=not-believed', 'asked for again once a minute at most');
  forgetTheService();
  assert.equal((await goIn(who)).to, '/');
  firm.ways = ['client_secret_basic', 'client_secret_post'];
  firm.onlyInForm = true;
  forgetTheService();
  assert.equal((await goIn(who)).to, '/');
  firm.answers = false;
  forgetTheService();
  assert.equal((await call(null, 'GET', '/api/auth/sso/start')).headers.get('location'), '/?signin=no-answer');
});

test('the second factor of ISL is asked after the company, unless an administrator said the company asks for it', async () => {
  const a = boss();
  forgetTheService();
  const p = person();
  pdb.prepare('UPDATE users SET totp_since = 1, totp_secret = ?, recovery_codes = ? WHERE id = ?').run(seal(newSecret()), JSON.stringify([crypto.createHash('sha256').update('AAAAABBBBB').digest('hex')]), p.id);
  const r = await goIn({ sub: 'eva', email: p.email });
  assert.equal(r.to, '/?signin=code');
  assert.ok(!r.cookie.includes('isl_session='), 'not in yet');
  assert.equal(await me(r.cookie), undefined);
  assert.equal(identitiesOf(p.id).length, 0, 'nor theirs yet');
  assert.equal((await goIn({ sub: 'somebody-else', email: p.email })).to, '/?signin=code', 'who has the address but not the phone keeps nobody out');
  assert.equal((await call({ cookie: r.cookie }, 'POST', '/api/auth/sso/code', { code: '000000' })).status, 400);
  assert.equal((await call(null, 'POST', '/api/auth/sso/code', { code: 'AAAAABBBBB' })).status, 401, 'another browser');
  const done = await call({ cookie: r.cookie }, 'POST', '/api/auth/sso/code', { code: 'AAAAABBBBB' });
  assert.equal(done.status, 200);
  assert.equal((await me(jar(done))).id, p.id);
  await set(a, { asksSecondFactor: true });
  const direct = await goIn({ sub: 'eva', email: p.email });
  assert.equal(direct.to, '/');
  assert.equal((await goIn({ sub: 'somebody-else', email: p.email })).to, '/?signin=other-person');
  // Required of everybody: who comes in that way has it already, who types a password does not.
  const q = person();
  await call(a, 'PUT', '/api/admin/security', { secondFactor: 'everyone' });
  assert.equal((await me((await goIn({ sub: 'fay', email: q.email })).cookie)).mustEnrol, false);
  assert.equal((await me(q.cookie)).mustEnrol, true);
  setPlatformSetting('security.secondFactor', 'nobody');
  await set(a, { asksSecondFactor: false });
});

test('what weighs asks who came in through the company to show it is still them, there', async () => {
  const p = person({ role: 'admin' });
  await tie(p, { sub: 'gil', email: p.email });
  const { cookie } = await goIn({ sub: 'gil', email: p.email });
  const as = { cookie };
  const weighs = () => call(as, 'PUT', '/api/admin/security', { passwords: { min: 8 } });
  assert.equal((await weighs()).status, 200, 'they just did');
  pdb.prepare("UPDATE sessions SET created_at = 1, proved_at = 1 WHERE user_id = ? AND via = 'sso'").run(p.id);
  assert.deepEqual([(await weighs()).status, (await weighs()).body.needsPassword], [403, true]);
  assert.equal((await call(as, 'GET', '/api/auth/proof')).body.fresh, false);
  assert.equal((await call(as, 'POST', '/api/auth/keys', { name: 'k' })).body.needsPassword, true);

  // A sign-in of this morning is not one of now, and neither is the one of somebody else.
  assert.equal((await goIn({ sub: 'gil', email: p.email, auth_time: Math.floor(Date.now() / 1000) - 3600 }, { as, again: true })).to, '/?signin=no-fresh-proof');
  assert.equal((await goIn({ sub: 'gil', email: p.email, auth_time: undefined }, { as, again: true })).to, '/?signin=no-fresh-proof');
  assert.equal((await goIn({ sub: 'other', email: 'c1@example.test' }, { as, again: true })).to, '/?signin=not-you');
  assert.equal((await weighs()).status, 403);
  const again = await goIn({ sub: 'gil', email: p.email }, { as, again: true });
  assert.deepEqual([again.to, again.asked.get('prompt'), again.asked.get('max_age')], ['/?signin=proved', 'login', '0']);
  assert.ok(!again.cookie.includes('isl_session='), 'the same session, not a new one');
  assert.equal((await weighs()).status, 200);
  assert.equal((await call(as, 'POST', '/api/auth/keys', { name: 'k', scope: 'read', days: 5 })).status, 200);
});

test('a service that never says when somebody signed in does not count as a fresh proof', async () => {
  const p = person({ role: 'admin' });
  await tie(p, { sub: 'hal', email: p.email });
  const { cookie } = await goIn({ sub: 'hal', email: p.email, auth_time: undefined });
  assert.equal((await call({ cookie }, 'PUT', '/api/admin/security', { passwords: { min: 8 } })).status, 403);
  assert.equal((await call({ cookie }, 'POST', '/api/auth/second-factor/start', {})).status, 200, 'the way out: a phone, right after signing in');
});

test('passwords can be left to administrators, who keep a way in when the service is down', async () => {
  const a = boss();
  await set(a, { only: true });
  const p = person();
  const login = (u, more = {}) => call(null, 'POST', '/api/auth/login', { email: u.email, password: u.password, ...more });
  assert.match((await login(p)).body.error, /account of the company/);
  assert.equal((await login({ ...p, password: 'wrong one' })).body.error, 'Invalid email or password', 'only who knows it is told');
  const invited = users.createUser({ email: 'late@example.test' });
  assert.notEqual((await call(null, 'POST', '/api/auth/login', { email: invited.email, password: secretWord(), inviteCode: invited.inviteCode })).status, 200);
  assert.equal((await login(a)).status, 200);
  await call(a, 'PUT', '/api/admin/sso', { on: false });
  assert.equal((await login(p)).status, 200, 'off: as before');
  await set(a);
});

test('the groups of the company become groups here, and somebody who leaves one there loses what it gave', async () => {
  const [a, p, q] = [boss(), person({ role: 'viewer' }), project('Pay')];
  await set(a, { groupsClaim: 'groups' });
  const made = await call(a, 'POST', '/api/admin/groups', { name: 'Payments', externalId: 'grp-pay' });
  const g = made.body.groups.find((x) => x.name === 'Payments');
  assert.equal(g.source, 'sso');
  await call(a, 'PUT', `/api/admin/groups/${g.id}/roles/${q}`, { role: 'approver' });
  assert.equal((await call(a, 'PUT', `/api/admin/groups/${g.id}/members/${p.id}`)).status, 409, 'who is in it is not decided here');
  const hr = person({ rights: ['users.manage'] });
  assert.equal((await call(hr, 'POST', '/api/admin/groups', { name: 'Trick', externalId: 'grp-pay' })).status, 403);
  await goIn({ sub: 'ida', email: p.email, groups: ['grp-pay', 'unknown'] });
  assert.equal(roleFor(q, p), 'approver');
  await goIn({ sub: 'ida', email: p.email });
  assert.equal(roleFor(q, p), 'viewer', 'none is said: none is left');
  await set(a, { groupsClaim: '' });
});

test('who is untied from the company is out everywhere, keys included, and an administrator who does it to themselves stays in', async () => {
  const a = boss();
  await set(a);
  const p = person();
  const { cookie } = await goIn({ sub: 'to-untie', email: p.email });
  assert.equal((await me(cookie)).id, p.id);
  pdb.prepare("INSERT INTO api_keys (user_id, name, hash, ends_with, scope, created_at, expires_at) VALUES (?, 'script', 'x', 'x', 'read', 1, ?)").run(p.id, Date.now() + 1e6);
  assert.equal((await call(a, 'DELETE', `/api/admin/users/${p.id}/company`)).body.removed, 1);
  assert.equal(await me(cookie), undefined);
  assert.equal(pdb.prepare('SELECT COUNT(*) n FROM api_keys WHERE user_id = ?').get(p.id).n, 0);

  assert.equal((await tie(a, { sub: 'boss-to-untie', email: a.email })).to, '/?signin=tied');
  const elsewhere = users.createSession(a.id);
  assert.equal((await call(a, 'DELETE', `/api/admin/users/${a.id}/company`)).body.removed, 1);
  assert.equal((await me(a.cookie)).id, a.id);
  assert.equal(users.resolveSession(elsewhere), null);
});

test('an invitation stands for the password, never for the second factor too', async () => {
  const a = boss();
  await set(a, { create: 'user' });
  const came = await goIn({ sub: 'invited-later', email: 'invited-later@example.test' });
  const { id } = await me(came.cookie);
  pdb.prepare('UPDATE users SET totp_since = 1, totp_secret = ?, recovery_codes = ? WHERE id = ?').run(seal(newSecret()), JSON.stringify([crypto.createHash('sha256').update('CCCCCDDDDD').digest('hex')]), id);
  const { inviteCode } = (await call(a, 'POST', `/api/admin/users/${id}/invite`)).body;
  const claim = (more) => call(null, 'POST', '/api/auth/login', { email: 'invited-later@example.test', password, inviteCode, ...more });
  const password = secretWord();
  const first = await claim({});
  assert.deepEqual([first.status, first.body.needsCode], [401, true]);
  assert.equal((await claim({ code: '000000' })).status, 401);
  assert.equal((await claim({ inviteCode: 'AAAAA-BBBBB-CCCCC-DDDDD' })).body.needsCode, undefined, 'who has no invitation is not told that there is a second factor');
  assert.equal(users.getUser(id).hasPassword, false);
  assert.equal((await claim({ code: 'CCCCCDDDDD' })).body.claimed, true);
  await set(a, { create: 'no' });
});

/* ------------------------------ the directory (SCIM) ------------------------ */

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const patchOf = (...Operations) => ({ schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations });

test('the directory of the company makes, suspends and deletes accounts, and touches no administrator', async () => {
  const a = boss();
  assert.equal((await call(null, 'GET', '/scim/v2/Users')).status, 404, 'off');
  const { key } = (await call(a, 'POST', '/api/admin/scim/key')).body;
  assert.ok(!JSON.stringify((await call(a, 'GET', '/api/admin/scim')).body).includes(key), 'shown once');
  const scim = (method, url, body, bearer = key) => call(null, method, `/scim/v2${url}`, body, { authorization: `Bearer ${bearer}`, 'content-type': 'application/scim+json' });
  assert.equal((await scim('GET', '/Users', undefined, `scim_${'x'.repeat(43)}`)).status, 401);
  assert.equal((await call(null, 'GET', '/api/admin/users', undefined, { authorization: `Bearer ${key}` })).status, 401, 'good for nothing else');
  assert.equal((await scim('GET', '/ServiceProviderConfig')).body.patch.supported, true);

  const made = await scim('POST', '/Users', { schemas: [USER], userName: 'Lea@Example.test', externalId: 'e-1', name: { givenName: 'Lea', familyName: 'Neri' }, active: true });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.match(made.headers.get('content-type'), /scim\+json/);
  const { id } = made.body;
  assert.deepEqual([users.getUser(id).email, users.getUser(id).name, users.getUser(id).role, users.getUser(id).source], ['lea@example.test', 'Lea Neri', 'viewer', 'scim']);
  assert.equal((await scim('POST', '/Users', { userName: 'lea@example.test' })).body.scimType, 'uniqueness');
  const find = async (f) => (await scim('GET', `/Users?filter=${encodeURIComponent(f)}`)).body;
  assert.equal((await find('userName eq "LEA@example.test"')).Resources[0].id, id);
  assert.equal((await find('externalId eq "e-1"')).totalResults, 1);
  assert.equal((await find('userName eq "nobody@example.test"')).totalResults, 0);
  assert.equal((await find('userName sw "a"')).scimType, 'invalidFilter');
  assert.equal((await scim('GET', '/Users?startIndex=2&count=1')).body.itemsPerPage, 1);

  const session = users.createSession(id);
  assert.equal((await scim('PATCH', `/Users/${id}`, patchOf({ op: 'Replace', path: 'active', value: 'False' }))).body.active, false, 'as Entra writes it');
  assert.equal(users.resolveSession(session), null, 'out at once');
  assert.equal((await scim('PATCH', `/Users/${id}`, patchOf({ op: 'replace', value: { active: true, displayName: 'Lea N.', title: 'ignored' } }))).body.displayName, 'Lea N.');
  assert.equal(users.getUser(id).status, 'active');
  assert.equal((await scim('PATCH', `/Users/${id}`, patchOf({ op: 'replace', path: 'userName', value: 'boss@example.test' }))).status, 400, 'an address signs approvals');

  // What a request does not say stays as it is; and what somebody of ISL took away, the directory does not give back.
  const active = async (m, b) => (await scim(m, `/Users/${id}`, b)).body.active;
  assert.equal(await active('PATCH', patchOf({ op: 'replace', path: 'active', value: false })), false);
  assert.equal(await active('PUT', { userName: 'lea@example.test', displayName: 'Lea N.' }), false);
  assert.equal(await active('PUT', { userName: 'lea@example.test', active: true }), true);
  await call(a, 'PATCH', `/api/admin/users/${id}`, { status: 'disabled' });
  assert.equal(await active('PUT', { userName: 'lea@example.test', active: true }), false);
  assert.equal(await active('PATCH', patchOf({ op: 'replace', path: 'active', value: true })), false);
  assert.equal((await scim('DELETE', `/Users/${id}`)).status, 204);
  assert.equal(users.getUser(id).status, 'disabled', 'or it would be enough to make it again');
  assert.equal((await call(a, 'PATCH', `/api/admin/users/${id}`, { status: 'active' })).body.status, 'active');

  for (const [m, b] of [['PUT', { userName: a.email, active: false }], ['PATCH', patchOf({ op: 'replace', path: 'active', value: false })], ['DELETE', undefined]]) assert.equal((await scim(m, `/Users/${a.id}`, b)).status, 403, m);
  assert.equal(users.getUser(a.id).status, 'active');

  const here = person();
  assert.equal((await scim('DELETE', `/Users/${here.id}`)).status, 204);
  assert.equal(users.getUser(here.id).status, 'disabled', 'one that was here before is suspended');
  assert.equal((await scim('DELETE', `/Users/${id}`)).status, 204);
  assert.equal((await scim('GET', `/Users/${id}`)).status, 404);

  assert.equal((await call(a, 'DELETE', '/api/admin/scim')).body.on, false);
  assert.equal((await scim('GET', '/Users')).status, 404);
});

test('the groups of the directory open only what somebody here gave them', async () => {
  const [a, q] = [boss(), project('Vault')];
  const { key } = (await call(a, 'POST', '/api/admin/scim/key')).body;
  const scim = (method, url, body) => call(null, method, `/scim/v2${url}`, body, { authorization: `Bearer ${key}`, 'content-type': 'application/scim+json' });
  const [x, y] = [person({ role: 'viewer' }), person({ role: 'viewer' })];
  await call(a, 'POST', '/api/admin/groups', { name: 'Made here' });
  assert.equal((await scim('POST', '/Groups', { displayName: 'made here' })).status, 409);
  const g = (await scim('POST', '/Groups', { displayName: 'Keepers', externalId: 'g-1', members: [{ value: x.id }] })).body;
  assert.equal(roleFor(q, x), 'viewer', 'nothing yet');
  assert.equal((await call(a, 'PUT', `/api/admin/groups/${g.id}/roles/${q}`, { role: 'owner' })).status, 200);
  assert.equal(roleFor(q, x), 'owner');
  await scim('PATCH', `/Groups/${g.id}`, patchOf({ op: 'Add', path: 'members', value: [{ value: y.id }] }));
  assert.equal(roleFor(q, y), 'owner');
  await scim('PATCH', `/Groups/${g.id}`, patchOf({ op: 'Remove', path: `members[value eq "${x.id}"]` }));
  assert.deepEqual([roleFor(q, x), roleFor(q, y)], ['viewer', 'owner']);
  assert.equal((await scim('PATCH', `/Groups/${g.id}`, patchOf({ op: 'Add', path: 'members', value: [{ value: x.id }, { value: 'nobody' }] }))).status, 404);
  assert.equal(roleFor(q, x), 'viewer', 'half a list is worse than none');
  assert.equal((await scim('GET', `/Groups?excludedAttributes=members&filter=${encodeURIComponent('displayName eq "Keepers"')}`)).body.Resources[0].members, undefined);
  assert.equal((await scim('GET', '/Groups')).body.totalResults, 1, 'only its own');
  await scim('PUT', `/Groups/${g.id}`, { displayName: 'Keepers of the vault', members: [] });
  assert.equal(roleFor(q, y), 'viewer');
  assert.equal((await scim('DELETE', `/Groups/${listGroups().find((h) => h.name === 'Made here').id}`)).status, 404);
  assert.equal((await scim('DELETE', `/Groups/${g.id}`)).status, 204);
  await call(a, 'DELETE', '/api/admin/scim');
});

/* -------------------------------- personal data ----------------------------- */

test('somebody takes a copy of what ISL knows about them, without any secret in it', async () => {
  const p = person({ name: 'Mia' });
  await call(p, 'PUT', '/api/preferences', {});
  const r = await call(p, 'GET', '/api/auth/my-data');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.equal(r.body.about.email, p.email);
  assert.ok(r.body.platform.users.length === 1 && r.body.platform.sessions.length === 1 && r.body.platform.audit.length >= 1);
  const row = pdb.prepare('SELECT pass_hash FROM users WHERE id = ?').get(p.id);
  for (const secret of [row.pass_hash, pdb.prepare('SELECT token FROM sessions WHERE user_id = ?').get(p.id).token, p.token]) assert.ok(!JSON.stringify(r.body).includes(secret));
  assert.equal((await call(person({ rights: ['users.manage'] }), 'GET', `/api/admin/users/${p.id}/data`)).status, 403);
  assert.equal((await call(boss(), 'GET', `/api/admin/users/${p.id}/data`)).body.about.name, 'Mia');
});

test('a person is taken away: no account, no name where it can be changed, and the record stays whole', async () => {
  const [a, p, q] = [boss(), person({ role: 'admin' }), project('Old')];
  const other = person();
  grantRole(q, other.id, 'approver', p.email);
  await call(p, 'POST', '/api/admin/groups', { name: 'By them' });
  const erase = (as, email) => call(as, 'POST', `/api/admin/users/${p.id}/erase`, { email });
  assert.equal((await erase(a, 'wrong@example.test')).status, 400);
  assert.equal((await erase(person({ rights: ['users.manage'] }), p.email)).status, 403);
  const done = await erase(a, p.email);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.match(done.body.as, /^removed-[0-9a-f]{12}$/);
  assert.ok(done.body.changed >= 2);
  assert.equal(users.getUser(p.id), undefined);
  assert.equal(pdb.prepare('SELECT granted_by FROM project_roles WHERE user_id = ?').get(other.id).granted_by, done.body.as);
  assert.equal(pdb.prepare("SELECT created_by FROM people_groups WHERE name = 'By them'").get().created_by, done.body.as);
  for (const t of ['project_roles', 'people_groups', 'group_members', 'group_roles', 'custom_roles', 'users', 'platform_settings']) assert.ok(!JSON.stringify(pdb.prepare(`SELECT * FROM ${t}`).all()).includes(p.email), t);
  assert.equal(verifyAuditChain().ok, true, 'the chain is whole');
  const [last] = said('user.erased');
  assert.ok(!JSON.stringify(last).includes(p.email));
});
