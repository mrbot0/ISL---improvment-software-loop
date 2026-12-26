import { ALL_PAGES } from './pages.js';

/**
 * WHERE EVERY ID LEADS.
 *
 * Thirty pages became fifteen by turning the ones that answered the same question into tabs. Nothing
 * was removed, and no link broke: `#/flow`, a bookmark from last year, and `onNavigate('flow')` inside
 * a view all arrive at the tab that now holds it. All of it is derived from `pages.js`.
 */
export const MERGED_ROUTES = Object.fromEntries(
  ALL_PAGES.flatMap((p) => p.tabs.map((t) => [t.id, { page: p.id, tab: t.id }])),
);

/** Ids that are no longer a menu entry of their own. */
export const ABSORBED = Object.entries(MERGED_ROUTES)
  .filter(([id, r]) => id !== r.page)
  .map(([id]) => id);

/** What the command palette calls them: people search for the name a page had. */
export const ABSORBED_LABELS = Object.fromEntries(
  ALL_PAGES.flatMap((p) => p.tabs.filter((t) => t.id !== p.id).map((t) => [t.id, t.label])),
);

/** The hash for a page and tab. The default tab is left out: one page, one URL. */
export function routeFor(page, tab) {
  const fallback = MERGED_ROUTES[page]?.tab;
  return !tab || tab === fallback ? page : `${page}/${tab}`;
}

/** Move counts from absorbed ids to the page that hosts them, adding the ones that meet. */
export function rollUpBadges(badges = {}) {
  const out = {};
  for (const [id, n] of Object.entries(badges)) {
    const key = MERGED_ROUTES[id]?.page || id;
    out[key] = (out[key] || 0) + (Number(n) || 0);
  }
  return out;
}

/** Any route that exists in the wild → `{ page, tab }`. Unknown ids come back with no tab. */
export function resolveRoute(view) {
  const [head, sub] = String(view || '').split('/');
  const merged = MERGED_ROUTES[head];
  if (!merged) return { page: head, tab: null };
  // An explicit sub-route wins, but only if it belongs to this page — `runs/nonsense` should open
  // the page's default tab rather than a blank panel.
  if (sub && MERGED_ROUTES[sub]?.page === merged.page) return { page: merged.page, tab: sub };
  return merged;
}
