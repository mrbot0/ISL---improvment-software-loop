import { getLocale } from './i18n.js';

/** A day and an hour, as they are written here: "30 Dec 2026, 09:15". */
export const dayAndHour = (ts) => new Date(ts).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

const two = (n) => String(n).padStart(2, '0');
/** For a field where a day and an hour are chosen, which knows only the hour of this computer. And back: null when it is empty. */
export const toField = (ts) => {
  if (ts == null) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const fromField = (text) => (text ? new Date(text).getTime() : null);
