import { usePref } from '../prefs.js';
import { t as tr } from '../i18n.js';

export const PERIODS = [7, 30, 90];
export const DAY = 86_400_000;

/** How far back the charts look: one choice for all of them, kept with the person. */
export const usePeriod = () => usePref('period', 30);

export const lastDays = (days) => tr('Last {n} days', { n: days });

/** `today` adds the last 24 hours, for the pages where a day is a sensible answer. */
export default function Period({ today, onToday }) {
  const [days, setDays] = usePeriod();
  const button = (on, label, press) => (
    <button key={label} type="button" aria-pressed={on} onClick={press} className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${on ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
  );
  return (
    <div role="group" aria-label={tr('Period')} className="flex flex-wrap rounded-lg border border-ink-700 p-0.5">
      {onToday && button(!!today, tr('Last 24 hours'), () => onToday(true))}
      {PERIODS.map((d) => button(!today && d === days, lastDays(d), () => { onToday?.(false); setDays(d); }))}
    </div>
  );
}
