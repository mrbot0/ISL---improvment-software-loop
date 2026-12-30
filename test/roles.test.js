import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ACTIVE_PROJECT_ID, AGENTS_ROOT, DATA_DIR, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { PART_NAMES, PART_NEEDS } from '../src/core/settingsFile.js';
import { attachUser } from '../src/platform/authMiddleware.js';
import { activateProject } from '../src/platform/activeProject.js';
import { asksForPassword, capabilityFor, enforceAccess, eventFor, requireFreshPassword, requireSession } from '../src/platform/accessPolicy.js';
import { CAPABILITIES, CAPABILITY_GROUPS, NEEDS, ROLE_CAPS, withWhatTheyNeed } from '../src/platform/capabilities.js';
import { forgetAttempts } from '../src/platform/loginGuard.js';
import { listAudit, pdb } from '../src/platform/platformDb.js';
import { createProject } from '../src/platform/projects.js';
import { mayUseFolder, setProjectFolders } from '../src/platform/projectFolders.js';
import { projectsOverview } from '../src/platform/projectsOverview.js';
import { accessOf, can, createRole, deleteRole, giveRole, grantRole, listProjectRoles, listRoles, revokeRole, roleFor, takeRole, updateRole } from '../src/platform/rbac.js';
import { RIGHTS, hasRight } from '../src/platform/rights.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import * as users from '../src/platform/users.js';
import { tempDir } from './tempDir.js';

/** Who may do what: in a project, with ISL itself, and to the other people. */
const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess, requireFreshPassword);
mountPlatformRoutes(app, {});
let server, base;
before(async () => {
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Open one', codePath: tempDir('open') })));
});
after(() => server.close());
beforeEach(() => forgetAttempts());

let n = 0;
/** Somebody who signed in now, with the password only this test knows. */
function person(more = {}) {
  const password = randomBytes(9).toString('hex');
  const u = users.createUser({ email: `r${++n}@example.test`, password, ...more });
  const token = users.createSession(u.id);
  return { ...u, password, token, cookie: `isl_session=${token}` };
}
const call = async (as, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: as.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const project = (name) => createProject({ name, codePath: tempDir('p') }).id;
const long = (token) => pdb.prepare('UPDATE sessions SET created_at = 1, proved_at = NULL WHERE user_id = ?').run(users.resolveSession(token).id);

/* ------------------------------ in a project ------------------------------ */

test('every single thing that can be allowed is asked for by some route, and every route asks for one that exists', () => {
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
  const asked = new Set(files('src').flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/app\.(get|post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)].map((m) => capabilityFor(m[1].toUpperCase(), m[2].replace(/:\w+/g, 'x')))));
  asked.delete(null);
  assert.deepEqual([...asked].sort(), [...CAPABILITIES].sort());
  assert.deepEqual(Object.keys(PART_NEEDS).sort(), [...PART_NAMES].sort(), 'each part of a settings file says what it weighs');
  for (const c of [...Object.entries(NEEDS).flat(), ...Object.values(PART_NEEDS).flat()]) assert.ok(CAPABILITIES.includes(c), c);
});

test('the roles that come with ISL still allow what they did, and an auditor never reads the code', () => {
  assert.deepEqual(ROLE_CAPS.owner, CAPABILITIES);
  assert.ok(['loop.run', 'agents.run', 'services.run', 'files.write', 'scope.write', 'models.write', 'agents.write'].every((c) => ROLE_CAPS.operator.includes(c)));
  assert.ok(!CAPABILITY_GROUPS.decide.some((c) => ROLE_CAPS.operator.includes(c)));
  assert.ok(!ROLE_CAPS.auditor.includes('code.read'));
  assert.deepEqual(withWhatTheyNeed(['chat.use', 'nonsense']), ['project.read', 'code.read', 'chat.use'], 'what a thing cannot do without comes with it');
});

