import { tempDir } from './tempDir.js';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { notify } from '../src/db_iteration.js';
import { db, openProjectDb } from '../src/db.js';
import { createUser } from '../src/platform/users.js';
import { getUserPrefs, setUserPrefs } from '../src/platform/platformDb.js';
import { isSilent, markNotices, noticesFor, readNotices } from '../src/platform/notices.js';
import { boot, keepEvent, lastSeq, missedSince } from '../src/platform/recentEvents.js';
import { searchRecords } from '../src/platform/search.js';
import { insideARun, log, thisRunIs } from '../src/logger.js';
import { listLogs } from '../src/db.js';
import { buildDigest } from '../src/iteration/digest.js';
import { healthReport } from '../src/iteration/healthIndex.js';

openProjectDb(path.join(tempDir('notices'), 'p.db'));
const ada = createUser({ email: 'ada@test.local' });
const bob = createUser({ email: 'bob@test.local' });

test('reading a notification marks it for who read it, not for the others', () => {
  notify({ kind: 'system', title: 'One' });
  notify({ kind: 'security', severity: 'warn', title: 'Two' });
  assert.equal(noticesFor(ada).unread, 2);
  assert.equal(readNotices(ada), 2);
  assert.equal(noticesFor(ada).unread, 0);
  assert.ok(noticesFor(ada).list.every((n) => n.read));
  // Bob has never opened the page: he starts from what somebody had read when he first looked, and keeps his own mark after it.
  readNotices(bob);
  notify({ kind: 'security', title: 'Three' });
  assert.equal(readNotices(ada), 1);
  assert.equal(noticesFor(bob).unread, 1);
  assert.deepEqual(noticesFor(bob).list.filter((n) => !n.read).map((n) => n.title), ['Three']);
});

test('a kind that is muted is in the list and not in the count', () => {
  setUserPrefs(bob.id, { quiet: { kinds: ['security'], from: null, to: null } });
  assert.equal(noticesFor(bob).unread, 0);
  assert.equal(noticesFor(bob).list[0].title, 'Three');
});

test('one person puts some aside or keeps them as unread, and the others see no difference', () => {
  const eva = createUser({ email: 'eva@test.local' });
  readNotices(eva);
  const [three, two, first] = noticesFor(eva).list;
  assert.equal(markNotices(eva, [two.id, two.id], 'away'), 1);
  assert.equal(markNotices(eva, [first.id], 'unread'), 1);
  assert.deepEqual(noticesFor(eva).list.map((n) => [n.title, n.read]), [['Three', true], ['One', false]]);
  assert.equal(noticesFor(eva).unread, 1);
  readNotices(eva); // opening the page does not make it read: it was kept to come back to
  assert.equal(noticesFor(eva).unread, 1);
  assert.equal(noticesFor(ada).list.length, 3);
  assert.equal(noticesFor(ada).unread, 0);
  markNotices(eva, [first.id, two.id], null);
  assert.deepEqual([noticesFor(eva).list.length, noticesFor(eva).unread], [3, 0]);
  // One that is for somebody else cannot even be marked, and what makes no sense is refused.
  notify({ kind: 'system', title: 'For Ada', forUser: ada.id });
  const hers = noticesFor(ada).list[0];
  assert.equal(markNotices(eva, [hers.id], 'away'), 0);
  assert.equal(noticesFor(ada).list[0].title, 'For Ada');
  for (const [ids, mark] of [[[three.id], 'gone'], [[], 'away'], ['1', 'away'], [[1.5], null]]) assert.throws(() => markNotices(eva, ids, mark), { status: 400 });
});

test('the groups of the menu that are closed are kept, and the letters that act by themselves can be turned off', () => {
  setUserPrefs(ada.id, { menu: { closed: ['fleet', '<b>', 7], other: 1 }, keys: false });
  assert.deepEqual(getUserPrefs(ada.id).menu, { closed: ['fleet'] });
  assert.equal(getUserPrefs(ada.id).keys, false);
  setUserPrefs(ada.id, { menu: 'all', keys: 'yes' });
  setUserPrefs(ada.id, { news: '2026-12-30', toured: ['summary', '<b>'] });
  assert.deepEqual([getUserPrefs(ada.id).news, getUserPrefs(ada.id).toured], ['2026-12-30', ['summary']], 'what one was told of, and what one has had a look at');
  setUserPrefs(ada.id, { news: 'yesterday' });
  assert.equal(getUserPrefs(ada.id).news, '2026-12-30', 'what is not a day is not kept');
  assert.equal(getUserPrefs(ada.id).keys, false);
});

