import { useSyncExternalStore } from 'react';
import { onAddress, whereNow } from './filters.js';
import { resolveRoute, routeFor } from './merged.js';
import { pageOf } from './pages.js';
import { SECTIONS_OF } from './sections.js';

/**
 * WHERE ONE IS, step by step: the page, its tab, the section of the tab, the run that is open in it. For the path at the
 * top, and for the names of the last pages. Words in English, but for `#206`.
 *
 * `named` gives the pages under the names the administrator chose.
 */
export function placesOf(address, named = pageOf) {
  const [path, query = ''] = String(address || '').split('?');
  const { page: id, tab } = resolveRoute(path);
  const page = named(tab) ?? pageOf(tab);
  if (!page) return [];
  const steps = [{ label: page.label, to: page.id, icon: page.icon }];
  const own = page.tabs.find((t) => t.id === tab);
  const sections = SECTIONS_OF[tab];
  const section = sections?.find((s) => s.id === new URLSearchParams(query).get('show'));
  const top = section ? `?show=${sections[0].id}` : ''; // a page keeps its section until another one is asked for
  if (page.tabs.length > 1 && own && own.label !== page.label) steps.push({ label: own.label, to: routeFor(id, tab) + top, icon: own.icon });
  else steps[0].to += top;
  if (section) steps.push({ label: section.label, to: `${routeFor(id, tab)}?show=${section.id}`, icon: own?.icon });
  const [, item] = /^iterations\/(\d+)$/.exec(path) ?? [];
  if (item) steps.push({ label: `#${item}`, to: `iterations/${item}`, icon: own?.icon });
  return steps;
}

/** The address to go back to a place: without filters, but for the section. */
export function placeAddress(address) {
  const [path, query = ''] = String(address || '').split('?');
  const show = new URLSearchParams(query).get('show');
  return SECTIONS_OF[resolveRoute(path).tab] && show ? `${path}?show=${show}` : path;
}

/** The place now. It changes with the page and with the section, not with every letter of a filter. */
export const usePlace = () => useSyncExternalStore(onAddress, () => placeAddress(whereNow()));
