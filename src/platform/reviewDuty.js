import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { assignTo, decidesAlone, listReviewQueue, noteReminder } from '../core/reviewQueue.js';
import { getSetting, setSetting } from '../db.js';
import { notify, notifyOnce } from '../db_iteration.js';
import { audit, getUserPrefs } from './platformDb.js';
import { can, sodCheck } from './rbac.js';
import { listUsers } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * WHO IS EXPECTED TO DECIDE ON A CHANGE, AND BY WHEN.
 *
 * A change that waits for "somebody" waits for nobody. Here it is given to one person, who is told, with a day to decide
 * by. Whoever goes away says until when and who stands in for them. When the day has passed, or the person cannot decide
 * any more, the change goes to the next one, and never back to somebody who already had it.
 *
 * Being given a change is not a permission: everybody who could decide on it still can.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LATE = 'the time to decide is over';
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** `automatic` gives every new change to somebody. Off until a project asks for it: with one person there is nothing to share. */
export const reviewDuty = () => ({ automatic: false, hours: 48, ...(getSetting('reviewDuty', null) || {}) });

const hoursFrom = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 720) throw ofField('hours', bad('Write how many hours there are to decide, from 1 to 720.'));
  return n;
};
export function setReviewDuty(patch = {}, actor = 'system') {
  const now = reviewDuty();
  const next = { automatic: patch.automatic === undefined ? now.automatic : !!patch.automatic, hours: patch.hours === undefined ? now.hours : hoursFrom(patch.hours) };
  setSetting('reviewDuty', next);
  audit('review.duty_changed', { actor, detail: next });
  return next;
}

/** Saturday and Sunday do not count: a change given on Friday evening would be late on Monday morning. */
export function dueAfter(hours, from = Date.now()) {
  let at = from;
  let left = hours * HOUR;
  for (;;) {
    const day = new Date(at);
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    if ([0, 6].includes(day.getDay())) { at = midnight; continue; }
    if (at + left <= midnight) return at + left;
    left -= midnight - at;
    at = midnight;
  }
}

/** Away on both the first and the last day, by the calendar of this machine. */
export function isAway(userId, now = Date.now()) {
  const { from, until } = getUserPrefs(userId).away || {};
  if (!from || !until) return false;
  const d = new Date(now);
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return from <= today && today <= until;
}

/** Everybody who has the right to decide on changes here. Asked once for a whole list of them. */
export const peopleWhoDecide = (users = listUsers()) => users.filter((u) => u.status === 'active' && can(ACTIVE_PROJECT_ID, u, 'review.decide'));
/** Who may decide on a change: the right to, not being its author, and not having said yes already. */
export function whoCanDecide(item, people = peopleWhoDecide()) {
  const said = new Set((item.approvals?.given || []).map((g) => String(g.by).trim().toLowerCase()));
  return people.filter((u) => sodCheck({ authoredBy: item.authoredBy, decidedBy: u.email }).allowed && !said.has(u.email.toLowerCase()));
}
export const called = (u) => u.name?.trim() || u.email.split('@')[0];

const titleOf = (item) => (item.title || `#${item.iterationId ?? item.id}`).slice(0, 90);
const tell = (person, title, item, hours) => notify({
  kind: 'review', severity: 'warn', title, body: `“${titleOf(item)}”. There are ${hours} hour(s) to decide.`, link: '#review', forUser: person.id,
});

function give(item, person, { by = null, hours = reviewDuty().hours, why = null, now = Date.now() } = {}) {
  const dueAt = dueAfter(hours, now);
  // Decided, or given to somebody else, while this was being worked out: that stands.
  if (!assignTo(item.id, { from: item.assignedTo, to: person.id, by: by?.id ?? item.assignedBy, at: now, dueAt, handed: [...new Set([...item.handedOn, ...(item.assignedTo ? [item.assignedTo] : [])])] })) return false;
  audit(item.assignedTo ? 'review.handed_over' : 'review.assigned', { actor: by?.email ?? 'isl', target: String(item.id), detail: { to: person.email, hours, ...(why ? { why } : {}) } });
  if (person.id !== by?.id) tell(person, item.assignedTo ? 'A review was handed to you' : 'A review was given to you', item, hours);
  emit('review.assigned', { reviewId: item.id });
  return true;
}

const pending = (id) => listReviewQueue({ status: 'pending', limit: 1000 }).find((r) => r.id === id);

