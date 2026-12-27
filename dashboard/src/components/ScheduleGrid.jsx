import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { getLocale, t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import Icon from './Icon.jsx';
import { when } from './metrics/parts.jsx';
import { Resource } from './Resource.jsx';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const DAYS = [1, 2, 3, 4, 5, 6, 0]; // Monday first; 0 is Sunday, as on the server
const hour = (h) => `${String(h).padStart(2, '0')}:00`;
// 1 January 2023 was a Sunday.
const dayName = (d, weekday = 'short') => new Date(2023, 0, 1 + d).toLocaleDateString(getLocale(), { weekday });

const TASKS = [
  { id: 'deps', label: 'Look for vulnerable dependencies' },
  { id: 'coverage', label: 'Add missing tests to the backlog' },
  { id: 'structural', label: 'Add files to split to the backlog' },
  { id: 'health', label: 'Record the health of the code' },
  { id: 'crossProject', label: 'Share what was learned between projects' },
  { id: 'embeddings', label: 'Update the search by meaning' },
];

/**
 * The same rule as `inWindow` in core/improvementWindows.js. After midnight the hours belong to the day
 * before: this is what nobody guesses from "22 to 5", and why there is a picture.
 */
export function isOpen({ enabled, startHour, endHour, days = [] }, day, h) {
  if (!enabled) return false;
  if (startHour < endHour) return days.includes(day) && h >= startHour && h < endHour;
  if (h >= startHour) return days.includes(day);
  return h < endHour && days.includes((day + 6) % 7);
}

/** When the heavier upkeep may run. Every change here is saved at once: there is nothing to confirm. */
export default function ScheduleGrid({ toast }) {
  const res = useResource('schedule', api.schedule, { interval: SAFETY_NET_MS });
  return <Resource {...res} rows={4} isEmpty={(s) => !s?.tasks}>{(s) => <Schedule s={s} toast={toast} />}</Resource>;
}

function Schedule({ s, toast }) {
  const [busy, setBusy] = useState(false);
  const now = new Date();

  const act = async (fn) => {
    setBusy(true);
    try {
      await fn();
      invalidateResource('schedule');
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const save = (patch) => act(async () => { await api.setSchedule(patch); toast?.(tr('Saved'), { type: 'success' }); });
  const runNow = () => act(async () => {
    const { ran = [] } = await api.runScheduleNow();
    const failed = ran.filter((r) => String(r.detail).startsWith('failed'));
    if (failed.length) toast?.(tr('{n} of {m} did not start: {why}', { n: failed.length, m: ran.length, why: say(failed[0].detail) }), { type: 'error' });
    else toast?.(ran.length === 1 ? tr('1 job started') : tr('{n} jobs started', { n: ran.length }), { type: ran.length ? 'success' : 'info' });
  });

  const chosen = TASKS.filter((t) => s.tasks[t.id]);
  const hours = DAYS.reduce((n, d) => n + HOURS.filter((h) => isOpen(s, d, h)).length, 0);
  const state = !s.enabled ? tr('Not in use') : s.inWindow ? tr('Open now') : s.nextWindow ? tr('Opens {when}', { when: when(s.nextWindow, { weekday: 'long', hour: '2-digit', minute: '2-digit' }) }) : tr('Closed for now');
  const clock = (name, key) => (
    <label className="flex items-center gap-2 text-[12px] text-slate-400">
      {name}
      <select value={s[key]} disabled={busy} onChange={(e) => save({ [key]: Number(e.target.value) })} className="input w-auto py-1">
        {HOURS.map((h) => <option key={h} value={h}>{hour(h)}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-slate-300">
          <input type="checkbox" className="accent-emerald-500" checked={!!s.enabled} disabled={busy} onChange={(e) => save({ enabled: e.target.checked })} />
          {tr('Use the quiet hours')}
        </label>
        <span className={`text-[12px] ${s.enabled && s.inWindow ? 'text-emerald-300' : 'text-slate-500'}`}>{state}</span>
        <div className="flex-1" />
        {clock(tr('From'), 'startHour')}
        {clock(tr('Until'), 'endHour')}
      </div>

      <div role="group" aria-label={tr('Days')} className="flex flex-wrap gap-1.5">
        {DAYS.map((d) => {
          const on = s.days.includes(d);
          // The server reads "no day" as "every day", so the last one cannot be taken away.
          const last = on && s.days.length === 1;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              aria-label={dayName(d, 'long')}
              disabled={busy || last}
              title={last ? tr('At least one day has to stay') : undefined}
              onClick={() => save({ days: on ? s.days.filter((x) => x !== d) : [...s.days, d] })}
              className={`rounded-lg border px-2.5 py-1 text-[12px] transition-colors ${on ? 'border-ink-600 bg-ink-800 font-medium text-white' : 'border-ink-700 text-slate-500 hover:text-slate-300'}`}
            >
              {dayName(d)}
            </button>
          );
        })}
      </div>

      {s.enabled && (
        <div className="overflow-x-auto">
          <div role="img" aria-label={hours === 1 ? tr('Open 1 hour a week') : tr('Open {n} hours a week', { n: hours })} className="grid min-w-[520px] gap-0.5" style={{ gridTemplateColumns: '2.5rem repeat(24, minmax(0, 1fr))' }}>
            <span />
            {HOURS.map((h) => <span key={h} className="text-[10px] text-slate-500">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
            {DAYS.map((d) => [
              <span key={d} className="text-[11px] text-slate-500">{dayName(d)}</span>,
              ...HOURS.map((h) => <span key={`${d}-${h}`} className={`h-4 rounded-sm ${isOpen(s, d, h) ? 'bg-emerald-500/60' : 'bg-ink-800'} ${d === now.getDay() && h === now.getHours() ? 'ring-1 ring-sky-400' : ''}`} />),
            ])}
          </div>
          {s.startHour >= s.endHour && <p className="mt-2 text-[11px] text-slate-500">{tr('The hours after midnight belong to the day before.')}</p>}
        </div>
      )}

      <fieldset className="space-y-1" disabled={busy}>
        <legend className="mb-1 text-[12px] font-medium text-slate-300">{tr('What to do, once a day each')}</legend>
        {TASKS.map((t) => {
          const last = s.lastRuns?.[t.id]?.split('-').map(Number);
          return (
            <label key={t.id} className="flex cursor-pointer flex-wrap items-center gap-x-2 text-[12px] text-slate-300">
              <input type="checkbox" className="accent-emerald-500" checked={!!s.tasks[t.id]} onChange={(e) => save({ tasks: { [t.id]: e.target.checked } })} />
              <span className="min-w-0 flex-1">{tr(t.label)}</span>
              <span className="text-[11px] text-slate-500">{last ? tr('last time {when}', { when: when(new Date(last[0], last[1] - 1, last[2]), { dateStyle: 'medium' }) }) : tr('never done')}</span>
            </label>
          );
        })}
      </fieldset>
      <button type="button" className="btn-ghost" disabled={busy || !chosen.length} onClick={runNow}><Icon name="play" /> {tr('Do them all now')}</button>
      {!chosen.length && <p className="text-[12px] text-amber-300">{tr('Nothing is selected, so nothing happens in the quiet hours.')}</p>}
    </div>
  );
}
