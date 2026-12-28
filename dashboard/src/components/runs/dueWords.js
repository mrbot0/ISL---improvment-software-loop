import { getLocale, t as tr } from '../../i18n.js';

/** By when somebody has to decide. After that it is late, and it goes to the next person when there is one. */
export function dueWords(dueAt, now = Date.now()) {
  if (!dueAt) return '';
  if (dueAt <= now) return tr('late');
  const day = (ts) => new Date(ts).toDateString();
  const hour = new Date(dueAt).toLocaleTimeString(getLocale(), { timeStyle: 'short' });
  if (day(dueAt) === day(now)) return tr('by {hour} today', { hour });
  return tr('by {when}', { when: `${new Date(dueAt).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}, ${hour}` });
}
