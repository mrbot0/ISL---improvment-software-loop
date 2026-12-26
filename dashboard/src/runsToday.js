import { getLocale, t as tr } from './i18n.js';

/** With no limit set, the server sends a very high number: showing it would look like a real limit. */
const NO_LIMIT = 10_000;

export function runsToday({ todayCount = 0, maxPerDay } = {}) {
  const n = Number(todayCount).toLocaleString(getLocale());
  if (maxPerDay < NO_LIMIT) return tr('{today} of {max} runs today', { today: n, max: maxPerDay });
  return todayCount === 1 ? tr('1 run started today.') : tr('{n} runs started today.', { n });
}
