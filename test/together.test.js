import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb, db } = await import('../src/db.js');
const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');
const { mountPlatformRoutes } = await import('../src/platform/routes.js');
const { createGroup, setMember } = await import('../src/platform/groups.js');
const { noticesFor } = await import('../src/platform/notices.js');
const { listAudit } = await import('../src/platform/platformDb.js');
const { erasePerson } = await import('../src/platform/personalData.js');
const { placeOf } = await import('../src/platform/restore.js');
const { createProject } = await import('../src/platform/projects.js');
const { accessOf, closeProject, createRole, grantRole } = await import('../src/platform/rbac.js');
const users = await import('../src/platform/users.js');
const { inboxOf } = await import('../src/platform/inboxCare.js');
const { changesBetween, historyOf } = await import('../src/platform/changeHistory.js');

/** More than one person at the same work: what they say, who takes what, what they share, and who asked to come in. */
const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
mountFeatureRoutes(app, {});
let server, base, shop;
before(async () => {
  shop = createProject({ name: 'Shop', codePath: tempDir('together') });
  setActiveProjectConfig(resolveProjectConfig(shop));
  fs.mkdirSync(path.dirname(placeOf(shop.id)), { recursive: true });
  openProjectDb(placeOf(shop.id)); // where ISL looks for it when somebody asks to be forgotten
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); closeProjectDb(); });

