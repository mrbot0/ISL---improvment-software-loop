import { PAGES } from './pages.js';

/**
 * The menu, derived from the page registry. The sidebar and the admin's menu editor read this same
 * catalogue, so what an admin can hide is exactly what the sidebar shows.
 */
export function navCatalog(isAdmin) {
  return PAGES
    .map((g) => ({ title: g.group, items: g.pages.filter((p) => isAdmin || !p.adminOnly) }))
    .filter((g) => g.items.length);
}

// Items the admin may never hide (they'd lose the way back to un-hide anything).
export const UNHIDEABLE = new Set(['overview', 'admin']);

/**
 * Apply the admin's saved configuration: hidden ids disappear and labels are renamed.
 *
 * Hiding works on TABS. Before the pages were merged each of these ids was a menu entry of its own,
 * and a saved "hide Logs" must keep hiding Logs now that it lives inside System — not be ignored, and
 * not take the rest of System with it. A page goes when its last tab does. A renamed id renames the
 * page it leads to, or the tab when it is not a page.
 */
export function applyDashboardConfig(isAdmin, cfg = {}) {
  const hidden = new Set((cfg.hidden || []).filter((id) => !UNHIDEABLE.has(id)));
  const name = (it) => cfg.labels?.[it.id]?.trim() || it.label;
  return navCatalog(isAdmin)
    .map((g) => ({
      ...g,
      items: g.items
        .map((p) => ({
          ...p,
          label: name(p),
          tabs: p.tabs.filter((t) => !hidden.has(t.id)).map((t) => ({ ...t, label: t.id === p.id ? t.label : name(t) })),
        }))
        .filter((p) => p.tabs.length),
    }))
    .filter((g) => g.items.length);
}
