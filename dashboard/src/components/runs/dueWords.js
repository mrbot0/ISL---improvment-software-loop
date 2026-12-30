import { t as tr } from '../../i18n.js';
import { dayText, hour, when } from '../../dates.js';

/** By when somebody has to decide. After that it is late, and it goes to the next person when there is one. */
export function dueWords(dueAt, now = Date.now()) {
  if (!dueAt) return '';
  if (dueAt <= now) return tr('late');
  if (dayText(dueAt) === dayText(now)) return tr('by {hour} today', { hour: hour(dueAt) });
  return tr('by {when}', { when: `${when(dueAt, { weekday: 'short', day: 'numeric', month: 'short' })}, ${hour(dueAt)}` });
}
