import { usePref } from '../../prefs.js';
import { t as tr } from '../../i18n.js';
import { KIND } from './noticeTarget.js';

const NONE = { kinds: [], from: null, to: null };
export const useQuiet = () => usePref('quiet', NONE);

/** Which notifications this person wants to be told about, and when. The others stay in the list: nothing is lost. */
export default function NoticeChoice() {
  const [quiet, setQuiet] = useQuiet();
  const muted = quiet.kinds || [];
  const flip = (kind) => setQuiet({ ...quiet, kinds: muted.includes(kind) ? muted.filter((k) => k !== kind) : [...muted, kind] });
  const hour = (name, value) => setQuiet({ ...quiet, [name]: value || null });
  const silent = quiet.from && quiet.to;
  return (
    <details className="card text-[12px]">
      <summary className="cursor-pointer px-4 py-2.5 text-slate-300">
        {tr('What to tell you, and when')}
        <span className="ml-2 text-slate-500">
          {[muted.length ? (muted.length === 1 ? tr('1 kind left out') : tr('{n} kinds left out', { n: muted.length })) : null, silent ? tr('silence from {from} to {to}', { from: quiet.from, to: quiet.to }) : null].filter(Boolean).join(' · ') || tr('everything, at any time')}
        </span>
      </summary>
      <div className="space-y-4 border-t border-ink-800 px-4 py-3">
        <fieldset>
          <legend className="mb-1.5 text-slate-300">{tr('Tell me about')}</legend>
          <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {Object.entries(KIND).map(([kind, k]) => (
              <label key={kind} className="flex cursor-pointer items-center gap-2 text-slate-400">
                <input type="checkbox" className="accent-brand" checked={!muted.includes(kind)} onChange={() => flip(kind)} /> {tr(k.label)}
              </label>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">{tr('What you leave out stays in this list, but it does not light up the bell.')}</p>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-slate-300">{tr('Hours of silence')}</legend>
          <div className="flex flex-wrap items-center gap-2 text-slate-400">
            <label className="flex items-center gap-2">{tr('from')} <input type="time" className="input w-auto" value={quiet.from || ''} onChange={(e) => hour('from', e.target.value)} /></label>
            <label className="flex items-center gap-2">{tr('to')} <input type="time" className="input w-auto" value={quiet.to || ''} onChange={(e) => hour('to', e.target.value)} /></label>
            {silent && <button type="button" className="btn-ghost" onClick={() => setQuiet({ ...quiet, from: null, to: null })}>{tr('No silence')}</button>}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">{tr('In these hours no message pops up. You find everything here afterwards.')}</p>
        </fieldset>
      </div>
    </details>
  );
}

/** Equal notifications as one with a number: the newest speaks for the others. The list comes newest first. */
export function grouped(list) {
  const by = new Map();
  for (const n of list) {
    const key = `${n.kind}|${n.severity}|${n.title}|${n.body || ''}|${n.link || ''}`;
    const g = by.get(key);
    if (g) { g.count += 1; g.first = n.ts; g.ids.push(n.id); } else by.set(key, { ...n, count: 1, first: n.ts, ids: [n.id] });
  }
  return [...by.values()];
}
