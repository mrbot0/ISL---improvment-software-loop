/**
 * How many rows a request may ask for. The number comes from an address, so it can be anything: to SQLite a
 * negative LIMIT means "all of them", and one request would read a whole table.
 */
export function listLimit(value, usual, most = 500) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, most) : usual;
}

const DAY = 86_400_000;
const LONGEST = 366 * DAY;

/** The end of a period is not part of it, or two periods in a row would count one moment twice. So the end of one that goes up to now is just after now. */
export const upToNow = () => Date.now() + 1;

/**
 * The stretch of time a request asks about: `from` and `to`, two moments, or the last so many `days`. When it names none it
 * is the usual one, or null. The days of a person begin at their midnight, so the moments leave from the page.
 */
export function periodAsked(query = {}, { usual = null, now = upToNow() } = {}) {
  const whole = (v) => { const n = Math.floor(Number(v)); return Number.isSafeInteger(n) && n > 0 ? n : null; };
  const until = Math.min(whole(query.to) ?? now, now);
  const since = whole(query.from) ?? (whole(query.days) && until - whole(query.days) * DAY);
  if (since && since < until) return { since: Math.max(since, until - LONGEST), until };
  return usual && { since: now - usual * DAY, until: now };
}

/** As much time, just before: what a period is compared with. */
export const periodBefore = ({ since, until }) => ({ since: since - (until - since), until: since });

/** What a request asks of a list that comes in pages: from where, how many, and with which filters. */
export const pageAsked = (query = {}) => ({ before: listBefore(query.before), limit: listLimit(query.limit, 100, 1000), query });

/** The row a page starts below, for the rows older than the ones already shown. Nothing usable: from the newest. */
export function listBefore(value) {
  const n = Math.floor(Number(value));
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}
