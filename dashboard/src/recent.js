/**
 * The last pages somebody opened, in this browser. They are of one person: who signs in after them, on the same
 * computer, does not see where they were.
 */
const KEY = 'isl.recent';
const MOST = 12;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

export const recentOf = (who) => { const kept = read(); return kept.who === who && Array.isArray(kept.list) ? kept.list : []; };

/** `to` is the address without its filters, but for the section: the same page with another search is the same page. */
export function visited(who, to) {
  const list = [to, ...recentOf(who).filter((x) => x !== to)].slice(0, MOST);
  try { localStorage.setItem(KEY, JSON.stringify({ who, list })); } catch { /* private mode */ }
}

export const forgetRecent = () => { try { localStorage.removeItem(KEY); } catch { /* private mode */ } };
