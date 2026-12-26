import { randomUUID } from 'node:crypto';

/**
 * The last things that were broadcast, so that a page whose connection fell asks for what it missed instead of
 * starting again from the situation of now. Each has a number, and `boot` tells one life of the server from the
 * next, because the numbers start again.
 *
 * The words a model is writing are left out: there are thousands of them, and what they add up to is in the
 * events that follow.
 */
const MOST = 2000;
export const boot = randomUUID();
const kept = [];
let last = 0;

export const isStream = (type) => /\.token$/.test(type);

/** @returns the event with its number, or the same event when it is not one to keep */
export function keepEvent(event) {
  if (isStream(event.type)) return event;
  const numbered = { ...event, seq: ++last };
  // Another project, and maybe other people: what happened in the one before is not told again under the new one.
  if (event.type === 'project.activated') kept.length = 0;
  kept.push(numbered);
  if (kept.length > MOST) kept.splice(0, kept.length - MOST);
  return numbered;
}

export const lastSeq = () => last;

/** What came after `seq`, or null when it can't be told: another life of the server, or too long ago. */
export function missedSince(life, seq) {
  const after = Number(seq);
  if (life !== boot || !Number.isSafeInteger(after) || after < 0 || after > last) return null;
  if (after === last) return [];
  return kept[0].seq <= after + 1 ? kept.filter((e) => e.seq > after) : null;
}