test('a company makes its own role: a copy with fewer or more things, the same in every project', () => {
  const release = createRole({ name: 'Release manager', description: 'Ships, and does not touch the rules', capabilities: ['deploy.promote', 'deploy.revert', 'code.read'] }, 'root@example.test');
  assert.equal(release.id, 'release-manager');
  const p = project('Shop');
  const ann = person();
  grantRole(p, ann.id, release.id);
  assert.deepEqual([can(p, ann, 'deploy.promote'), can(p, ann, 'loop.run'), roleFor(p, ann)], [true, false, 'release-manager']);
  assert.equal(accessOf(p, ann).roleName, 'Release manager');
  updateRole(release.id, { capabilities: ['project.read'] });
  assert.equal(can(p, ann, 'deploy.promote'), false, 'a change holds at once for who has it');
  assert.throws(() => deleteRole(release.id), { status: 409 }, 'not while somebody has it');
  assert.throws(() => createRole({ name: 'release MANAGER', capabilities: [] }), { status: 409 });
  assert.throws(() => createRole({ name: 'x', capabilities: ['all.of.it'] }), { status: 400 });
  for (const id of ['owner', 'viewer']) assert.throws(() => updateRole(id, { capabilities: [] }), { status: 400 }, 'the ones of ISL do not change');
  revokeRole(p, ann.id);
  assert.deepEqual(deleteRole(release.id), { deleted: true });
  assert.ok(!listRoles().some((r) => r.id === release.id));
  assert.ok(listAudit(50).some((r) => r.action === 'role.changed' && /"removed"/.test(r.detail)), 'what was added and taken away is on the record');
});

test('a role that is no longer there opens nothing', () => {
  const p = project('Orphan');
  const bob = person();
  pdb.prepare("INSERT INTO project_roles (project_id, user_id, role, granted_at) VALUES (?, ?, 'gone', 1)").run(p, bob.id);
  assert.equal(roleFor(p, bob), null);
  assert.equal(can(p, bob, 'project.read'), false);
});

test('a role given until a day ends by itself, and the usual one comes back', () => {
  const p = project('Until');
  const boss = person({ role: 'admin' });
  const cat = person({ role: 'viewer' });
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  assert.ok(giveRole(p, boss, cat, 'approver', { until: day }).until > Date.now() + 2 * 86_400_000);
  assert.equal(can(p, cat, 'review.decide'), true);
  pdb.prepare('UPDATE project_roles SET expires_at = ? WHERE user_id = ?').run(Date.now() - 1, cat.id);
  assert.equal(roleFor(p, cat), 'viewer');
  assert.equal(listProjectRoles(p)[0].ended, true);
  for (const until of ['2001-01-01', 'soon', Date.now() + 9 * 366 * 86_400_000]) assert.throws(() => giveRole(p, boss, cat, 'approver', { until }), { status: 400 }, String(until));
});

test('nobody gives, or takes from somebody, more than they may do', () => {
  const p = project('Ladder');
  createRole({ name: 'Team lead', capabilities: ['roles.write', 'loop.run', 'backlog.write'] });
  const [boss, lead, dan, eve] = [person({ role: 'admin' }), person(), person({ role: 'viewer' }), person()];
  grantRole(p, lead.id, 'team-lead');
  createRole({ name: 'Starter', capabilities: ['loop.run'] });
  assert.throws(() => giveRole(p, lead, dan, 'approver'), { status: 403 }, 'more than the lead has');
  assert.throws(() => giveRole(p, lead, lead, 'owner'), { status: 403 }, 'not to themselves either');
  assert.throws(() => giveRole(p, lead, eve, 'starter'), { status: 403 }, 'eve may already do more than the lead');
  grantRole(p, dan.id, 'starter');
  assert.equal(giveRole(p, lead, dan, 'team-lead').role, 'team-lead');
  const fay = person();
  grantRole(p, fay.id, 'starter');
  assert.throws(() => takeRole(p, lead, fay), { status: 403 }, 'without it fay would be an operator again, which is more');
  assert.throws(() => giveRole(p, lead, fay, 'starter', { until: '2099-01-01' }), { status: 400 });
  assert.throws(() => giveRole(p, lead, fay, 'starter', { until: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10) }), { status: 403 }, 'nor on a day that comes later');
  assert.equal(takeRole(p, boss, fay).removed, 1);
  assert.throws(() => giveRole(p, boss, boss, 'viewer'), { status: 400 }, 'an administrator does everything already');
  assert.throws(() => giveRole(p, eve, dan, 'viewer'), { status: 403 }, 'eve cannot hand out roles');
});

