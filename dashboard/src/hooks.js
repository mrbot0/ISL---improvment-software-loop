import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { forgetComments } from './components/lineComments.js';
import { forgetDrafts } from './components/project/drafts.js';
import { api } from './api.js';
import { forgetPrefs, openPrefs, takePrefs, usePref } from './prefs.js';
import { turnOffPush } from './push.js';
import { leaving, letGo } from './unsaved.js';
import { setZone } from './dates.js';
import { lookingAs, stopLooking } from './lookingAs.js';
import { stillThem } from './signInAgain.js';

/**
 * Authentication gate. Resolves the current user from the session cookie on
 * mount; exposes login/logout and a refresh so the app can react to a 401 the
 * WebSocket or a REST call surfaces.
 */
export function useAuth() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [endsAt, setEndsAt] = useState(null); // when the session ends by itself
  const last = useRef(null); // also after they have left: what was read for them is still here
  if (user) last.current = user.id;
  /** Who is in, as the server said it: from the page to sign in, from a box over this one, or asked again meanwhile. */
  const enter = useCallback(({ user: who, endsIn }) => {
    if (!stillThem(last.current, who.id)) { setUser(null); return; }
    setUser(who);
    setEndsAt(endsIn == null ? null : Date.now() + endsIn);
  }, []);

  const refresh = useCallback(async () => {
    try {
      enter(await api.me());
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, [enter]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    window.addEventListener('isl:enrol', refresh);
    return () => window.removeEventListener('isl:enrol', refresh);
  }, [refresh]);

  const login = useCallback(async (email, password, more) => {
    const r = await api.login(email, password, more);
    enter(r);
    return r;
  }, [enter]);

  const logout = useCallback(async () => {
    letGo();
    if (lookingAs()) { stopLooking(); return; } // first they are themselves again
    await turnOffPush().catch(() => { /* the service of the browser may not answer: signing out does not wait for it */ });
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    forgetDrafts(); // the next person at this tab must not find them
    forgetComments();
    forgetPrefs();
    setUser(null);
  }, []);

  /** Until when, asked again. A page that cannot ask stays as it is. */
  const lookAgain = useCallback(() => api.whoIsIn().then(enter, () => {}), [enter]);

  return { user, ready, endsAt, enter, refresh, lookAgain, login, logout, setUser };
}

/** Persisted state, synced to localStorage. */
export function useLocalStorage(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw != null ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota / private mode */
    }
  }, [key, value]);
  return [value, setValue];
}

/**
 * Hash-based route (`#/view`). Deep-linkable, refresh-safe, back/forward works.
 * Returns [view, setView].
 */
export function useHashRoute(fallback) {
  const read = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || fallback); // the filters after it are the page's own
  const [view, setViewState] = useState(read);
  useEffect(() => {
    const onHash = () => setViewState(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setView = useCallback((v) => {
    const [path, filters] = v.split('?');
    const there = () => { if (path !== read() || filters) location.hash = `/${v}`; setViewState(path); };
    if (path === read() && !filters) there(); else leaving(there);
  }, []);
  return [view, setView];
}

/** Apply a theme to <html> and persist it. */
export function useTheme() {
  const [theme, setTheme] = useLocalStorage('isl.theme', 'system');
  const light = useMedia('(prefers-color-scheme: light)');
  const shown = theme === 'system' ? (light ? 'light' : 'dark') : theme;
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', shown);
  }, [shown]);
  const toggle = useCallback(() => setTheme(shown === 'dark' ? 'light' : 'dark'), [setTheme, shown]);
  return { theme, shown, toggle, setTheme };
}

/** What the system says, now and when it changes: the night theme of a computer comes on by itself in the evening. */
export function useMedia(query) {
  const ask = () => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);
  return useSyncExternalStore((tell) => { const m = ask(); m?.addEventListener?.('change', tell); return () => m?.removeEventListener?.('change', tell); }, () => !!ask()?.matches);
}

