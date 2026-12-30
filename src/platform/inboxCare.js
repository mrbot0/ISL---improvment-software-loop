import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { reviewById } from '../core/reviewQueue.js';
import { db, registerSchema } from '../db.js';
import { notify } from '../db_iteration.js';
import { called, peopleHere } from './comments.js';
import { collectInbox, sortInbox } from './inbox.js';
import { audit } from './platformDb.js';
import { can } from './rbac.js';
import { giveReview, whoCanDecide } from './reviewDuty.js';
import { getUser } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * WHO TAKES CARE OF WHAT WAITS, AND WHEN.
 *
 * The list of what needs a person (`inbox.js`) is read from the tables where each thing is, and has nothing of its own.
 * Here is what people add to it: "this one is Ann's", for everybody, and "not before Monday", for who said it only.
 * Putting something off does not settle it and hides it from nobody else.
 *
 * A change to approve is given with its own rules (`reviewDuty.js`): not everybody may decide on it.
 */
registerSchema(() => db.exec(`
CREATE TABLE IF NOT EXISTS inbox_given (
  item_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  by_id   TEXT NOT NULL,
  note    TEXT,
  ts      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS inbox_later (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  until   INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id)
);`));

const DAY = 86_400_000;
const FURTHEST = 90 * DAY;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const nameOf = (id) => { const u = getUser(id); return u ? called(u) : null; };

/** The list as this person sees it: whose each thing is, and until when they put it off. The counts are of what is left. */
export function inboxOf(user, { extra = [], now = Date.now() } = {}) {
  const inbox = collectInbox();
  const given = new Map(db.prepare('SELECT * FROM inbox_given').all().map((r) => [r.item_id, r]));
  const later = new Map(db.prepare('SELECT item_id, until FROM inbox_later WHERE user_id = ? AND until > ?').all(user.id, now).map((r) => [r.item_id, r.until]));
  const here = new Set(peopleHere().map((p) => p.id));
  const mayGive = can(ACTIVE_PROJECT_ID, user, 'backlog.write');
  const mayDecide = can(ACTIVE_PROJECT_ID, user, 'review.decide');
  const items = sortInbox([...extra, ...inbox.items]).map((i) => {
    const g = given.get(i.id);
    // Somebody who left, or cannot open the project any more, takes care of nothing.
    const theirs = g && here.has(g.user_id) ? { forUser: g.user_id, forName: nameOf(g.user_id), givenBy: g.by_id === g.user_id ? null : nameOf(g.by_id), note: g.note } : {};
    return { givenBy: null, note: null, ...i, ...theirs, later: later.get(i.id) ?? null, mayGive: i.kind === 'review' ? mayDecide : i.kind !== 'access' && mayGive };
  });
  const counts = { urgent: 0, soon: 0, whenever: 0 };
  for (const i of items) if (!i.later) counts[i.level]++;
  return { ...inbox, items, counts };
}

const known = (user, id, extra) => {
  const item = inboxOf(user, { extra }).items.find((i) => i.id === id);
  if (!item) throw fail('This is no longer waiting: somebody has settled it.', 404);
  return item;
};

/** @param {number|null} until  a moment to come, within three months; null brings it back now */
export function putOff(user, id, until, { extra = [] } = {}) {
  known(user, id, extra);
  if (until === null) db.prepare('DELETE FROM inbox_later WHERE user_id = ? AND item_id = ?').run(user.id, id);
  else {
    const at = Number(until);
    if (!Number.isFinite(at) || at <= Date.now() || at > Date.now() + FURTHEST) throw ofField('until', fail('Choose a day that is still to come, within three months.'));
    db.prepare('INSERT INTO inbox_later (user_id, item_id, until) VALUES (?, ?, ?) ON CONFLICT(user_id, item_id) DO UPDATE SET until = excluded.until').run(user.id, id, Math.round(at));
    db.prepare('DELETE FROM inbox_later WHERE until < ?').run(Date.now() - DAY);
  }
  return known(user, id, extra);
}

/** Who can be given one of them: for a change to approve, who can decide on it; for the rest, whoever can open the project. */
export function whoCanHave(user, id, { extra = [] } = {}) {
  if (!known(user, id, extra).mayGive) throw fail('Your role in this project cannot give this to somebody.', 403);
  const review = /^review:(\d+)$/.exec(id)?.[1];
  if (!review) return peopleHere();
  const item = reviewById(Number(review));
  return item ? whoCanDecide(item).map((u) => ({ id: u.id, name: called(u) })) : [];
}

/** @param {string|null} to  whose it is from now on; null: nobody's in particular */
export function giveItem(user, id, { to = null, note = '' } = {}, { extra = [] } = {}) {
  const item = known(user, id, extra);
  if (!item.mayGive) throw fail('Your role in this project cannot give this to somebody.', 403);
  const review = /^review:(\d+)$/.exec(id)?.[1];
  if (review) { giveReview(Number(review), { to }, user); return known(user, id, extra); }
  if (to === null) db.prepare('DELETE FROM inbox_given WHERE item_id = ?').run(id);
  else {
    const person = peopleHere().find((p) => p.id === to);
    if (!person) throw fail('This person cannot open this project.', 409);
    const said = String(note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
    db.prepare('INSERT INTO inbox_given (item_id, user_id, by_id, note, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET user_id = excluded.user_id, by_id = excluded.by_id, note = excluded.note, ts = excluded.ts').run(id, to, user.id, said, Date.now());
    // Put off by who has it now: it was before it was theirs.
    db.prepare('DELETE FROM inbox_later WHERE user_id = ? AND item_id = ?').run(to, id);
    if (to !== user.id) notify({ kind: 'inbox', severity: item.level === 'urgent' ? 'warn' : 'info', title: `${called(user)} gave you something to look after`, body: [item.title, said].filter(Boolean).join(' — '), link: 'inbox', forUser: to });
  }
  // What was settled long ago, and could come back under the same name.
  db.prepare('DELETE FROM inbox_given WHERE ts < ?').run(Date.now() - 180 * DAY);
  audit('inbox.given', { actor: user.email, target: id, detail: { to: to ? getUser(to)?.email ?? null : null } });
  emit('inbox.changed', {});
  return known(user, id, extra);
}