let n = 0;
function person(role = 'operator', more = {}) {
  const u = users.createUser({ email: `t${++n}@example.test`, name: `Person ${n}`, password: `${randomBytes(9).toString('hex')}Aa1`, role: 'viewer', ...more });
  if (role) grantRole(shop.id, u.id, role);
  return { ...u, cookie: `isl_session=${users.createSession(u.id)}` };
}
const call = async (as, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: as.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const yes = async (...args) => { const r = await call(...args); assert.ok(r.status < 300, `${args[1]} ${args[2]}: ${r.status} ${r.body.error}`); return r.body; };
const told = (who) => noticesFor(who).list.map((x) => [x.kind, x.title, x.link]);
const entry = (title) => Number(db.prepare("INSERT INTO features (title, created_at, updated_at) VALUES (?, 1, 1)").run(title).lastInsertRowid);

test('a comment stays with what it is about, and tells who is named and who had written before', async () => {
  const [ann, bob, cat] = [person(), person('viewer'), person('auditor')];
  const about = `backlog:${entry('Export')}`;
  const first = await yes(ann, 'POST', '/api/comments', { about, text: `Is this still wanted, @${bob.name}?`, named: [bob.id, cat.id] });
  assert.deepEqual([first.text, first.named, first.mine], [`Is this still wanted, @${bob.name}?`, [bob.name], true], 'only who is really written in it');
  assert.deepEqual(told(bob), [['comment', `${ann.name} named you in a comment`, about.replace('backlog:', 'backlog?entry=')]]);
  assert.deepEqual(told(cat), []);
  await yes(cat, 'POST', '/api/comments', { about, text: 'It is.' });
  assert.deepEqual(told(ann).map((x) => x[1]), [`${cat.name} answered where you wrote`]);
  assert.equal(told(bob).length, 1, 'he was named, and has not written');
  const { list, people } = await yes(bob, 'GET', `/api/comments?about=${about}`);
  assert.deepEqual(list.map((c) => [c.by.name, c.mine, c.mayRemove]), [[ann.name, false, false], [cat.name, false, false]]);
  assert.ok(people.some((p) => p.id === ann.id) && !people.some((p) => p.id === bob.id));
  assert.equal((await yes(bob, 'GET', '/api/comments/counts?kind=backlog')).counts[about.split(':')[1]], 2);
});

test('only who wrote a comment changes it, and one taken away leaves no words behind', async () => {
  const [ann, bob, chief] = [person(), person(), person('owner')];
  const about = `backlog:${entry('Import')}`;
  const c = await yes(ann, 'POST', '/api/comments', { about, text: 'A secret plan' });
  await yes(bob, 'POST', '/api/comments', { about, text: 'Which one?' });
  assert.equal((await call(bob, 'PUT', `/api/comments/${c.id}`, { text: 'Mine' })).status, 403);
  assert.equal((await call(bob, 'DELETE', `/api/comments/${c.id}`)).status, 403);
  const again = await yes(ann, 'PUT', `/api/comments/${c.id}`, { text: `A plan for @${bob.name}`, named: [bob.id] });
  assert.ok(again.changedAt);
  assert.equal(told(bob).filter((x) => /named you/.test(x[1])).length, 1);
  await yes(ann, 'PUT', `/api/comments/${c.id}`, { text: `The plan for @${bob.name}`, named: [bob.id] });
  assert.equal(told(bob).filter((x) => /named you/.test(x[1])).length, 1, 'told once');
  await yes(chief, 'DELETE', `/api/comments/${c.id}`); // who decides the rules of the project
  assert.ok(listAudit(20).some((e) => e.action === 'comment.removed'));
  assert.deepEqual((await yes(bob, 'GET', `/api/comments?about=${about}`)).list.map((x) => [x.removed, x.text]), [[true, null], [false, 'Which one?']]);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM comments').all()).includes('plan'));
  assert.equal((await call(ann, 'POST', '/api/comments', { about: 'backlog:9999', text: 'Hello' })).status, 404);
  assert.equal((await call(ann, 'POST', '/api/comments', { about, text: '  ' })).status, 400);
});

test('somebody who asks to be forgotten is not in what was said any more', async () => {
  const [ann, bob] = [person(), person()];
  const about = `backlog:${entry('Forget')}`;
  await yes(ann, 'POST', '/api/comments', { about, text: 'Hello' });
  await yes(bob, 'POST', '/api/comments', { about, text: 'Hello to you' });
  erasePerson(ann.id, { actor: 'admin@example.test' });
  const rows = JSON.stringify(db.prepare('SELECT * FROM comments').all());
  assert.ok(!rows.includes(ann.email), rows);
  assert.equal((await yes(bob, 'GET', `/api/comments?about=${about}`)).list.length, 2);
});

test('what waits can be given to somebody, or put off by one person only', async () => {
  const [ann, bob, reader] = [person(), person(), person('viewer')];
  db.prepare("INSERT INTO context_questions (question, updated_at) VALUES ('Which currency?', 1)").run();
  const item = async (as) => (await yes(as, 'GET', '/api/inbox')).items.find((i) => i.kind === 'question');
  const { id } = await item(ann);
  const before = (await yes(ann, 'GET', '/api/inbox')).counts.soon;
  const given = await yes(ann, 'POST', '/api/inbox/give', { id, to: bob.id, note: 'You know the shop' });
  assert.deepEqual([given.forUser, given.forName, given.givenBy, given.note], [bob.id, bob.name, ann.name, 'You know the shop']);
  assert.deepEqual(told(bob), [['inbox', `${ann.name} gave you something to look after`, 'inbox']]);
  assert.equal((await call(reader, 'POST', '/api/inbox/give', { id, to: reader.id })).status, 403);
  assert.ok((await yes(ann, 'GET', `/api/inbox/people?id=${id}`)).people.some((p) => p.id === bob.id));
  assert.equal((await call(reader, 'GET', `/api/inbox/people?id=${id}`)).status, 403);
  assert.equal((await item(reader)).mayGive, false);

  await yes(ann, 'POST', '/api/inbox/later', { id, until: Date.now() + 86_400_000 });
  assert.equal((await yes(ann, 'GET', '/api/inbox')).counts.soon, before - 1);
  assert.ok((await item(ann)).later && !(await item(bob)).later, 'nobody else is touched');
  assert.equal((await call(ann, 'POST', '/api/inbox/later', { id, until: 5 })).status, 400);
  assert.equal(inboxOf(ann, { now: Date.now() + 2 * 86_400_000 }).items.find((i) => i.id === id).later, null, 'it comes back by itself');
  await yes(ann, 'POST', '/api/inbox/later', { id, until: null });
  assert.equal((await item(ann)).later, null);
  assert.equal((await yes(ann, 'POST', '/api/inbox/give', { id, to: null })).forUser, null);
  assert.equal((await call(ann, 'POST', '/api/inbox/give', { id: 'question:777', to: bob.id })).status, 404);
});

test('a page with its filters is shared with a group, and is only an address of ISL', async () => {
  const [ann, bob, cat] = [person('operator', { role: 'admin' }), person(), person()];
  const team = createGroup(ann, { name: `Payments ${n}` });
  setMember(ann, team.id, bob.id, true);
  const v = await yes(ann, 'POST', '/api/team-views', { name: 'Reviews of payments', to: 'review?q=pay&risk=high', shared: { groups: [team.id] } });
  const seen = async (as) => (await yes(as, 'GET', '/api/team-views')).views.map((x) => [x.name, x.to, x.mayChange]);
  assert.deepEqual(await seen(bob), [['Reviews of payments', 'review?q=pay&risk=high', false]]);
  assert.deepEqual(await seen(cat), []);
  assert.equal((await call(bob, 'DELETE', `/api/team-views/${v.id}`)).status, 403);
  assert.equal((await call(cat, 'DELETE', `/api/team-views/${v.id}`)).status, 404);
  for (const to of ['https://example.test', '//example.test', 'review#x', 'javascript:alert(1)', '']) assert.equal((await call(ann, 'POST', '/api/team-views', { name: 'x', to, shared: { everyone: true } })).status, 400, to);
  assert.equal((await call(ann, 'POST', '/api/team-views', { name: 'Mine only', to: 'review', shared: {} })).status, 400);
  await yes(ann, 'POST', '/api/team-views', { name: 'reviews of payments', to: 'review?q=pay', shared: { everyone: true } });
  assert.deepEqual(await seen(cat), [['reviews of payments', 'review?q=pay', false]], 'the same name puts the same one right');
  await yes(ann, 'DELETE', `/api/team-views/${v.id}`);
  assert.deepEqual(await seen(cat), []);
});

test('who cannot open a page asks for it, and who may give that role answers', async () => {
  const [chief, asker, other] = [person('owner', { role: 'admin' }), person('viewer'), person('operator')];
  const small = createRole({ name: `Accounts ${n}`, capabilities: ['project.read', 'code.read', 'budget.write'] }, 'test');
  const ask = (more) => call(asker, 'POST', '/api/access-requests', { page: 'cost', need: 'budget.write', why: 'The visit of Monday', ...more });
  assert.equal((await ask({ need: 'project.read' })).status, 409, 'that one is open already');
  assert.equal((await ask({ need: 'everything' })).status, 400);
  const r = (await ask()).body;
  assert.equal((await ask()).body.id, r.id, 'asked twice, it is one request');
  assert.ok(told(chief).some(([kind, title]) => kind === 'access' && title === `${asker.name} asks to open a page`));
  assert.deepEqual(told(other).filter(([kind]) => kind === 'access'), [], 'who cannot say yes is not asked');

  const waiting = async (as) => (await yes(as, 'GET', '/api/inbox')).items.filter((i) => i.kind === 'access');
  const [i] = await waiting(chief);
  assert.deepEqual([i.request.page, i.detail, i.request.person.name, i.mayGive], ['cost', 'The visit of Monday', asker.name, false]);
  assert.deepEqual([i.request.roles[0].id, i.request.roles[0].loses > 0, i.request.roles.at(-1).id], [small.id, true, 'owner'], 'the one that allows least comes first, and says that it takes something away');
  assert.ok(i.request.roles.every((x) => x.id !== 'viewer'));
  assert.deepEqual([await waiting(other), await waiting(asker)], [[], []]);

  assert.equal((await call(asker, 'POST', `/api/access-requests/${r.id}/answer`, { role: small.id })).status, 404, 'nobody answers their own');
  assert.equal((await call(other, 'POST', `/api/access-requests/${r.id}/answer`, { role: small.id })).status, 404);
  assert.equal((await call(chief, 'POST', `/api/access-requests/${r.id}/answer`, { role: 'viewer' })).status, 400);
  await yes(chief, 'POST', `/api/access-requests/${r.id}/answer`, { role: small.id, answer: 'Until Friday' });
  assert.ok(accessOf(shop.id, asker).capabilities.includes('budget.write'));
  assert.deepEqual(told(asker), [['access', 'You can open the page you asked for', 'cost']]);
  assert.equal((await call(chief, 'POST', `/api/access-requests/${r.id}/answer`, {})).status, 409);
  assert.deepEqual((await yes(asker, 'GET', '/api/access-requests')).mine.map((x) => [x.need, x.status, x.answer]), [['budget.write', 'given', 'Until Friday']]);
  assert.ok(listAudit(50).some((e) => e.action === 'access.given'));
});

test('a request can be refused, and one that was met in another way ends by itself', async () => {
  const [chief, asker] = [person('owner', { role: 'admin' }), person('viewer')];
  const ask = async (need, page) => (await yes(asker, 'POST', '/api/access-requests', { page, need })).id;
  const no = await ask('roles.write', 'roles');
  await yes(chief, 'POST', `/api/access-requests/${no}/answer`, { role: null, answer: 'Ask me first' });
  assert.deepEqual(told(asker).map((x) => x[1]), ['Your request to open a page was refused']);
  await ask('admin', 'admin');
  const [admin] = (await yes(chief, 'GET', '/api/inbox')).items.filter((i) => i.kind === 'access');
  assert.deepEqual([admin.request.need, admin.request.roles], ['admin', []]);
  users.updateUser(asker.id, { role: 'admin' });
  assert.deepEqual((await yes(chief, 'GET', '/api/inbox')).items.filter((i) => i.kind === 'access'), []);
  assert.deepEqual((await yes(asker, 'GET', '/api/access-requests')).mine.map((x) => x.status), ['refused', 'given']);
});

test('before and after are compared by name, also in lists, and what is not there any more is said', () => {
  assert.deepEqual(changesBetween({ gates: { minScore: 70 }, on: true }, { gates: { minScore: 40 }, on: true }), [{ what: 'gates.minScore', from: '70', to: '40' }]);
  const rules = [{ id: 'money', approvals: 2 }, { id: 'docs', approvals: 1 }];
  assert.deepEqual(changesBetween({ rules }, { rules: [rules[1]] }), [{ what: 'rules.money', from: '{"id":"money","approvals":2}', to: null }]);
  assert.deepEqual(changesBetween({ rules }, { rules: [rules[1], { ...rules[0], approvals: 3 }] }), [{ what: 'rules.money.approvals', from: '2', to: '3' }]);
  assert.deepEqual(changesBetween({ rules: [] }, { rules: [rules[1]] }).map((c) => [c.what, c.from]), [['rules.docs', null]]);
  assert.deepEqual(changesBetween({ a: null }, { a: '' }), []);
  assert.deepEqual(changesBetween(null, ['src/**']), [{ what: '', from: null, to: '["src/**"]' }]);
  assert.throws(() => historyOf(person(), 'nothing'), /Say of what/);
  const secret = createProject({ name: 'Secret', codePath: tempDir('secret') });
  closeProject(secret.id, person('owner', { role: 'admin' }), true);
  assert.throws(() => historyOf(person(), `project:${secret.id}`), (e) => e.status === 404);
});
