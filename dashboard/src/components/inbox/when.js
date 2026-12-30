import { addDays, dayStart, moment, onTheWall } from '../../dates.js';

const MORNING = 8;
/** At eight in the morning, so many days from now. */
export function morningIn(days, now = Date.now()) {
  const w = onTheWall(addDays(now, days));
  return moment(w.year, w.month, w.day, MORNING);
}
/** How many days to the next Monday, which is never today. */
export const daysToMonday = (now = Date.now()) => ((8 - onTheWall(now).weekday) % 7) || 7;
/** Of a day written as in an input: `2026-12-31`. */
export const morningOf = (text) => morningIn(0, dayStart(text));
