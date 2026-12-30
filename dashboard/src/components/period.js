import { usePref } from '../prefs.js';
import { t as tr } from '../i18n.js';
import { when } from './metrics/parts.jsx';

/** The stretch of time the charts look at: one choice for all of them, kept with the person. */
export const PRESETS = [7, 30, 90];
export const DAY = 86_400_000;

// A day is the one of the person who looks: it begins at their midnight, and once a year it lasts 23 or 25 hours.
const pad = (n) => String(n).padStart(2, '0');
export const dayText = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const dayStart = (text) => { const [y, m, d] = String(text).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
export const addDays = (ts, n) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
export const lastDays = (days) => tr('Last {n} days', { n: days });

const shortDay = (ts, year) => when(ts, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
/** "1 – 30 Nov 2026", from the first moment to the one after the last. The year is said once, and only when it is not this one. */
export function stretch(from, to) {
  const last = to - 1;
  const year = new Date(last).getFullYear() !== new Date().getFullYear() || new Date(from).getFullYear() !== new Date(last).getFullYear();
  return dayText(from) === dayText(last) ? shortDay(from, year) : `${shortDay(from, year)} – ${shortDay(last, year)}`;
}

/** What was chosen, as two moments. The last days end with today, which is not over: so does the period they are compared with. */
export function periodOf(chosen, now = Date.now()) {
  const today = dayStart(dayText(now));
  const own = chosen?.from && chosen?.to ? chosen : null;
  const days = own ? null : PRESETS.includes(chosen) ? chosen : 30;
  const from = own ? dayStart(own.from) : addDays(today, 1 - days);
  const to = own ? addDays(dayStart(own.to), 1) : addDays(today, 1);
  const end = Math.min(to, now);
  return {
    chosen: own ?? days, from, to, end, days: Math.max(1, Math.round((to - from) / DAY)),
    key: `${dayText(from)}..${dayText(to - 1)}`,
    query: { from, to },
    name: own ? stretch(from, to) : lastDays(days), dates: stretch(from, to),
    before: { from: from - (end - from), to: from, name: stretch(from - (end - from), from) },
  };
}

/** `[the period, how to change it]`. The key is the same for the whole day, so an answer is not asked again at every drawing. */
export function usePeriod() {
  const [chosen, setChosen] = usePref('period', 30);
  return [periodOf(chosen), setChosen];
}
