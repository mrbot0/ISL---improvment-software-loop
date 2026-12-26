/**
 * GUESSING A PASSWORD HAS TO BE SLOW.
 *
 * After a few wrong attempts whoever is trying has to wait, and longer every time. It counts by account AND
 * address, so that nobody can lock somebody else out by typing their email; by address alone, for who tries many
 * accounts; and by account alone for the second factor, which only somebody who has the password reaches.
 *
 * An attempt counts when it starts and is given back when it succeeds: a thousand requests sent together would
 * otherwise all pass before the first one fails. In memory on purpose: a restart forgives, and nobody can fill
 * the database from outside.
 */
const RULES = {
  account: { free: 5, first: 30_000, most: 15 * 60_000 },
  address: { free: 50, first: 5_000, most: 60_000 },
  code: { free: 8, first: 60_000, most: 30 * 60_000 },
};
const FORGET_MS = 60 * 60_000;
const MOST_KEYS = 5000;

const seen = new Map(); // `rule:who` → { tries, until, last }

function recordOf(key, now) {
  const r = seen.get(key);
  if (r && now - r.last < FORGET_MS) return r;
  return { tries: 0, until: 0, last: now };
}

/**
 * Before checking anything. Answers how long to wait (ms), and then nothing is counted; or 0, and every key has
 * one more attempt.
 */
export function attempt(keys, now = Date.now()) {
  const wait = Math.max(0, ...keys.map((k) => recordOf(k, now).until - now));
  if (wait > 0) return wait;
  for (const key of keys) {
    const { free, first, most } = RULES[key.split(':')[0]];
    const r = recordOf(key, now);
    r.tries++;
    r.last = now;
    if (r.tries >= free) r.until = now + Math.min(most, first * 2 ** (r.tries - free));
    seen.delete(key); // last in the map: the oldest are the first to go
    seen.set(key, r);
  }
  while (seen.size > MOST_KEYS) seen.delete(seen.keys().next().value);
  return 0;
}

/** That attempt was right. The account starts from nothing; an address only takes back the one it made. */
export function succeeded(keys) {
  for (const key of keys) {
    const r = seen.get(key);
    if (!r) continue;
    if (key.startsWith('address:') && r.tries > 1) { r.tries--; r.until = 0; } else seen.delete(key);
  }
}

/** Has this key just used its last free attempt? Said once for each wait, for the record. */
export const justStopped = (key) => {
  const r = seen.get(key);
  return !!r && r.tries === RULES[key.split(':')[0]].free;
};

export const forgetAttempts = () => seen.clear();
