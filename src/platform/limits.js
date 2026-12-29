/**
 * How many rows a request may ask for. The number comes from an address, so it can be anything: to SQLite a
 * negative LIMIT means "all of them", and one request would read a whole table.
 */
export function listLimit(value, usual, most = 500) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, most) : usual;
}

/** The moment a period of so many days began, or null when the request does not name one. */
export function sinceDays(value, most = 365) {
  const days = Math.floor(Number(value));
  return Number.isFinite(days) && days > 0 ? Date.now() - Math.min(days, most) * 86_400_000 : null;
}

/** What a request asks of a list that comes in pages: from where, how many, and with which filters. */
export const pageAsked = (query = {}) => ({ before: listBefore(query.before), limit: listLimit(query.limit, 100, 1000), query });

/** The row a page starts below, for the rows older than the ones already shown. Nothing usable: from the newest. */
export function listBefore(value) {
  const n = Math.floor(Number(value));
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}