/** Contrast and colours. Who never chose a contrast gets the one their system asks for. */
export function useLook() {
  const more = useMedia('(prefers-contrast: more)');
  const [contrast, setContrast] = usePref('contrast', null);
  const [palette, setPalette] = usePref('palette', 'default');
  const strong = contrast ?? (more ? 'high' : 'normal');
  useEffect(() => { document.documentElement.setAttribute('data-contrast', strong); }, [strong]);
  useEffect(() => { document.documentElement.setAttribute('data-palette', palette); }, [palette]);
  return { contrast: strong, setContrast, palette, setPalette };
}

/**
 * SERVER-PERSISTED PREFERENCES.
 *
 * Theme, density and locale were per BROWSER: a second machine or a cleared cache lost them. This
 * makes the server the source of truth while keeping localStorage as the *cache*, which is not
 * redundancy — reading the server first would repaint the page after load, so the operator would
 * watch their own theme flip on every visit. Local applies instantly; the server corrects it once,
 * if it disagrees.
 *
 * Writes are best-effort: a preference that fails to save is a nuisance, not an error worth putting
 * in front of someone, and the local value still applies.
 *
 * @param {object|null} user     the signed-in user, or null
 * @param {object} setters       { setTheme, setDensity, setLocale } — applied when the server differs
 */
export function usePreferences(user, setters = {}) {
  const applied = useRef(false);
  if (user) openPrefs(user.id);

  useEffect(() => {
    if (!user || applied.current) return;
    let cancelled = false;
    api.preferences()
      .then((r) => {
        if (cancelled || !r?.prefs) return;
        applied.current = true;
        takePrefs(r.prefs);
        // Apply only what the server actually holds: an unset preference must not overwrite a local
        // choice with a default the user never made.
        if (r.prefs.theme && setters.setTheme) setters.setTheme(r.prefs.theme);
        if (r.prefs.density && setters.setDensity) setters.setDensity(r.prefs.density);
        if (r.prefs.locale && setters.setLocale) setters.setLocale(r.prefs.locale);
        setZone(r.prefs.zone); // also when there is none: the one kept here may be of who was here before
      })
      .catch(() => { /* unauthenticated or offline — local values stand */ });
    return () => { cancelled = true; };
  }, [user?.id]);

  const save = useCallback((patch) => {
    takePrefs(patch);
    api.savePreferences(patch).catch(() => { /* best-effort: the local value still applies */ });
  }, []);

  return save;
}

/**
 * Information density. An operator on a 27" monitor watching a fleet wants more rows per screen
 * than someone on a laptop; `compact` tightens padding and type via `[data-density]` in the CSS
 * rather than by re-laying-out every view. Persisted per browser.
 */
