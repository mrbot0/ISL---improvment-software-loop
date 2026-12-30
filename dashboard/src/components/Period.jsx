import { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { PRESETS, addDays, dayStart, dayText, lastDays, usePeriod } from './period.js';
import { t as tr } from '../i18n.js';

/**
 * The choice of the period, at the top of every page that has charts.
 * `today` adds the last 24 hours, for the pages where a day is a sensible answer. `compared` says with what.
 */
export default function Period({ today, onToday, compared }) {
  const [period, setPeriod] = usePeriod();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const own = typeof period.chosen === 'object';
  const choose = (v) => { onToday?.(false); setPeriod(v); setOpen(false); };

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const button = (on, label, press, more) => (
    <button key={label} type="button" aria-pressed={on} onClick={press} className={`rounded px-2.5 py-1 text-body transition-colors ${on ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`} {...more}>{label}</button>
  );
  return (
    <div ref={box} className="relative" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); box.current.querySelector('[aria-expanded]')?.focus(); } }}>
      <div role="group" aria-label={tr('Period')} className="flex w-fit flex-wrap rounded-lg border border-ink-700 p-0.5">
        {onToday && button(!!today, tr('Last 24 hours'), () => { onToday(true); setOpen(false); })}
        {PRESETS.map((d) => button(!today && d === period.chosen, lastDays(d), () => choose(d)))}
        {button(!today && own, !today && own ? <><Icon name="calendar" /> {period.name}</> : tr('Other dates'), () => setOpen(!open), { key: 'other', 'aria-expanded': open, 'aria-haspopup': 'dialog' })}
      </div>
      {compared && !today && <p className="mt-1 text-note text-slate-500 sm:text-right">{tr('compared with {period}', { period: period.before.name })}</p>}
      {open && <Dates period={period} onChoose={choose} />}
    </div>
  );
}

function Dates({ period, onChoose }) {
  const now = Date.now();
  const today = dayText(now);
  const [from, setFrom] = useState(dayText(period.from));
  const [to, setTo] = useState(dayText(period.end - 1));
  const id = useId();
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  const month = (back) => {
    const d = new Date(now);
    const start = new Date(d.getFullYear(), d.getMonth() - back, 1).getTime();
    return { from: dayText(start), to: back ? dayText(addDays(new Date(d.getFullYear(), d.getMonth() - back + 1, 1).getTime(), -1)) : today };
  };
  const wrong = !from || !to ? tr('Both dates are needed') : from > to ? tr('The first day comes after the last one') : from > today ? tr('The first day is still to come') : dayStart(to) - dayStart(from) > 366 * 86_400_000 ? tr('A year is the longest period') : null;
  return (
    <form
      data-not-lost
      role="dialog" aria-label={tr('Other dates')} className="absolute right-0 top-full z-30 mt-1 w-72 rounded-lg border border-ink-600 bg-ink-850 shadow-lift max-w-[calc(100vw-2rem)] space-y-3 p-3 max-sm:left-0 max-sm:right-auto"
      onSubmit={(e) => { e.preventDefault(); if (!wrong) onChoose({ from, to: to > today ? today : to }); }}
    >
      <div className="flex flex-wrap gap-2">
        <button ref={first} type="button" className="btn-ghost" onClick={() => onChoose(month(0))}>{tr('This month')}</button>
        <button type="button" className="btn-ghost" onClick={() => onChoose(month(1))}>{tr('Previous month')}</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-note text-slate-400">{tr('From')}<input type="date" className="input mt-1 w-full" value={from} max={today} onChange={(e) => setFrom(e.target.value)} aria-describedby={wrong ? id : undefined} /></label>
        <label className="text-note text-slate-400">{tr('To, included')}<input type="date" className="input mt-1 w-full" value={to} max={today} onChange={(e) => setTo(e.target.value)} aria-describedby={wrong ? id : undefined} /></label>
      </div>
      {wrong && <p id={id} role="alert" className="text-note text-bad">{wrong}</p>}
      <button type="submit" className="btn-primary w-full" disabled={!!wrong}>{tr('Show')}</button>
    </form>
  );
}
