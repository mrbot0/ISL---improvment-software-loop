import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb, db } = await import('../src/db.js');
const config = await import('../src/config.js');
const { resolveProjectConfig, setActiveProjectConfig } = config;
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, eventFor, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');
const { createProject } = await import('../src/platform/projects.js');
const { grantRole } = await import('../src/platform/rbac.js');
const { listAudit, pdb, setUserPrefs, getUserPrefs } = await import('../src/platform/platformDb.js');
const users = await import('../src/platform/users.js');
const { decideReview, listReviewQueue } = await import('../src/core/reviewQueue.js');
const duty = await import('../src/platform/reviewDuty.js');
const { noticesFor, readNotices } = await import('../src/platform/notices.js');
const { listNotifications } = await import('../src/db_iteration.js');
const { collectInbox } = await import('../src/platform/inbox.js');
const { devicesFor } = await import('../src/connect/push.js');
const { searchRecords } = await import('../src/platform/search.js');
const { bus } = await import('../src/bus.js');

/** A change is given to one person, with a day to decide by, and to the next one when that person is not there. */
const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountFeatureRoutes(app, {});
let server, base;
const HOUR = 3_600_000;
/** A Tuesday at ten: no weekend within the next three days. */
const TUESDAY = new Date(2026, 5, 9, 10).getTime();
before(async () => {
  setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Shop', codePath: tempDir('duty') })));
  openProjectDb(path.join(tempDir('duty-db'), 'project.db'));
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); closeProjectDb(); });
let n = 0;
function person(role = 'approver') {
  const u = users.createUser({ email: `d${++n}@example.test`, name: `Person ${n}`, password: `${randomBytes(9).toString('hex')}Aa1`, role: 'viewer' });
  grantRole(config.ACTIVE_PROJECT_ID, u.id, role);
  return { ...u, cookie: `isl_session=${users.createSession(u.id)}` };
}
beforeEach(() => {
  for (const u of users.listUsers()) users.updateUser(u.id, { status: 'disabled' });
  db.exec('DELETE FROM review_queue; DELETE FROM notifications;');
  duty.setReviewDuty({ automatic: false, hours: 48 });
});
const change = (title, more = {}) => Number(db.prepare(
  "INSERT INTO review_queue (iteration_id, title, risk, decision, status, created_at, authored_by, policy_json) VALUES (1, ?, 'medium', 'review', 'pending', ?, ?, ?)",
).run(title, Date.now(), more.author ?? null, more.policy ?? null).lastInsertRowid);
const item = (id) => listReviewQueue().find((r) => r.id === id);
const call = async (as, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: as.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const told = (p) => noticesFor(p).list.filter((x) => x.onlyYou).map((x) => x.title);

test('the time to decide leaves out Saturday and Sunday', () => {
  assert.equal(duty.dueAfter(48, TUESDAY), TUESDAY + 48 * HOUR);
  const friday = new Date(2026, 5, 12, 18).getTime();
  assert.equal(duty.dueAfter(24, friday), new Date(2026, 5, 15, 18).getTime());
  assert.equal(duty.dueAfter(2, new Date(2026, 5, 13, 9).getTime()), new Date(2026, 5, 15, 2).getTime());
});

test('somebody gives a change to a person who can decide, and only that person is told', async () => {
  const [a, b, reader] = [person(), person(), person('viewer')];
  const id = change('Faster search');
  const events = [];
  const listen = (e) => events.push(e);
  bus.on('event', listen);
  const r = await call(a, 'POST', `/api/review-queue/${id}/assign`, { to: b.id, hours: 24 });
  bus.off('event', listen);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.assignedTo, r.body.assignedBy], [b.id, a.id]);
  assert.deepEqual([told(b), told(a)], [['A review was given to you'], []]);
  assert.equal(noticesFor(b).unread, 1);
  assert.equal(noticesFor(a).unread, 0);
  assert.equal(listNotifications().length, 0, 'the list of everybody does not have it');
  assert.equal(searchRecords('review was given').some((x) => x.kind === 'notification'), false);
  readNotices(a);
  assert.equal(db.prepare('SELECT read FROM notifications').get().read, 0, 'not read because somebody else opened the page');
  const notice = events.find((e) => e.type === 'notice.added');
  assert.deepEqual([eventFor(a, notice), eventFor(b, notice)?.type, notice.title], [null, 'notice.added', undefined]);
  assert.deepEqual([listAudit(1)[0].action, listAudit(1)[0].actor], ['review.assigned', a.email]);

  const page = (await call(a, 'GET', '/api/review-queue')).body;
  assert.equal(page.items[0].assignedName, b.name);
  assert.deepEqual(page.duty.people.map((p) => p.id).sort(), [a.id, b.id].sort());
  const seen = (await call(reader, 'GET', '/api/review-queue')).body;
  assert.deepEqual([seen.duty.people, seen.items[0].couldDecide], [[], undefined], 'who cannot choose is not given the names');
  assert.equal((await call(reader, 'POST', `/api/review-queue/${id}/assign`, { to: b.id })).status, 403);
  assert.equal((await call(a, 'POST', `/api/review-queue/${id}/assign`, { to: reader.id })).status, 409);
  assert.equal((await call(a, 'POST', `/api/review-queue/${id}/assign`, { to: a.id, hours: 0 })).status, 400);
  assert.equal((await call(a, 'POST', '/api/review-queue/99999/assign', { to: a.id })).status, 404);
  assert.deepEqual([collectInbox().items.find((i) => i.id === `review:${id}`).forName], [b.name]);

  assert.equal((await call(a, 'POST', `/api/review-queue/${id}/assign`, { to: null })).body.assignedTo, null);
  assert.equal(decideReview(id, 'approve', a.email).status, 'approved', 'being given to somebody never kept the others out');
  assert.equal((await call(a, 'POST', `/api/review-queue/${id}/assign`, { to: b.id })).status, 404);
});

