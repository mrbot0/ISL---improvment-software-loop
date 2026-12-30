import { useEffect, useState } from 'react';
import { getLocale } from './i18n.js';

/**
 * EVERY DAY AND HOUR THAT IS SHOWN, OR CHOSEN, GOES THROUGH HERE: in the language and in the time zone of who looks.
 *
 * The zone is the one of the computer, unless the person chose one: who works from Rome on a server in Dublin through a machine set to
 * UTC reads the hours of Rome. Nothing else in the dashboard asks a `Date` what day it is (`dates.test.js`).
 */
const KEY = 'isl.zone';
const known = (id) => { try { new Intl.DateTimeFormat('en', { timeZone: id }); return true; } catch { return false; } };
export const zoneOfComputer = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
let chosen = null;
try { const kept = localStorage.getItem(KEY); if (kept && known(kept)) chosen = kept; } catch { /* then it is the one of the computer */ }
const told = new Set();

/** The zone that was chosen, or null for the one of the computer. */
export const chosenZone = () => chosen;
export const zone = () => chosen ?? zoneOfComputer();
export function setZone(id) {
  const next = id && known(id) ? id : null;
  if (next === chosen) return;
  chosen = next;
  try { if (next) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY); } catch { /* it lasts as long as the page */ }
  told.forEach((tell) => tell(next));
}
/** `America/New_York` as one reads it: "New York". The rest is said by who lists them. */
export const zoneName = (id) => id.split('/').pop().replaceAll('_', ' ');
/** Every zone the browser knows, with how far it is now from the one of Greenwich: `[{ id, from: 'GMT+1' }]`. */
export function zones(now = Date.now()) {
  const from = (id) => format({ timeZone: id, timeZoneName: 'shortOffset' }, 'en-GB').formatToParts(now).find((p) => p.type === 'timeZoneName').value;
  return (Intl.supportedValuesOf?.('timeZone') ?? []).map((id) => ({ id, from: from(id) }));
}
/** `[the zone chosen, how to change it]`, and whoever uses it is drawn again when it changes. */
export function useZone() {
  const [now, set] = useState(chosen);
  useEffect(() => { told.add(set); set(chosen); return () => { told.delete(set); }; }, []);
  return [now, setZone];
}

const made = new Map();
/** Making one costs a hundred times what using it does, and a table has a date in every row. */
function format(options, locale = getLocale()) {
  const o = { timeZone: zone(), ...options };
  const key = `${locale} ${JSON.stringify(o)}`;
  if (!made.has(key)) made.set(key, new Intl.DateTimeFormat(locale, o));
  return made.get(key);
}

/* --------------------------------- in words --------------------------------- */

/** A moment as `options` of `Intl.DateTimeFormat` say. Nothing at all for what is not a moment: never "Invalid Date". */
export function when(ts, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  const n = ts == null || ts === '' ? NaN : new Date(ts).getTime();
  return Number.isNaN(n) ? '' : format(options).format(n);
}
export const dayAndHour = (ts) => when(ts); // 30 Dec 2026, 09:15
export const day = (ts) => when(ts, { dateStyle: 'medium' }); // 30 Dec 2026
export const hour = (ts, options = { timeStyle: 'short' }) => when(ts, options); // 09:15
/** 09:15:07, and with `digits` also the thousandths: 09:15:07.123 */
export const clock = (ts, digits) => when(ts || null, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', ...(digits && { fractionalSecondDigits: digits }) });
export const longDay = (ts) => when(ts, { weekday: 'long', day: 'numeric', month: 'long' }); // Wednesday, 30 December
/** All of it, with the zone: "Wednesday, 30 December 2026 at 09:15:07 CET". For who has to be sure. */
export const exact = (ts) => when(ts, { dateStyle: 'full', timeStyle: 'long' });

/** What is a day and not a moment, `2026-12-30`, is the same day for everybody. */
export const dayNamed = (text) => { const [y, m, d] = String(text).split('-').map(Number); return when(Date.UTC(y, m - 1, d), { dateStyle: 'medium', timeZone: 'UTC' }); };
/** The name of a day of the week, 0 is Sunday. The first of January 2023 was one. */
export const weekday = (n, length = 'short') => when(Date.UTC(2023, 0, 1 + n), { weekday: length, timeZone: 'UTC' });

/* -------------------------------- as numbers -------------------------------- */

const NUMBERS = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
/** What the calendar and the clock on the wall say at that moment: `{ year, month, day, hour, minute, second, weekday }`, Sunday is 0. `timeZone` for a wall that is somewhere else. */
export function onTheWall(ts = Date.now(), timeZone = zone()) {
  const w = {};
  for (const { type, value } of format({ ...NUMBERS, timeZone }, 'en-GB').formatToParts(ts)) if (type !== 'literal') w[type] = Number(value);
  w.weekday = new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay();
  return w;
}
/** The moment when the wall says that. Of an hour that a change of time skips, the one just after; of one that comes twice, the first. */
export function moment(year, month, dayOfMonth, hours = 0, minutes = 0) {
  const asked = Date.UTC(year, month - 1, dayOfMonth, hours, minutes);
  const behind = (ts) => { const w = onTheWall(ts); return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(ts / 1000) * 1000; };
  const [before, after] = [asked - behind(asked - 864e5), asked - behind(asked + 864e5)];
  for (const t of [Math.min(before, after), Math.max(before, after)]) if (t + behind(t) === asked) return t;
  return Math.max(before, after);
}

const two = (n) => String(n).padStart(2, '0');
/** A day as an input writes it, `2026-12-30`, and back to the moment it begins. */
export const dayText = (ts) => { const w = onTheWall(ts); return `${w.year}-${two(w.month)}-${two(w.day)}`; };
export const dayStart = (text) => { const [y, m, d] = String(text).split('-').map(Number); return moment(y, m, d); };
/** The beginning of the day that is `n` days after the one of `ts`: once a year a day lasts 23 hours, and once 25. */
export const addDays = (ts, n) => { const w = onTheWall(ts); return moment(w.year, w.month, w.day + n); };
/** The beginning of the month that is `n` months after. */
export const addMonths = (ts, n) => { const w = onTheWall(ts); return moment(w.year, w.month + n, 1); };

/** For a field where a day and an hour are chosen. And back: null when it is empty. */
export const toField = (ts, timeZone) => { if (ts == null) return ''; const w = onTheWall(ts, timeZone); return `${w.year}-${two(w.month)}-${two(w.day)}T${two(w.hour)}:${two(w.minute)}`; };
export const fromField = (text) => { const m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(text ?? ''); return m ? moment(...m.slice(1).map(Number)) : null; };