test('who has a role for a while leaves nobody one that lasts longer, themselves included', async () => {
  const p = project('Lent');
  const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const [guest, friend, owner] = [person({ rights: ['users.manage'] }), person(), person()];
  grantRole(p, guest.id, 'owner', 'boss', { until: day(5) });
  assert.throws(() => giveRole(p, guest, guest, 'owner'), { status: 403 }, 'the same role with no end');
  assert.throws(() => giveRole(p, guest, guest, 'owner', { until: day(30) }), { status: 403 });
  assert.throws(() => giveRole(p, guest, friend, 'approver'), { status: 403 });
  assert.ok(giveRole(p, guest, friend, 'approver', { until: day(4) }).until);
  assert.equal(giveRole(p, guest, friend, 'viewer').until, null, 'what they may do anyway has no such limit');
  // Nor through the account of somebody who has the role for good.
  grantRole(p, owner.id, 'owner');
  assert.equal((await call(guest, 'PATCH', `/api/admin/users/${owner.id}`, { password: 'a new one, long' })).status, 403);
});

test('a closed project is not even named to who has no role in it', async () => {
  const secret = project('Secret plan');
  const [boss, guest, other] = [person({ role: 'admin' }), person({ role: 'viewer' }), person()];
  assert.equal((await call(other, 'PUT', `/api/projects/${secret}/closed`, { closed: true })).status, 403);
  assert.deepEqual((await call(boss, 'PUT', `/api/projects/${secret}/closed`, { closed: true })).body, { closed: true });
  assert.equal(roleFor(secret, other), null);
  const names = async (who) => (await call(who, 'GET', '/api/projects')).body.list.map((x) => x.name);
  assert.ok(!(await names(other)).includes('Secret plan'));
  assert.ok(!projectsOverview(other).some((x) => x.id === secret));
  grantRole(secret, guest.id, 'viewer');
  assert.ok((await names(guest)).includes('Secret plan'));
  assert.equal((await call(other, 'POST', '/api/projects/active', { id: secret })).status, 403);
});

test('when the open project is closed to somebody, nothing of it leaves: no page, no event', async () => {
  const [boss, out] = [person({ role: 'admin' }), person()];
  try {
    assert.deepEqual((await call(boss, 'PUT', `/api/projects/${ACTIVE_PROJECT_ID}/closed`, { closed: true })).body, { closed: true });
    const seen = (await call(out, 'GET', '/api/projects')).body;
    assert.equal(seen.active, null);
    assert.deepEqual(accessOf(ACTIVE_PROJECT_ID, out), { role: null, roleName: null, capabilities: [] });
    const status = (method, url) => { let s = 200; enforceAccess({ method, path: url, user: out }, { status(x) { s = x; return this; }, json() {} }, () => {}); return s; };
    assert.deepEqual(['/api/state', '/api/inbox', '/api/notifications', '/api/projects/active', '/api/governance/roles'].map((u) => status('GET', u)), [403, 403, 403, 403, 403]);
    assert.deepEqual(['/api/projects', '/api/auth/me', '/api/preferences', '/api/dashboard-config'].map((u) => status('GET', u)), [200, 200, 200, 200]);
    assert.equal(eventFor(out, { id: 1, type: 'iteration.started' }), null);
    assert.equal(eventFor(out, { id: 1, type: 'project.changed' }).type, 'project.changed', 'the list of the projects is on every page');
  } finally { await call(boss, 'PUT', `/api/projects/${ACTIVE_PROJECT_ID}/closed`, { closed: false }); }
  assert.equal(roleFor(ACTIVE_PROJECT_ID, out), 'operator');
});

/* ------------------------------ with ISL itself ------------------------------ */

