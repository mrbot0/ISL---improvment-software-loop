import { useEffect, useState } from 'react';

/**
 * Minimal internationalisation (ISL_Frontend §9). A dictionary + a `t(key)` lookup, a
 * persisted current locale, and a `useLocale` hook that re-renders subscribers when the
 * language changes. Keys fall back to English, then to the key itself, so a
 * missing translation degrades gracefully instead of blanking the UI.
 */
/**
 * English text is its own key, so English needs no table. Another language is a file of its own, downloaded when it is
 * chosen. The old dotted keys stay for the few places that still use them.
 */
const DICT = {
  en: { 'resource.failed': 'Could not load this', 'resource.retry': 'try again', 'lang.name': 'English' },
};
const SERVER = {}; // what the server says, by language
const FILES = { it: () => import('./italian.js') };

/** Puts the words of a language in place. The tests do it by hand, so that they never wait. */
export function provide(locale, { pages, server }) {
  DICT[locale] = pages;
  SERVER[locale] = server;
}
const fetching = {};
function fetchWords(locale) {
  if (DICT[locale]) return Promise.resolve();
  fetching[locale] ??= FILES[locale]().then((m) => provide(locale, m.default)).finally(() => { delete fetching[locale]; });
  return fetching[locale];
}

export const LOCALES = ['en', ...Object.keys(FILES)];

let _locale = (() => {
  try {
    const saved = localStorage.getItem('isl.locale');
    if (LOCALES.includes(saved)) return saved;
    const nav = (navigator.language || 'en').slice(0, 2);
    return LOCALES.includes(nav) ? nav : 'en';
  } catch {
    return 'en';
  }
})();

const _listeners = new Set();

/** The words of the language to start with: nothing is drawn before. Without them the page is in English, which is better than none. */
export const ready = () => fetchWords(_locale).catch(() => { _locale = 'en'; }).then(() => document.documentElement.setAttribute('lang', _locale));

/** Translate a key for the current locale (falls back to English, then the key). */
export function t(key, vars) {
  let s = DICT[_locale]?.[key] ?? DICT.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function getLocale() {
  return _locale;
}

/** The sentences of the server in the language of the page, or undefined in English. */
export const serverWords = () => SERVER[_locale];

let wanted = null; // the last language asked for: the one that arrives late does not win

export function setLocale(locale) {
  if (!LOCALES.includes(locale)) return;
  wanted = locale;
  if (DICT[locale]) use(locale);
  else fetchWords(locale).then(() => { if (wanted === locale) use(locale); }, () => { /* no answer from the server: the language stays the one it was */ });
}

function use(locale) {
  if (locale === _locale) return;
  _locale = locale;
  try {
    localStorage.setItem('isl.locale', locale);
    document.documentElement.setAttribute('lang', locale);
  } catch {
    /* ignore */
  }
  _listeners.forEach((fn) => fn(locale));
}

/** Subscribe a component to locale changes. Returns [locale, setLocale]. */
export function useLocale() {
  const [locale, set] = useState(_locale);
  useEffect(() => {
    const fn = (l) => set(l);
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }, []);
  return [locale, setLocale];
}
