import Switch from './Switch.jsx';
import { t as tr } from '../../i18n.js';

const BAR = {
  ux: 'bg-violet-500', frontend: 'bg-sky-500', backend: 'bg-emerald-500', architecture: 'bg-teal-500',
  security: 'bg-rose-500', performance: 'bg-amber-500', tests: 'bg-slate-500', docs: 'bg-slate-600', infra: 'bg-indigo-500',
};
const bar = (k) => BAR[k] || 'bg-slate-500';

const PRESETS = [
  { label: 'Balanced', focus: { ux: 20, frontend: 20, backend: 20, architecture: 15, security: 10, performance: 5, tests: 5, docs: 3, infra: 2 }, caps: { tests: 25, docs: 15 } },
  { label: 'What people see', focus: { ux: 35, frontend: 25, backend: 20, architecture: 10, security: 5, performance: 3, tests: 2, docs: 0, infra: 0 }, caps: { tests: 15 } },
  { label: 'Structure and logic', focus: { architecture: 30, backend: 30, performance: 15, security: 10, frontend: 5, ux: 5, tests: 5, docs: 0, infra: 0 }, caps: { tests: 20 } },
  { label: 'Security and sturdiness', focus: { security: 35, backend: 20, performance: 15, architecture: 10, tests: 10, infra: 10, ux: 0, frontend: 0, docs: 0 }, caps: { tests: 30 } },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, Number(v) || min));

/** How the work is shared among the themes: what is wanted, and what has really been done so far. */
export default function ScopeMix({ form, themes, actual, onChange }) {
  const keys = Object.keys(themes);
  const weight = (k) => (form.exclude.includes(k) ? 0 : Number(form.focus[k]) || 0);
  const total = keys.reduce((sum, k) => sum + weight(k), 0) || 1;
  const pct = (k) => Math.round((weight(k) / total) * 100);

  const setCap = (k, v) => {
    const { [k]: _old, ...caps } = form.caps;
    onChange({ caps: v === '' ? caps : { ...caps, [k]: clamp(v, 1, 100) } });
  };
  const include = (k, on) => onChange({ exclude: on ? form.exclude.filter((x) => x !== k) : [...form.exclude, k] });

  return (
    <section className="card">
      <div className="px-4 py-3">
        <h3 className="text-[13px] font-medium text-slate-200">{tr('How the work is shared')}</h3>
        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('Give more weight to what matters more. The limit is the largest share a theme can take in one run.')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500">
          {tr('Start from:')}
          {PRESETS.map((p) => <button key={p.label} type="button" className="btn-ghost" onClick={() => onChange({ focus: { ...form.focus, ...p.focus }, caps: p.caps, exclude: [] })}>{tr(p.label)}</button>)}
        </div>
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-ink-800" aria-hidden="true">
          {keys.map((k) => pct(k) > 0 && <div key={k} className={bar(k)} style={{ width: `${pct(k)}%` }} />)}
        </div>
      </div>

      <ul className="divide-y divide-ink-800 border-t border-ink-800">
        {keys.map((k) => {
          const name = tr(themes[k].label);
          const on = !form.exclude.includes(k);
          return (
            <li key={k} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-[12px] ${on ? '' : 'opacity-60'}`}>
              <Switch checked={on} onChange={(v) => include(k, v)} label={tr('Work on this: {theme}', { theme: name })} />
              <div className="min-w-0 flex-1 basis-48">
                <h4 className="flex items-center gap-2 text-[12px] font-medium text-slate-200"><span className={`h-2 w-2 shrink-0 rounded-full ${bar(k)}`} />{name}</h4>
                {themes[k].hint && <p className="text-[11px] text-slate-500">{tr(themes[k].hint)}</p>}
              </div>
              <input type="range" min="0" max="50" value={form.focus[k] ?? 0} disabled={!on} onChange={(e) => onChange({ focus: { ...form.focus, [k]: Number(e.target.value) } })} className="w-24 accent-brand sm:w-28" aria-label={tr('Weight: {theme}', { theme: name })} />
              <span className="w-16 tabular-nums text-slate-300">
                {pct(k)}%
                {actual && <span className="block text-[11px] text-slate-500">{tr('so far {n}%', { n: actual[k] ?? 0 })}</span>}
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                {tr('Limit %')}
                <input type="number" min="1" max="100" placeholder="—" disabled={!on} value={form.caps[k] ?? ''} onChange={(e) => setCap(k, e.target.value)} className="input w-16 py-1 text-[12px]" aria-label={tr('Limit in percent: {theme}', { theme: name })} />
              </label>
            </li>
          );
        })}
      </ul>
      {actual && <p className="border-t border-ink-800 px-4 py-2.5 text-[11px] text-slate-500">{tr('"So far" is the share of the changes already applied that went to each theme.')}</p>}
    </section>
  );
}
