import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import express from 'express';
import { outside, TOKEN } from './outsideServer.js';
import { db, initCoreSchema, openProjectDb } from '../src/db.js';
import { addFeature } from '../src/db_iteration.js';
import { addTracker, changeTracker, lookAt } from '../src/connect/trackers.js';
import { plan } from '../src/deploy/autoPromote.js';
import { askBeforeRelease, askForChange, heldByRequest, requestState } from '../src/deploy/changeRequests.js';
import { resolveBreach } from '../src/deploy/dora.js';
import { applyPlan } from '../src/iteration/promoteAgent.js';
import { deployStatus, promoteToMain } from '../src/iteration/promote.js';
import { mountTrackerRoutes } from '../src/platform/routes/trackerRoutes.js';

/** Every release in the register of the company: opened, waited for, and closed with how it went. */
const w = outside('change-requests');
const { git, answers, sent, doneOnBranch } = w;
const TABLE = '/api/now/table/change_request';
const WORK = 'agents/auto-improve';
const BY = { by: 'ann@example.test' };
const tip = (b) => git(['rev-parse', b]);
/** A register that keeps what it is told, and lets a request go only where its rules say. */
let there;
let refuses;
function register() {
  w.fresh();
  db.exec('DELETE FROM change_requests; DELETE FROM deployments; DELETE FROM deployment_commits;');
  git(['branch', '-f', WORK, 'main']);
  there = [];
  refuses = () => null;
  const say = (r) => ({ result: { start_date: '', end_date: '', ...r } });
  answers[`GET ${TABLE}`] = { result: [] };
  answers['GET /api/now/table/sys_user_group'] = (_, q) => ({ result: q.get('sysparm_query') === 'name=Web changes' ? [{ sys_id: 'g1' }] : [] });
  answers[`POST ${TABLE}`] = (b) => {
    const r = { sys_id: `id${there.length + 1}`, number: `CHG000${there.length + 1}`, state: '-5', asked: b };
    there.push(r);
    answers[`GET ${TABLE}/${r.sys_id}`] = () => say(r);
    answers[`PATCH ${TABLE}/${r.sys_id}`] = (p) => { const no = refuses(r, p); if (no) return no; Object.assign(r, p); return say(r); };
    return say(r);
  };
}
const connect = (more = {}) => addTracker({ kind: 'serviceNow', site: `http://${w.host}`, place: 'Web changes', user: 'isl', token: TOKEN, ...more });
const change = (title, file) => doneOnBranch(addFeature({ title }), file ?? `${title}.js`);
const state = () => requestState(git(['log', '--format=%H', `main..${WORK}`]).split('\n').filter(Boolean));
const watched = (status) => db.prepare('UPDATE deployments SET bake_status = ?, breach_reason = ?').run(status, status === 'breached' ? '9 errors an hour' : null);

test('nothing is held where nobody connected a register, and the group has to exist', async () => {
  register();
  change('one');
  assert.deepEqual([heldByRequest(WORK), state()], [null, null]);
  await assert.rejects(connect({ place: 'Nobody' }), /there is no group with this name/);
  await assert.rejects(connect({ place: 'a^ORname=b' }), /Write the name of the group/);
  await assert.rejects(askForChange(BY), /No register of the changes is connected/);
});