test('who wrote a change is never given it', () => {
  const [a, b] = [person(), person()];
  const id = change('Mine', { author: b.email });
  assert.throws(() => duty.giveReview(id, { to: b.id }, a), { status: 409 });
  duty.setReviewDuty({ automatic: true });
  duty.lookAfterReviews(TUESDAY);
  assert.equal(item(id).assignedTo, a.id);
});

test('by itself it goes to who has the fewest, and to nobody until a project asks for it', () => {
  const [a, b] = [person(), person()];
  const ids = ['one', 'two', 'three', 'four'].map((t) => change(t));
  assert.deepEqual(duty.lookAfterReviews(TUESDAY), { given: 0, handedOn: 0, reminded: 0 });
  duty.setReviewDuty({ automatic: true });
  assert.equal(duty.lookAfterReviews(TUESDAY).given, 4);
  const got = ids.map((id) => item(id).assignedTo);
  assert.deepEqual([got.filter((x) => x === a.id).length, got.filter((x) => x === b.id).length], [2, 2]);
  assert.equal(duty.lookAfterReviews(TUESDAY).given, 0, 'and only once');
  assert.equal(listAudit(1)[0].actor, 'isl');
});

test('a reminder comes once, then the change goes to who stands in, and never back', () => {
  const [a, b, c] = [person(), person(), person()];
  const id = change('Slow one');
  setUserPrefs(a.id, { away: { substitute: b.id } });
  duty.giveReview(id, { to: a.id, hours: 40 }, c);
  db.prepare('UPDATE review_queue SET assigned_at = ?, due_at = ? WHERE id = ?').run(TUESDAY, TUESDAY + 40 * HOUR, id);
  assert.equal(duty.lookAfterReviews(TUESDAY + 20 * HOUR).reminded, 0);
  assert.equal(duty.lookAfterReviews(TUESDAY + 31 * HOUR).reminded, 1);
  assert.equal(duty.lookAfterReviews(TUESDAY + 32 * HOUR).reminded, 0);
  assert.equal(item(id).assignedTo, a.id);
  assert.equal(duty.lookAfterReviews(TUESDAY + 41 * HOUR).handedOn, 1);
  assert.deepEqual([item(id).assignedTo, item(id).handedOn], [b.id, [a.id]]);
  assert.deepEqual(told(b), ['A review was handed to you']);
  assert.match(listAudit(1)[0].detail, /the time to decide is over/);
  setUserPrefs(b.id, { away: { substitute: a.id } });
  assert.equal(duty.lookAfterReviews(TUESDAY + 400 * HOUR).handedOn, 0, 'a had it already');
  assert.equal(item(id).assignedTo, b.id);
  assert.ok(told(b).some((t) => t.startsWith('The time to decide')));
});

test('who goes away, or is suspended, does not keep a change', () => {
  const [a, b, c] = [person(), person(), person()];
  const [first, second] = [change('First'), change('Second')];
  duty.giveReview(first, { to: a.id }, c);
  duty.giveReview(second, { to: a.id }, c);
  setUserPrefs(a.id, { away: { from: '2026-06-08', until: '2026-06-09', substitute: b.id } });
  assert.deepEqual([duty.isAway(a.id, TUESDAY), duty.isAway(a.id, TUESDAY + 24 * HOUR)], [true, false], 'the last day counts too');
  assert.equal(duty.lookAfterReviews(TUESDAY).handedOn, 2);
  assert.equal(item(first).assignedTo, b.id);
  users.updateUser(b.id, { status: 'disabled' });
  duty.lookAfterReviews(TUESDAY);
  assert.deepEqual([item(first).assignedTo, item(first).handedOn], [null, [a.id, b.id]], 'with nobody named, it is for everybody again');
  assert.ok(told(c).includes('A review has nobody again'), 'and who gave it knows');
  setUserPrefs(a.id, { away: { from: 'soon', until: 5, substitute: '<x>' } });
  assert.deepEqual(getUserPrefs(a.id).away, { from: null, until: null, substitute: null });
});

test('when two people have to approve, the second one is found after the first', () => {
  const [a, b] = [person(), person()];
  const id = change('Two', { policy: JSON.stringify({ version: 1, outcome: 'review', matched: ['x'], approvals: 2 }) });
  duty.setReviewDuty({ automatic: true });
  duty.lookAfterReviews(TUESDAY);
  const first = item(id).assignedTo === a.id ? a : b;
  assert.equal(decideReview(id, 'approve', first.email).status, 'pending');
  duty.lookAfterReviews(TUESDAY);
  assert.equal(item(id).assignedTo, first === a ? b.id : a.id);
});

test('a notice for one person goes to the devices of that person only', () => {
  const [a, b] = [person(), person()];
  const add = pdb.prepare("INSERT INTO push_devices (mark, user_id, address, name, everything, created_at) VALUES (?, ?, 'x', 'Browser', 0, 0)");
  add.run('a1', a.id); add.run('b1', b.id);
  const on = (n) => devicesFor({ kind: 'review', severity: 'info', ...n }, { projectId: config.ACTIVE_PROJECT_ID }).map((d) => d.user_id);
  assert.deepEqual(on({ forUser: a.id }), [a.id]);
  assert.deepEqual(on({ severity: 'warn' }).sort(), [a.id, b.id].sort());
});