/** Somebody gives a change to a person, or takes it back with `to: null`. */
export function giveReview(id, { to = null, hours } = {}, by) {
  const item = pending(id);
  if (!item) throw bad('not found or already decided', 404);
  if (to === null) {
    if (!item.assignedTo || !assignTo(id, { from: item.assignedTo, to: null, by: null, at: null, dueAt: null, handed: item.handedOn })) return pending(id) ?? item;
    audit('review.unassigned', { actor: by.email, target: String(id) });
    emit('review.assigned', { reviewId: id });
    return pending(id);
  }
  const person = whoCanDecide(item).find((u) => u.id === to);
  if (!person) throw bad('This person cannot decide on this change: they have no right to, they wrote it, or they already approved it.', 409);
  if (!give(item, person, { by, hours: hours === undefined ? undefined : hoursFrom(hours) })) throw bad('Somebody else changed this meanwhile. Look at it again.', 409);
  return pending(id);
}

/** Who has the fewest changes to look at, among the ones who are here and have not had this one. */
function nextFor(item, able, load, now) {
  const free = able.filter((u) => u.id !== item.assignedTo && !item.handedOn.includes(u.id) && !isAway(u.id, now));
  const standIn = item.assignedTo && getUserPrefs(item.assignedTo).away?.substitute;
  return free.find((u) => u.id === standIn)
    ?? (reviewDuty().automatic ? free.sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || a.id.localeCompare(b.id))[0] : null)
    ?? null;
}

/**
 * Go through what waits: give what nobody has, hand on what its person cannot decide or did not decide in time, remind
 * who has little time left. Asked for by the manager of the reviews, every half hour and when something changes.
 * @returns {{given:number, handedOn:number, reminded:number}}
 */
export function lookAfterReviews(now = Date.now()) {
  const done = { given: 0, handedOn: 0, reminded: 0 };
  const waiting = listReviewQueue({ status: 'pending', limit: 200 }).reverse();
  const { automatic } = reviewDuty();
  if (!waiting.length || (!automatic && !waiting.some((r) => r.assignedTo))) return done;
  const people = peopleWhoDecide();
  const load = new Map();
  for (const r of waiting) if (r.assignedTo) load.set(r.assignedTo, (load.get(r.assignedTo) ?? 0) + 1);

  for (const item of waiting) {
    const able = whoCanDecide(item, people);
    const mine = item.assignedTo ? able.find((u) => u.id === item.assignedTo) : null;
    if (!item.assignedTo && !automatic) continue;
    const late = !!mine && now >= item.dueAt;
    const why = !item.assignedTo ? null : !mine ? 'they cannot decide on it' : isAway(mine.id, now) ? 'they are away' : late ? LATE : null;
    if (item.assignedTo && !why) {
      // Once, when a quarter of the time is left.
      if (!item.remindedAt && item.dueAt - now <= (item.dueAt - item.assignedAt) / 4) {
        noteReminder(item.id, now);
        tell(mine, 'A review is waiting for you', item, Math.max(1, Math.round((item.dueAt - now) / HOUR)));
        done.reminded++;
      }
      continue;
    }
    const next = nextFor(item, able, load, now);
    if (next && give(item, next, { why, now })) {
      load.set(next.id, (load.get(next.id) ?? 0) + 1);
      if (item.assignedTo) { load.set(item.assignedTo, load.get(item.assignedTo) - 1); done.handedOn++; } else done.given++;
    } else if (!next && item.assignedTo && why !== LATE) {
      // Nobody to give it to by itself. It is for everybody again, rather than for somebody who is not there.
      assignTo(item.id, { from: item.assignedTo, to: null, by: null, at: null, dueAt: null, handed: [...item.handedOn, item.assignedTo] });
      notify({ kind: 'review', severity: 'warn', title: 'A review has nobody again', body: `“${titleOf(item)}”. Who had it cannot decide on it now, and named nobody to stand in for them.`, link: '#review', forUser: item.assignedBy });
      emit('review.assigned', { reviewId: item.id });
    } else if (!next && late) {
      notifyOnce({ windowMs: DAY, kind: 'review', severity: 'warn', title: `The time to decide on a review is over (#${item.id})`, body: `“${titleOf(item)}”. Nobody else can take it.`, link: '#review', forUser: mine.id });
    }
  }
  return done;
}

/** What the page shows next to each change. The people who may be chosen are only for whoever can choose. */
export function dutyFor(items, user) {
  const mayGive = can(ACTIVE_PROJECT_ID, user, 'review.decide');
  const all = listUsers();
  const people = peopleWhoDecide(all);
  const alone = mayGive && decidesAlone(user.email);
  const nameOf = (id) => { const u = all.find((x) => x.id === id); return u ? called(u) : null; };
  return {
    ...reviewDuty(),
    people: mayGive ? people.map((u) => ({ id: u.id, name: called(u), away: isAway(u.id) })) : [],
    items: items.map((r) => ({
      ...r,
      assignedName: r.assignedTo ? nameOf(r.assignedTo) : null, assignedByName: r.assignedBy ? nameOf(r.assignedBy) : null,
      ...(mayGive && r.status === 'pending' ? { couldDecide: whoCanDecide(r, people).map((u) => u.id), alone } : {}),
    })),
  };
}