test('a right opens its own pages and no others, and a key never has one', async () => {
  setProjectFolders([tempDir('rights')]);
  const doors = { 'users.manage': '/api/admin/users', 'projects.manage': '/api/projects/browse', 'data.manage': '/api/admin/backups', 'platform.settings': '/api/admin/dashboard-config', 'audit.view': '/api/admin/audit', 'company.rules': '/api/admin/company-rules' };
  assert.deepEqual(Object.keys(doors).sort(), [...RIGHTS].sort());
  for (const right of RIGHTS) {
    const p = person({ rights: [right] });
    for (const [r, url] of Object.entries(doors)) assert.equal((await call(p, 'GET', url)).status, r === right ? 200 : 403, `${right} on ${url}`);
    assert.equal((await call(p, 'GET', '/api/admin/overview')).status, 200);
    assert.equal((await call(p, 'GET', '/api/admin/audit/page?who=nobody&limit=5')).status, right === 'audit.view' ? 200 : 403, `${right} on a page of the record`);
    for (const url of ['/api/admin/databases', '/api/admin/db/tables']) assert.equal((await call(p, 'GET', url)).status, 403, 'the databases are for administrators');
  }
  const none = person();
  for (const url of [...Object.values(doors), '/api/admin/overview']) assert.equal((await call(none, 'GET', url)).status, 403, url);
  assert.equal(hasRight({ role: 'admin', limits: {} }, 'users.manage'), false);
  assert.throws(() => users.createUser({ email: 'odd@example.test', rights: ['everything'] }), { status: 400 });
});

test('who looks after the projects becomes the owner of the ones they add', async () => {
  const p = person({ rights: ['projects.manage'] });
  const folder = tempDir('theirs');
  setProjectFolders([folder]);
  const made = (await call(p, 'POST', '/api/projects', { name: 'Theirs', codePath: folder })).body;
  assert.equal(roleFor(made.id, p), 'owner');
  assert.equal((await call(p, 'GET', '/api/projects')).body.list.find((x) => x.id === made.id).mayChange, true);
  assert.equal((await call(p, 'PATCH', `/api/projects/${made.id}`, { name: 'Still theirs' })).body.name, 'Still theirs');
  assert.equal(listAudit(20).find((a) => a.action === 'project.updated').actor, p.email);
});