export function useDensity() {
  const [density, setDensity] = useLocalStorage('isl.density', 'comfortable');
  useEffect(() => {
    document.documentElement.setAttribute('data-density', density);
  }, [density]);
  const toggle = useCallback(() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact')), [setDensity]);
  return [density, toggle, setDensity];
}

/**
 * Global keyboard shortcuts. `map` is { 'key': handler }. Modifier combos use
 * 'mod+k' (mod = ctrl or cmd). Ignores typing in inputs/textareas except for
 * combos with a modifier.
 */
export function useKeyboard(map, deps = []) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey) return; // Alt with a letter belongs to the browser and to the system
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      const combo = `${mod ? 'mod+' : ''}${e.key.toLowerCase()}`;
      if (/^[a-z0-9]$/.test(combo) && document.documentElement.dataset.keys === 'off') return; // see pageKeys.js
      if (map[combo]) {
        if (mod || !inField) {
          e.preventDefault();
          map[combo](e);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * useResource — a tiny SWR-style data hook (ISL_Frontend §4).
 *
 * Replaces the per-view "fetch + useState + setInterval" pattern with a shared cache:
 *   - paints instantly from cache when you revisit a view (no spinner flicker),
 *   - dedups concurrent requests for the same key,
 *   - refetches in the background (optionally on an interval),
 *   - exposes { data, loading, error, refetch }.
 *
 * `key` is any stable string; `fetcher` returns a promise. Pass { interval } to poll.
 */
const _cache = new Map(); // key -> { data, ts }
const _inflight = new Map(); // key -> promise
const _subs = new Map(); // key -> Set<refetch fn>  (for live invalidation)

export function useResource(key, fetcher, { interval = 0, enabled = true, keep = false } = {}) {
  const [, force] = useState(0);
  const cached = _cache.get(key);
  const stateRef = useRef(null);
  const latest = useRef(null); // the request this hook is waiting for; an older answer is ignored
  // Another key is another question: the previous answer must not be shown under it, not even for a moment.
  // `keep`: the key asks for more of the same list, so what is on the page stays until the rest arrives.
  const until = () => (keep ? stateRef.current?.data ?? null : null);
  if (stateRef.current?.key !== key) stateRef.current = { key, data: cached?.data ?? until(), loading: !cached, error: null };

  const run = useCallback(() => {
    if (!enabled) return;
    let p = _inflight.get(key);
    if (!p) {
      p = Promise.resolve()
        .then(fetcher)
        .then((data) => { if (_inflight.get(key) === p) _cache.set(key, { data, ts: Date.now() }); return data; })
        .finally(() => { if (_inflight.get(key) === p) _inflight.delete(key); });
      _inflight.set(key, p);
    }
    latest.current = p;
    const settle = (next) => { if (latest.current === p) { stateRef.current = { key, ...next }; force((n) => n + 1); } };
    p.then((data) => settle({ data, loading: false, error: null }), (error) => settle({ ...stateRef.current, loading: false, error }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  useEffect(() => {
    if (!enabled) return;
    // Instant paint from cache, then refresh.
    const c = _cache.get(key);
    stateRef.current = { key, data: c?.data ?? until(), loading: !c, error: null };
    run();
    // Subscribe so a WS-driven invalidateResource(key) refetches this mounted view live.
    if (!_subs.has(key)) _subs.set(key, new Set());
    _subs.get(key).add(run);
    const t = interval ? setInterval(run, interval) : null;
    return () => {
      if (t) clearInterval(t);
      latest.current = null;
      _subs.get(key)?.delete(run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, interval, enabled]);

  // Who asks again has just changed something, or saw it fail: a request that left before that would bring back the past.
  const refetch = useCallback(() => {
    if (!enabled) return;
    _inflight.delete(key);
    const shown = _subs.get(key);
    if (shown?.has(run)) shown.forEach((ask) => ask()); else run(); // one request, for all the views that show it
  }, [key, enabled, run]);

  const { data, loading, error } = stateRef.current;
  return { data, loading, error, refetch };
}

/**
 * Drop a cached resource and tell any mounted view using it to refetch NOW. Keys can be
 * exact ('decisions') or a prefix wildcard ('runs:*'). Wire this to WebSocket events so the
 * UI updates the instant something changes, instead of waiting for the next poll.
 */
export function invalidateResource(key) {
  const wildcard = key.endsWith('*') ? key.slice(0, -1) : null;
  for (const k of new Set([..._cache.keys(), ..._subs.keys(), ..._inflight.keys()])) {
    if (wildcard !== null ? k.startsWith(wildcard) : k === key) {
      _cache.delete(k);
      // A request already under way was sent before the change, so its answer is about the past.
      _inflight.delete(k);
      _subs.get(k)?.forEach((fn) => fn());
    }
  }
}

/**
 * Runs `then` when `value` changes, and not when the page appears: what it would put back is already there, and whoever
 * is quick may have begun to write in the instant between the drawing and the effect.
 */
export function useWhenChanged(value, then) {
  const was = useRef(value);
  useEffect(() => { if (was.current !== value) { was.current = value; then(); } });
}
