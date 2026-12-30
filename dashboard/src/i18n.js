import { useEffect, useState } from 'react';
import { WORDS } from './wordFiles.js';

/**
 * Minimal internationalisation (ISL_Frontend §9). A dictionary + a `t(key)` lookup, a
 * persisted current locale, and a `useLocale` hook that re-renders subscribers when the
 * language changes. Keys fall back to English, then to the key itself, so a
 * missing translation degrades gracefully instead of blanking the UI.
 */
/**
 * English text is its own key, so English needs no table. Another language is downloaded when it is chosen, a piece at a time:
 * the words of a page arrive with the page. The old dotted keys stay for the few places that still use them.
 */
const DICT = {
  en: { 'resource.failed': 'Could not load this', 'resource.retry': 'try again', 'lang.name': 'English' },
};
const SERVER = {}; // what the server says, by language
const asked = new Set(['common']); // what the interface has drawn so far, in whatever language
const here = {}; // the pieces of each language that are in place, or `true` when it is whole

/** Puts all the words of a language in place. The tests do it by hand, so that they never wait. */
export function provide(locale, { pages, server }) {
  DICT[locale] = pages;
  SERVER[locale] = server;
  here[locale] = true;
}
const piecesOf = (locale) => WORDS[locale] ?? { common: () => fromServer(locale) };
const missing = (locale) => (locale === 'en' || here[locale] === true ? [] : [...asked].filter((piece) => piecesOf(locale)[piece] && !here[locale]?.has(piece)));

const fetching = new Map();
function fetchPiece(locale, piece) {
  const which = `${locale} ${piece}`;
  if (!fetching.has(which)) {
    fetching.set(which, piecesOf(locale)[piece]().then(({ default: { pages, server } }) => {
      if (here[locale] === true) return;
      // The words of the server are a new table each time: who has looked something up in the old one has to look again.
      if (pages) DICT[locale] = { ...DICT[locale], ...pages };
      if (server) SERVER[locale] = { ...SERVER[locale], ...server };
      (here[locale] ??= new Set()).add(piece);
    }).finally(() => fetching.delete(which)));
  }
  return fetching.get(which);
}
const fetchWords = (locale) => Promise.all(missing(locale).map((piece) => fetchPiece(locale, piece)));

/**
 * The words of a part of the interface that is being opened, and with the first one what the server says. The build writes
 * this beside each piece that arrives later, so that it is not drawn before its words are here.
 */
export function wordsOf(piece) {
  asked.add(piece);
  return Promise.all([serverSays(), fetchWords(_locale)]);
}
/** What the server says. Something is drawn already, and may have shown a sentence of the server as it came: it is drawn again. */
export function serverSays() {
  asked.add('server');
  const locale = _locale;
  if (!missing(locale).includes('server')) return Promise.resolve();
  return fetchPiece(locale, 'server').then(() => { if (locale === _locale) _listeners.forEach((fn) => fn(locale, true)); });
}

/** The ones that come with ISL. An administrator can add others: those are asked of the server, and may not be there any more. */
export const LOCALES = ['en', ...Object.keys(WORDS)];
const possible = (locale) => LOCALES.includes(locale) || /^[a-z]{2}$/.test(locale || '');
const fromServer = (locale) => fetch(`/api/languages/${locale}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('no such language')))).then((words) => ({ default: words }));

let _locale = (() => {
  try {
    const saved = localStorage.getItem('isl.locale');
    if (possible(saved)) return saved;
    const nav = (navigator.language || 'en').slice(0, 2);
    return possible(nav) ? nav : 'en';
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
  if (!possible(locale)) return;
  wanted = locale;
  if (!missing(locale).length) use(locale);
  else fetchWords(locale).then(() => { if (wanted === locale) setLocale(locale); }, () => { /* no answer from the server: the language stays the one it was */ });
}

/** The words of a language that is being written, again. */
export function renewWords(locale) {
  if (LOCALES.includes(locale)) return Promise.resolve();
  return fromServer(locale).then((m) => { provide(locale, m.default); if (locale === _locale) _listeners.forEach((fn) => fn(locale, true)); }, () => {});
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
  const [, again] = useState(0);
  useEffect(() => {
    const fn = (l, renewed) => { set(l); if (renewed) again((n) => n + 1); };
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }, []);
  return [locale, setLocale];
}