test('a release waits for the approval, for what was asked and in its hours, and is closed with how it went', async () => {
  register();
  const t = await connect({ label: 'normal' });
  assert.deepEqual([t.ask, t.label], [true, 'normal'], 'it waits unless told otherwise');
  assert.equal(w.seen[0].headers.authorization, `Basic ${Buffer.from(`isl:${TOKEN}`).toString('base64')}`);
  const first = change('two');
  assert.match(heldByRequest(WORK), /nobody has asked for one/);
  assert.throws(() => promoteToMain(), /nobody has asked for one/);

  await askForChange(BY);
  const [r] = there;
  assert.deepEqual([r.asked.assignment_group, r.asked.type, r.state], ['g1', 'normal', '-4'], 'sent to who approves');
  assert.match(r.asked.short_description, /two\.js/);
  assert.match(r.asked.description, /1 commit\(s\) go to main, up to [\s\S]*by the agents/);
  assert.match(heldByRequest(WORK), /CHG0001 is not approved yet/);
  await assert.rejects(askForChange(BY), /already covers this/);

  r.state = '-2';
  r.start_date = new Date(Date.now() + 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  await lookAt(t.id);
  assert.match(heldByRequest(WORK), /CHG0001 is approved from .* UTC/);
  Object.assign(r, { start_date: '2020-01-01 08:00:00', end_date: '2020-01-01 10:00:00' });
  await lookAt(t.id);
  assert.match(heldByRequest(WORK), /was approved until 2020-01-01 10:00 UTC/);
  r.end_date = '';
  await lookAt(t.id);
  assert.equal(heldByRequest(WORK), null);

  const late = change('three');
  assert.match(heldByRequest(WORK), /was asked up to .*: release up to there, or ask for a new one/);
  assert.match(plan().blockedBy.reason, /nobody has judged/);
  assert.deepEqual([state().hold, state().covered], [null, first]);
  assert.ok(first.startsWith(deployStatus().changeRequest.covered), 'by the name the page knows');
  promoteToMain(first);
  assert.equal(tip('main'), first);
  await lookAt(t.id);
  assert.deepEqual([r.state, state().request.state], ['-1', 'out'], 'at work, and nobody knows yet how it goes');
  assert.match(heldByRequest(late), /nobody has asked for one/, 'one approval, one release');

  watched('clean');
  await lookAt(t.id);
  assert.deepEqual([r.state, r.close_code, state().request.state], ['3', 'successful', 'closed']);
  assert.match(r.close_notes, /nothing got worse/);
});

test('an approval covers the same change under another name, and not another change', async () => {
  register();
  const t = await connect();
  change('four');
  await askForChange(BY);
  there[0].state = '-2';
  await lookAt(t.id);
  const [sha] = git(['log', '--format=%H', `main..${WORK}`]).split('\n');
  w.commit('by-hand.js', 'export const other = 1;\n');
  const built = await applyPlan([sha]);
  assert.equal(built.ok, true, built.error);
  assert.notEqual(built.tip, sha);
  assert.equal(heldByRequest(built.tip), null, 'carried to another branch it says the same');
  git(['checkout', '-q', built.branch]);
  const more = w.commit('more.js', 'export const more = 1;\n', git(['log', '-1', '--format=%s', sha]));
  git(['checkout', '-q', 'main']);
  assert.match(heldByRequest(more), /was asked up to/, 'the name of a commit proves nothing');
});

test('released against the rules it is an emergency, and an undone release did not succeed', async () => {
  register();
  const t = await connect();
  change('five');
  await askForChange(BY);
  const late = change('six');
  promoteToMain(null, { override: true, by: 'ann@example.test' });
  await lookAt(t.id);
  assert.equal(tip('main'), late);
  assert.deepEqual(there.map((r) => [r.asked.type, r.state]), [['normal', '4'], ['emergency', '-3']], 'the one it goes past is cancelled');
  assert.match(state().request.note, /nobody has approved it there yet/);

  db.prepare("UPDATE deployments SET reverted_sha = 'abcdef1234', bake_status = 'breached', breach_reason = '180 errors an hour'").run();
  await lookAt(t.id);
  assert.equal(there[1].state, '-3', 'nothing is closed before it is approved');
  there[1].state = '-2';
  await lookAt(t.id);
  assert.deepEqual([there[1].state, there[1].close_code], ['3', 'unsuccessful']);
  assert.match(there[1].close_notes, /undone in abcdef12: 180 errors an hour/);
  assert.equal(there.length, 2);
});

test('without waiting, each release opens its own, and what the register does not accept is left to a person', async () => {
  register();
  const t = await connect({ ask: false, label: 'standard', close: true });
  change('seven');
  assert.deepEqual([heldByRequest(WORK), state().waits, state().hold], [null, false, null]);
  promoteToMain();
  refuses = (r, p) => (p.state === '3' ? 403 : null);
  await lookAt(t.id);
  assert.deepEqual([there[0].asked.type, there[0].state], ['standard', '-1']);
  watched('breached');
  await lookAt(t.id);
  assert.equal(there[0].state, '-1', 'something is wrong, and nobody said how it ended');
  resolveBreach(db.prepare('SELECT id FROM deployments').get().id);
  await lookAt(t.id);
  assert.match(state().request.note, /^ServiceNow did not accept it: the token may not do this/);
  refuses = () => null;
  await lookAt(t.id);
  assert.deepEqual([there[0].state, there[0].close_code, state().request.state], ['3', 'successful_issues', 'closed']);
  await lookAt(t.id);
  assert.equal(there.length, 1, 'only once');

  await changeTracker(t.id, { close: false, place: 'Web changes', site: `http://${w.host}`, token: TOKEN });
  change('eight');
  promoteToMain();
  watched('unobserved');
  await lookAt(t.id);
  assert.match(there[1].work_notes, /nobody checked/);
  assert.deepEqual([there[1].state, state().request.state], ['-1', 'closed'], 'a person closes it there');
});

test('a change of a kind that is always approved goes out at once', async () => {
  register();
  await connect({ label: 'standard' });
  change('ten');
  await askForChange(BY);
  assert.deepEqual([there[0].state, state().request.state, heldByRequest(WORK)], ['-2', 'approved', null]);
});

test('one that was sent back holds, and one that could not be sent is not a refusal', async () => {
  register();
  const t = await connect();
  change('nine');
  refuses = (_, p) => (p.state === '-4' ? 403 : null);
  await askForChange(BY);
  await lookAt(t.id);
  assert.equal(state().request.state, 'asked');
  assert.match(state().request.note, /it was opened, but not sent to who approves/);
  there[0].state = '-3';
  await lookAt(t.id);
  assert.deepEqual([state().request.state, state().request.note], ['asked', null], 'a person sent it');
  there[0].state = '-5';
  await lookAt(t.id);
  assert.match(heldByRequest(WORK), /CHG0001 was sent back or cancelled/);
  await askForChange(BY);
  assert.deepEqual([there.length, state().request.number], [2, 'CHG0002']);
  assert.equal(sent(`PATCH ${TABLE}/id1`).at(-1).body.state, '-4', 'what is over is left as it is');
});

test('a change that differs only in its spaces is another change', async () => {
  register();
  const t = await connect();
  const file = (inside) => `def close(ok):\n    if ok:\n        ready()\n${inside}remove_all()\n`;
  w.commit('close.py', 'def close(ok):\n    if ok:\n        ready()\n');
  git(['branch', '-f', WORK, 'main']);
  git(['checkout', '-q', WORK]);
  const asked = w.commit('close.py', file('        '));
  git(['checkout', '-q', 'main']);
  await askForChange(BY);
  there[0].state = '-2';
  await lookAt(t.id);
  assert.equal(heldByRequest(asked), null);
  git(['checkout', '-q', '-b', 'looks-alike', 'main']);
  const other = w.commit('close.py', file('    '));
  git(['checkout', '-q', 'main']);
  assert.match(heldByRequest(other), /was asked up to/, 'now it always removes everything');
});

test('an approval that was taken back there lets nothing out here', async () => {
  register();
  const t = await connect();
  change('eleven');
  await askForChange(BY);
  there[0].state = '-2';
  await lookAt(t.id);
  assert.equal(heldByRequest(WORK), null);
  there[0].state = '4';
  await askBeforeRelease();
  assert.match(heldByRequest(WORK), /CHG0001 was sent back or cancelled/);

  db.prepare("UPDATE change_requests SET state = 'approved', read_at = ?").run(Date.now() - 3_600_000);
  answers[`GET ${TABLE}/id1`] = () => { openProjectDb(path.join(w.root, 'other.db')); initCoreSchema(); return { result: { sys_id: 'id1', number: 'CHG0001', state: '-2' } }; };
  await assert.rejects(askBeforeRelease(), /Another project was opened meanwhile/, 'who asked may not release that one');
  openProjectDb(path.join(w.root, 'p.db'));
  answers[`GET ${TABLE}/id1`] = 503;
  await askBeforeRelease();
  assert.match(heldByRequest(WORK), /has not said lately whether CHG0001 is still approved/, 'nobody knows, so it waits');

  db.prepare("UPDATE change_requests SET state = 'approved', read_at = ?").run(Date.now());
  assert.equal(heldByRequest(WORK), null);
  answers['GET /api/now/table/sys_user_group'] = { result: [{ sys_id: 'g2' }] };
  await changeTracker(t.id, { place: 'Another group', site: `http://${w.host}`, label: 'normal', token: TOKEN });
  db.prepare("UPDATE change_requests SET state = 'approved', read_at = ?").run(Date.now()); // an answer of the one before, that arrives late
  assert.match(heldByRequest(WORK), /nobody has asked for one/, 'what another register approved says nothing');
});

test('what waits its turn is asked for in the project it was meant for, or not at all', async () => {
  register();
  const t = await connect();
  change('waits');
  const elsewhere = () => { openProjectDb(path.join(w.root, 'other.db')); initCoreSchema(); };
  const asked = answers[`POST ${TABLE}`];
  answers[`POST ${TABLE}`] = (b) => { const said = asked(b); elsewhere(); return said; };
  const [first, second, looked] = await Promise.allSettled([askForChange(BY), askForChange(BY), lookAt(t.id)]);
  assert.deepEqual([first, second].map((r) => r.reason?.message), Array(2).fill('Another project was opened meanwhile. Nothing was changed.'));
  assert.equal(looked.status === 'fulfilled' && looked.value.answered > 0, false);
  assert.equal(sent(`POST ${TABLE}`).length, 1, 'nothing was asked for the other project');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM change_requests').get().n, 0);

  // Those it takes the place of are closed here, whatever is opened while the register cancels them.
  openProjectDb(path.join(w.root, 'p.db'));
  answers[`POST ${TABLE}`] = asked;
  const row = db.prepare("INSERT INTO change_requests (tracker_id, register, key, number, type, up_to, state, asked_by, asked_at) VALUES (?, 'before', ?, ?, 'normal', ?, 'asked', 'x', 1)");
  for (const id of ['old1', 'old2']) { row.run(t.id, id, id, tip('main')); answers[`PATCH ${TABLE}/${id}`] = () => { elsewhere(); return { result: { state: '4' } }; }; }
  await askForChange(BY).catch(() => {});
  openProjectDb(path.join(w.root, 'p.db'));
  assert.deepEqual(db.prepare("SELECT state FROM change_requests WHERE key LIKE 'old%'").all().map((r) => r.state), ['closed', 'closed']);
});

test('who may only connect tools cannot switch off the register that holds the releases', async () => {
  register();
  const t = await connect();
  const app = express();
  let user = { id: 1, role: 'viewer', email: 'bo@example.test' };
  app.use(express.json(), (req, _, next) => { req.user = user; next(); });
  mountTrackerRoutes(app, { wrap: (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((err) => res.status(err.status ?? 400).json({ error: err.message })) });
  const server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  const call = async (method, id = '', body = {}) => (await fetch(`http://127.0.0.1:${server.address().port}/api/governance/trackers${id}`, { method, headers: { 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) })).status;
  try {
    assert.deepEqual([await call('PUT', `/${t.id}`, { enabled: false }), await call('DELETE', `/${t.id}`), await call('POST', '', { kind: 'serviceNow' })], [403, 403, 403]);
    change('twelve');
    assert.match(heldByRequest(WORK), /nobody has asked for one/);
    user = { ...user, role: 'admin' };
    assert.equal(await call('DELETE', `/${t.id}`), 200);
  } finally { server.close(); }
});
