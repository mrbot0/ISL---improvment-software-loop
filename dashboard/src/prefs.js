import { useSyncExternalStore } from 'react';
import { api } from './api.js';
import { forgetRecent } from './recent.js';

/**
 * What a person has chosen about their dashboard, the same on every computer they use.
 *
 * The server keeps it; this is the copy the pages read. The last one is also kept in the browser, for that person
 * only, so that a page they arranged does not first appear as it was before and then move under their eyes.
 */
const KEY = 'isl.prefs';
let prefs = {};
let owner = null;
const readers = new Set();
const tell = () => readers.forEach((f) => f());
const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ owner, prefs })); } catch { /* private mode */ } };

/** Before the first page is drawn: what this same person had here the last time. */
export function openPrefs(user) {
  if (owner === user) return;
  owner = user;
  prefs = {};
  try {
    const last = JSON.parse(localStorage.getItem(KEY));
    if (last?.owner === user) prefs = last.prefs || {};
  } catch { /* nothing kept, or nothing readable */ }
}
export function takePrefs(fromServer) { prefs = { ...prefs, ...fromServer }; store(); tell(); }
export function forgetPrefs() { owner = null; prefs = {}; forgetRecent(); try { localStorage.removeItem(KEY); } catch { /* private mode */ } tell(); }

const subscribe = (f) => { readers.add(f); return () => readers.delete(f); };

/** One choice and how to change it. A choice that cannot be saved still holds until the page is closed. */
export function usePref(key, fallback) {
  const value = useSyncExternalStore(subscribe, () => prefs[key]);
  const set = (next) => {
    const v = typeof next === 'function' ? next(prefs[key] ?? fallback) : next;
    takePrefs({ [key]: v });
    return api.savePreferences({ [key]: v }).catch(() => { /* as above */ });
  };
  return [value ?? fallback, set];
}
