import { addDays, dayStart } from '../period.js';
import { getLocale } from '../../i18n.js';

const MORNING = 8;
/** At eight in the morning, so many days from now. */
export function morningIn(days, now = Date.now()) {
  const d = new Date(addDays(now, days));
  return d.setHours(MORNING, 0, 0, 0);
}
/** How many days to the next Monday, which is never today. */
export const daysToMonday = (now = Date.now()) => ((8 - new Date(now).getDay()) % 7) || 7;
/** Of a day written as in an input: `2026-12-31`. */
export const morningOf = (text) => morningIn(0, dayStart(text));
export const longDay = (ts) => new Date(ts).toLocaleDateString(getLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