test('who adds projects does it in the folders an administrator named, and never takes the one of ISL or of somebody else', async () => {
  const [p, boss, plain] = [person({ rights: ['projects.manage'] }), person({ role: 'admin' }), person()];
  const root = tempDir('allowed');
  const sub = (name) => { const at = path.join(root, name); fs.mkdirSync(at, { recursive: true }); return at; };
  const add = async (codePath, as = p) => (await call(as, 'POST', '/api/projects', { name: 'Taken', codePath })).status;
  const folders = (list, as = boss) => call(as, 'PUT', '/api/admin/project-folders', { folders: list });

  assert.equal((await folders([])).status, 200);
  assert.equal(await add(sub('free')), 409, 'nobody named a folder yet');
  assert.equal((await folders([root], p)).status, 403);
  assert.equal((await folders(['src'])).status, 400);
  assert.equal((await folders([path.join(root, 'nowhere')])).status, 400);
  assert.equal((await folders([root, DATA_DIR, AGENTS_ROOT])).status, 200);
  assert.equal(await add(sub('free')), 200);

  const outside = tempDir('outside');
  fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
  fs.mkdirSync(path.join(outside, 'inner'));
  for (const at of [outside, path.join(root, 'link'), path.join(root, 'link', 'inner'), path.join(root, '..'), path.join(root, 'nowhere'), 'free', '']) assert.equal(await add(at), 403, at);
  // ISL itself, where the databases are, and what holds or is inside a project of others.
  const theirs = createProject({ name: 'Of others', codePath: sub('others/app') });
  sub('others/app/src');
  for (const at of [DATA_DIR, AGENTS_ROOT, path.join(AGENTS_ROOT, 'src'), sub('others/app'), sub('others/app/src'), sub('others'), root]) assert.equal(await add(at), 403, at);
  // A folder inside a repository is the whole repository, for git; and what git keeps can be somewhere else.
  fs.mkdirSync(path.join(outside, 'repo', '.git'), { recursive: true });
  fs.writeFileSync(path.join(sub('pointer'), '.git'), `gitdir: ${path.join(outside, 'repo', '.git')}\n`);
  assert.equal(await add(sub('pointer')), 403);
  fs.mkdirSync(path.join(outside, 'mono', '.git'), { recursive: true });
  fs.mkdirSync(path.join(outside, 'mono', 'part'));
  await folders([root, path.join(outside, 'mono', 'part')]);
  assert.equal(await add(path.join(outside, 'mono', 'part')), 403);

  // Looking for one, and asking what is in it, stays inside too.
  const look = (dir, as = p) => call(as, 'GET', `/api/projects/browse?${new URLSearchParams({ dir })}`);
  assert.equal((await look('')).body.dirs.length, 2);
  assert.equal((await look(root)).body.parent, '');
  assert.equal((await look(outside)).status, 403);
  assert.equal((await look(outside, boss)).status, 200);
  assert.equal((await call(p, 'POST', '/api/projects/validate-path', { path: outside })).status, 403);
  assert.equal((await look(sub('others/app'))).status, 403, 'nor is the folder of somebody else opened');
  assert.deepEqual((await look(sub('others'))).body.dirs, []);
  assert.deepEqual((await look(sub('others'), boss)).body.dirs, ['app']);

  // An owner for a while must not make of the same folder a project that has no end.
  const lent = createProject({ name: 'Lent', codePath: sub('lent') });
  grantRole(lent.id, p.id, 'owner', 'boss', { until: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
  assert.equal(await add(sub('lent')), 403);
  // Nor by moving the project away first, which would leave its folder to nobody.
  assert.equal((await call(p, 'PATCH', `/api/projects/${lent.id}`, { codePath: sub('elsewhere') })).status, 403);
  assert.equal((await call(p, 'POST', `/api/projects/${lent.id}/source`, { codePath: sub('elsewhere') })).status, 403);
  assert.equal((await call(p, 'PATCH', `/api/projects/${lent.id}`, { description: 'still theirs to change' })).status, 200);
  grantRole(lent.id, p.id, 'owner', 'boss');
  assert.equal(await add(sub('lent')), 200);

  // The right is not over the projects of the others.
  for (const [method, url, body] of [['PATCH', '', { name: 'Mine now' }], ['PATCH', '', { codePath: sub('free2') }], ['POST', '/archive'], ['POST', '/source', { codePath: sub('free2') }]]) {
    assert.equal((await call(p, method, `/api/projects/${theirs.id}${url}`, body)).status, 403, `${method} ${url}`);
  }
  assert.equal((await call(p, 'GET', '/api/projects')).body.list.find((x) => x.id === theirs.id).mayChange, false);
  await call(boss, 'PUT', `/api/projects/${theirs.id}/closed`, { closed: true });
  assert.ok(!JSON.stringify((await call(p, 'GET', '/api/projects')).body).includes(theirs.id));
  assert.equal((await call(p, 'PATCH', `/api/projects/${theirs.id}`, { name: 'x' })).status, 404, 'a closed one is not even there');
  // And with a project of their own they cannot move it where they could not have made it.
  grantRole(theirs.id, plain.id, 'owner', 'boss');
  assert.equal((await call(plain, 'PATCH', `/api/projects/${theirs.id}`, { name: 'x' })).status, 403, 'the owner still needs the right');
  const own = (await call(p, 'GET', '/api/projects')).body.list.find((x) => x.mayChange);
  assert.equal((await call(p, 'PATCH', `/api/projects/${own.id}`, { codePath: outside })).status, 403);
  assert.equal((await call(p, 'POST', `/api/projects/${own.id}/source`, { codePath: DATA_DIR })).status, 403);
});

test('a path that leads to another computer is refused before the disk is asked about it', (t) => {
  const p = person({ rights: ['projects.manage'] });
  setProjectFolders([tempDir('near')]);
  const seen = [];
  const { native } = fs.realpathSync;
  t.mock.method(fs.realpathSync, 'native', (at) => { seen.push(String(at)); return native(at); });
  for (const far of ['\\\\elsewhere.test\\share', '//elsewhere.test/share', '\\\\?\\UNC\\elsewhere.test\\share']) assert.throws(() => mayUseFolder(p, far), { status: 403 });
  assert.ok(!seen.some((at) => at.includes('elsewhere')), String(seen));
});

test('the project that is open does not show through when it is closed to somebody', async () => {
  const [boss, out] = [person({ role: 'admin' }), person({ rights: ['projects.manage'] })];
  activateProject(ACTIVE_PROJECT_ID);
  assert.equal((await call(out, 'GET', '/api/projects')).body.open, ACTIVE_PROJECT_ID);
  await call(boss, 'PUT', `/api/projects/${ACTIVE_PROJECT_ID}/closed`, { closed: true });
  try {
    const { body } = await call(out, 'GET', '/api/projects');
    assert.deepEqual([body.active, body.open, body.teams, body.access.role], [null, null, [], null]);
    assert.ok(!JSON.stringify(body).includes(ACTIVE_PROJECT_ID));
  } finally { await call(boss, 'PUT', `/api/projects/${ACTIVE_PROJECT_ID}/closed`, { closed: false }); }
});

/* ------------------------------ on the people ------------------------------ */

test('who manages people never becomes more than they are: no administrator, no right they lack, no better role', async () => {
  const keeper = person({ rights: ['users.manage'] });
  const boss = person({ role: 'admin' });
  const as = (method, url, body) => call(keeper, method, url, body).then((r) => r.status);
  assert.equal(await as('POST', '/api/admin/users', { email: 'a1@example.test', role: 'user' }), 200);
  assert.equal(await as('POST', '/api/admin/users', { email: 'a2@example.test', role: 'admin' }), 403);
  assert.equal(await as('POST', '/api/admin/users', { email: 'a3@example.test', rights: ['data.manage'] }), 403);
  assert.equal(await as('POST', '/api/admin/users', { email: 'a4@example.test', rights: ['users.manage'] }), 200);
  assert.equal(await as('PATCH', `/api/admin/users/${keeper.id}`, { role: 'admin' }), 403);
  assert.equal(await as('PATCH', `/api/admin/users/${keeper.id}`, { rights: RIGHTS }), 403);
  for (const [method, url, body] of [['PATCH', '', { password: 'a new one, long' }], ['PATCH', '', { status: 'disabled' }], ['DELETE', ''], ['DELETE', '/second-factor'], ['POST', '/revoke-sessions'], ['POST', '/invite']]) {
    assert.equal(await as(method, `/api/admin/users/${boss.id}${url}`, body), 403, `${method} ${url} on an administrator`);
  }
  // The owner of a project: they can be suspended, and not impersonated.
  const p = project('Owned');
  const owner = person();
  grantRole(p, owner.id, 'owner');
  assert.equal(await as('PATCH', `/api/admin/users/${owner.id}`, { password: 'a new one, long' }), 403, 'a new password is a way to become that person');
  assert.equal(await as('PUT', `/api/admin/users/${owner.id}/roles/${p}`, { role: 'viewer' }), 403);
  assert.equal(await as('DELETE', `/api/admin/users/${owner.id}`), 403, 'deleting cannot be taken back');
  assert.equal(await as('PATCH', `/api/admin/users/${owner.id}`, { status: 'disabled' }), 200);
  const plain = person();
  assert.equal(await as('PATCH', `/api/admin/users/${plain.id}`, { password: 'a new one, long', name: 'Plain' }), 200);
  assert.equal(users.getUser(plain.id).name, 'Plain');
  // Who only looks, and manages people, cannot make somebody who works.
  const clerk = person({ role: 'viewer', rights: ['users.manage'] });
  assert.equal((await call(clerk, 'POST', '/api/admin/users', { email: 'a5@example.test', role: 'user' })).status, 403);
  assert.equal((await call(clerk, 'POST', '/api/admin/users', { email: 'a6@example.test', role: 'viewer' })).status, 200);
  assert.equal((await call(clerk, 'PATCH', `/api/admin/users/${clerk.id}`, { role: 'user' })).status, 403);
});

test('the roles themselves are changed by an administrator only', async () => {
  const [keeper, boss] = [person({ rights: ['users.manage'] }), person({ role: 'admin' })];
  assert.equal((await call(keeper, 'GET', '/api/admin/roles')).status, 200);
  assert.equal((await call(keeper, 'POST', '/api/admin/roles', { name: 'Mine', capabilities: [] })).status, 403);
  const made = await call(boss, 'POST', '/api/admin/roles', { name: 'Night shift', capabilities: ['loop.run'] });
  assert.equal(made.status, 200);
  assert.deepEqual((await call(boss, 'PATCH', `/api/admin/roles/${made.body.id}`, { name: 'Night crew' })).body.capabilities, ['project.read', 'loop.run'], 'a new name keeps what it allows');
  assert.equal((await call(boss, 'DELETE', `/api/admin/roles/${made.body.id}`)).status, 200);
  assert.equal((await call(boss, 'DELETE', `/api/admin/roles/${made.body.id}`)).status, 404);
});

test('the page of a person says what they can open and why, and ends one browser at a time', async () => {
  const boss = person({ role: 'admin' });
  const gil = person();
  const p = project('Detail');
  await call(boss, 'PUT', `/api/admin/users/${gil.id}/roles/${p}`, { role: 'approver' });
  const second = users.createSession(gil.id, { agent: 'Phone' });
  const { body } = await call(boss, 'GET', `/api/admin/users/${gil.id}`);
  const here = body.projects.find((x) => x.id === p);
  assert.deepEqual([here.role, here.from, here.usual, here.mayChange], ['approver', 'given', 'operator', true]);
  assert.equal(body.projects.find((x) => x.id === ACTIVE_PROJECT_ID).from, 'usual');
  assert.equal(body.sessions.length, 2);
  assert.ok(!JSON.stringify(body).includes(second) && !JSON.stringify(body).includes('pass_hash'));
  const phone = body.sessions.find((s) => s.agent === 'Phone');
  assert.equal((await call(boss, 'DELETE', `/api/admin/users/${gil.id}/sessions/${phone.id}`)).body.sessions.length, 1);
  assert.equal(users.resolveSession(second), null);
  assert.ok(users.resolveSession(gil.token));
  // And everybody sees and ends their own, and only their own.
  const own = (await call(gil, 'GET', '/api/auth/sessions')).body.sessions;
  assert.deepEqual(own.map((s) => s.current), [true]);
  assert.equal((await call(gil, 'DELETE', `/api/auth/sessions/${(await call(boss, 'GET', '/api/auth/sessions')).body.sessions[0].id}`)).status, 404);
});

test('a deleted person leaves no role behind, and nobody suspends or deletes themselves', async () => {
  const boss = person({ role: 'admin' });
  const hal = person();
  const p = project('Left');
  grantRole(p, hal.id, 'approver');
  assert.equal((await call(boss, 'DELETE', `/api/admin/users/${hal.id}`)).status, 200);
  assert.deepEqual(listProjectRoles(p), []);
  assert.equal((await call(boss, 'DELETE', `/api/admin/users/${boss.id}`)).status, 400);
  assert.equal((await call(boss, 'PATCH', `/api/admin/users/${boss.id}`, { status: 'disabled' })).status, 400);
});

/* ------------------------------ the password again ------------------------------ */

test('what weighs asks for the password again when it was typed too long ago', async () => {
  assert.ok(asksForPassword('POST', '/API/admin/users/') && asksForPassword('DELETE', '/api/admin/roles/x') && asksForPassword('PUT', '/api/projects/shop/closed') && asksForPassword('POST', '/api/admin/backups/monday/restore'));
  assert.ok(!asksForPassword('GET', '/api/admin/users') && !asksForPassword('POST', '/api/control/start') && !asksForPassword('PUT', '/api/admin/backups/settings') && !asksForPassword('POST', '/api/admin/backups'));
  const boss = person({ role: 'admin' });
  long(boss.token);
  const invite = () => call(boss, 'POST', '/api/admin/users', { email: `late${++n}@example.test` });
  const first = await invite();
  assert.deepEqual([first.status, first.body.needsPassword], [403, true]);
  assert.equal((await call(boss, 'GET', '/api/admin/users')).status, 200, 'looking does not ask');
  assert.equal((await call(boss, 'POST', '/api/auth/confirm', { password: 'not this one' })).status, 400);
  assert.equal((await invite()).status, 403);
  assert.equal((await call(boss, 'POST', '/api/auth/confirm', { password: boss.password })).status, 200);
  assert.equal((await invite()).status, 200);
});
