import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { attachUser } from '../src/platform/authMiddleware.js';
import { enforceAccess, requireSession } from '../src/platform/accessPolicy.js';
import { createGroup, setMember } from '../src/platform/groups.js';
import { listAudit, pdb } from '../src/platform/platformDb.js';
import { erasePerson } from '../src/platform/personalData.js';
import { createProject } from '../src/platform/projects.js';
import { createRole, deleteRole, giveRole } from '../src/platform/rbac.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import * as users from '../src/platform/users.js';
import { tempDir } from './tempDir.js';

/** The dashboards people put together: whose they are, who else sees them, and what happens when somebody leaves. */
const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
let server, base, shop, boss;
before(async () => {
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  shop = createProject({ name: 'Shop', codePath: tempDir('shop') });
  setActiveProjectConfig(resolveProjectConfig(shop));
  boss = person({ role: 'admin' });
});
after(() => server.close());

let n = 0;
function person(more = {}) {
  const u = users.createUser({ email: `b${++n}@example.test`, name: `Person ${n}`, password: randomBytes(9).toString('hex'), ...more });
  return { ...u, cookie: `isl_session=${users.createSession(u.id)}` };
}
const call = async (as, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: as.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const PANELS = [{ id: 'health', wide: true }, { id: 'runs' }];
const make = async (as, more = {}) => { const r = await call(as, 'POST', '/api/boards', { name: 'Monday', panels: PANELS, ...more }); assert.equal(r.status, 200, r.body.error); return r.body; };
const seen = async (as) => (await call(as, 'GET', '/api/boards')).body.boards;

test('a dashboard belongs to who made it, and nobody else knows of it until it is shared', async () => {
  const ann = person(), bob = person();
  const b = await make(ann);
  assert.deepEqual([b.name, b.mine, b.mayChange, b.panels], ['Monday', true, true, [{ id: 'health', wide: true }, { id: 'runs', wide: false }]]);
  assert.deepEqual((await seen(ann)).map((x) => x.id), [b.id]);
  for (const other of [bob, boss]) {
    assert.ok(!(await seen(other)).some((x) => x.id === b.id), 'not even an administrator');
    assert.equal((await call(other, 'PUT', `/api/boards/${b.id}`, { name: 'Mine now' })).status, 404);
    assert.equal((await call(other, 'DELETE', `/api/boards/${b.id}`)).status, 404);
  }
  assert.equal((await fetch(`${base}/api/boards`)).status, 401);
});

test('shared with everybody, who looks sees it and cannot change it, and an administrator can', async () => {
  const ann = person(), bob = person();
  const b = await make(ann, { name: 'For all', shared: { everyone: true } });
  const his = (await seen(bob)).find((x) => x.id === b.id);
  assert.deepEqual([his.mine, his.mayChange, his.owner], [false, false, ann.name]);
  assert.deepEqual(his.shared, { everyone: true, roles: [], groups: [] }, 'who else sees it is told to who may change it');
  assert.equal((await call(bob, 'PUT', `/api/boards/${b.id}`, { name: 'Mine now' })).status, 403);
  assert.equal((await call(bob, 'DELETE', `/api/boards/${b.id}`)).status, 403);
  assert.equal((await call(boss, 'PUT', `/api/boards/${b.id}`, { name: 'Put in order' })).status, 200);
  assert.ok(listAudit(50).some((a) => a.action === 'board.shared' && a.target === 'For all'), 'sharing with others is written in the record');
});

test('shared with a role, it reaches who has that role in the open project, also one made here', async () => {
  const ann = person(), viewer = person(), checker = person();
  const role = createRole({ name: 'Controller', capabilities: ['project.read'] }, boss.email);
  giveRole(shop.id, boss, users.getUser(viewer.id), 'viewer');
  giveRole(shop.id, boss, users.getUser(checker.id), role.id);
  const b = await make(ann, { name: 'Controllers', shared: { roles: [role.id] } });
  assert.deepEqual(b.shared.roleNames, ['Controller']);
  assert.ok((await seen(checker)).some((x) => x.id === b.id));
  assert.ok(!(await seen(viewer)).some((x) => x.id === b.id));
  assert.equal((await call(ann, 'POST', '/api/boards', { name: 'x', panels: PANELS, shared: { roles: ['nobody'] } })).status, 400);
  giveRole(shop.id, boss, users.getUser(checker.id), 'viewer');
  assert.ok(!(await seen(checker)).some((x) => x.id === b.id), 'without the role any more, it is gone');
  deleteRole(role.id, boss.email);
  assert.equal((await call(ann, 'PUT', `/api/boards/${b.id}`, { name: 'Still opens' })).status, 200, 'a role that was deleted does not lock the dashboard');
});

test('shared with a group, only with one the person can know of', async () => {
  const ann = person(), bob = person(), eve = person();
  const sales = createGroup(boss, { name: 'Sales' }), secret = createGroup(boss, { name: 'Secret plan' });
  for (const p of [ann, bob]) setMember(boss, sales.id, p.id, true);
  setMember(boss, secret.id, eve.id, true);
  const offered = (await call(ann, 'GET', '/api/boards')).body.mayShareWith;
  assert.deepEqual(offered.groups.map((g) => g.name), ['Sales'], 'the other groups are not even named');
  assert.ok((await call(boss, 'GET', '/api/boards')).body.mayShareWith.groups.length >= 2);
  assert.equal((await call(ann, 'POST', '/api/boards', { name: 'x', panels: PANELS, shared: { groups: [secret.id] } })).status, 400);
  const b = await make(ann, { name: 'Sales board', shared: { groups: [sales.id] } });
  assert.ok((await seen(bob)).some((x) => x.id === b.id));
  assert.ok(!(await seen(eve)).some((x) => x.id === b.id));
  setMember(boss, sales.id, ann.id, false);
  const kept = await call(ann, 'PUT', `/api/boards/${b.id}`, { shared: { groups: [sales.id] } });
  assert.equal(kept.status, 200, 'out of the group, the author can still save it as it was');
});

test('two people at once: the second one is told, and nothing is written over', async () => {
  const ann = person();
  const b = await make(ann);
  const first = await call(ann, 'PUT', `/api/boards/${b.id}`, { name: 'First', updatedAt: b.updatedAt });
  assert.ok(first.body.updatedAt > b.updatedAt);
  const second = await call(ann, 'PUT', `/api/boards/${b.id}`, { name: 'Second', updatedAt: b.updatedAt });
  assert.equal(second.status, 409);
  assert.equal((await seen(ann))[0].name, 'First');
});

test('what is written is checked: a name, at least one panel, and only names of panels', async () => {
  const ann = person();
  for (const wrong of [{ name: ' ' }, { panels: [] }, { panels: 'health' }, { panels: [{ id: '<script>' }] }, { panels: Array.from({ length: 25 }, (_, i) => ({ id: `p${i}` })) }]) assert.equal((await call(ann, 'POST', '/api/boards', { name: 'x', panels: PANELS, ...wrong })).status, 400, JSON.stringify(wrong));
  const b = await make(ann, { name: '  Two\n words  ', panels: [{ id: 'health' }, { id: 'health', wide: true }, { id: 'runs', more: 'x' }] });
  assert.deepEqual([b.name, b.panels], ['Two words', [{ id: 'health', wide: false }, { id: 'runs', wide: false }]]);
  for (let i = 1; i < 50; i++) pdb.prepare('INSERT INTO boards (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)').run(`${ann.id}-${i}`, ann.id, 'x');
  assert.equal((await call(ann, 'POST', '/api/boards', { name: 'One too many', panels: PANELS })).status, 409);
});

test('when somebody leaves, their own dashboards go and the shared ones stay, for an administrator to look after', async () => {
  for (const leave of [(id) => users.deleteUser(id, boss.email), (id) => erasePerson(id, { actor: boss.email })]) {
    const ann = person(), bob = person();
    const own = await make(ann), all = await make(ann, { name: 'Of the team', shared: { everyone: true } });
    leave(ann.id);
    assert.equal(pdb.prepare('SELECT COUNT(*) AS n FROM boards WHERE id = ?').get(own.id).n, 0);
    assert.equal((await seen(bob)).find((x) => x.id === all.id).owner, null);
    assert.equal((await call(bob, 'DELETE', `/api/boards/${all.id}`)).status, 403);
    assert.equal((await call(boss, 'DELETE', `/api/boards/${all.id}`)).status, 200);
  }
});