test('how a table is arranged is kept, and what has the wrong shape is left out', () => {
  setUserPrefs(ada.id, { tables: {
    people: { sort: { key: 'name', dir: 'asc' }, order: ['name', 'role', 'name'], hidden: ['last'], pinned: ['<b>'], widths: { name: 200, role: 9e9, last: 'wide' }, group: 'role', extra: 1 },
    odd: { sort: { key: 'name', dir: 'sideways' }, widths: null },
    '<script>': { hidden: ['a'] },
  } });
  assert.deepEqual(getUserPrefs(ada.id).tables, {
    people: { sort: { key: 'name', dir: 'asc' }, group: 'role', order: ['name', 'role'], hidden: ['last'], pinned: [], widths: { name: 200 } },
    odd: {},
  });
});

test('the silent hours can go past midnight', () => {
  const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
  const night = { from: '22:00', to: '07:30' };
  assert.deepEqual([at(23), at(3), at(7, 29), at(7, 30), at(12), at(21, 59)].map((d) => isSilent(night, d)), [true, true, true, false, false, false]);
  assert.equal(isSilent({ from: '09:00', to: '12:00' }, at(10)), true);
  assert.equal(isSilent({ from: null, to: '12:00' }, at(10)), false);
  assert.equal(isSilent(undefined), false);
});

test('a page that comes back gets what it missed, or is told that it must start again', () => {
  const from = lastSeq();
  const first = keepEvent({ type: 'iteration.phase', phase: 'plan' });
  assert.equal(keepEvent({ type: 'impl.token', text: 'x' }).seq, undefined);
  keepEvent({ type: 'iteration.phase', phase: 'review' });
  assert.deepEqual(missedSince(boot, first.seq).map((e) => e.phase), ['review']);
  assert.equal(missedSince(boot, from).length, 2);
  assert.deepEqual(missedSince(boot, lastSeq()), []);
  for (const [life, seq] of [['another life', from], [boot, lastSeq() + 1], [boot, 'x'], [boot, -1]]) assert.equal(missedSince(life, seq), null);
  // Another project may have other people: nothing of the one before is told again.
  const before = lastSeq();
  keepEvent({ type: 'project.activated', projectId: 'other' });
  assert.equal(missedSince(boot, first.seq), null);
  assert.deepEqual(missedSince(boot, before).map((e) => e.type), ['project.activated']);
  for (let i = 0; i < 2100; i++) keepEvent({ type: 'log', message: 'm' });
  assert.equal(missedSince(boot, from), null);
});

test('a line written during a run says which run, and the log can be asked for that run alone', async () => {
  await insideARun(async () => {
    thisRunIs(77);
    await new Promise((r) => { setTimeout(r, 1); });
    log.info('verifier', 'the tests passed');
    log.info('security', 'a line of an agent', { agentId: 'security' });
  });
  log.info('verifier', 'outside');
  assert.deepEqual(listLogs({ run: 77 }).map((l) => l.message), ['the tests passed']);
});

test('the search finds the words wherever they were written, and the log only for who may read the code', () => {
  db.prepare("INSERT INTO iterations (id, trigger, status, plan_title, started_at) VALUES (412, 'test', 'committed', 'Retry the zebra upload', 1)").run();
  log.warn('verifier', 'zebra upload timed out');
  notify({ kind: 'system', title: 'The zebra is back' });
  const kinds = (o) => searchRecords('ZEBRA', o).map((r) => r.kind).sort();
  assert.deepEqual(kinds({ log: true }), ['log', 'notification', 'run']);
  assert.deepEqual(kinds({}), ['notification', 'run']);
  assert.equal(searchRecords('#412')[0].title, 'Retry the zebra upload');
  assert.deepEqual(searchRecords('z'), []);
});

test('the digest and the health look only at the period they are asked for', () => {
  db.prepare('DELETE FROM health_snapshots').run();
  const day = 86_400_000;
  const add = db.prepare("INSERT INTO health_snapshots (ts, score, components) VALUES (?, ?, '{}')");
  add.run(Date.now() - 60 * day, 40);
  add.run(Date.now() - 3 * day, 55);
  assert.deepEqual(healthReport({ since: Date.now() - 7 * day }).trend.map((t) => t.score), [55]);
  assert.equal(healthReport().trend.length, 2);
  const since = Date.now() - 60_000;
  const d = buildDigest({ since });
  assert.equal(d.window.since, since);
  assert.equal(d.counts.total, 0);
  assert.equal(d.arrived.warnings, 1); // "Two"; the others are information
});

test('the period of the charts is one of the usual ones or two real dates, and nothing else', () => {
  const kept = (period) => { setUserPrefs(ada.id, { period }); return getUserPrefs(ada.id).period; };
  assert.deepEqual(kept({ from: '2026-11-01', to: '2026-11-30', more: 'x' }), { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(kept(90), 90);
  for (const no of [12, 'x', { from: '2026-11-30', to: '2026-11-01' }, { from: '2026-13-01', to: '2026-14-01' }, { from: '1' }]) assert.equal(kept(no), 90, JSON.stringify(no));
});
