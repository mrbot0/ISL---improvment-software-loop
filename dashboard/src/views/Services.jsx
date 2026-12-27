import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { Resource } from '../components/Resource.jsx';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { CardHead, Empty, PageHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Contracts from '../components/project/Contracts.jsx';
import Graph from '../components/project/Graph.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const SEVERITY = {
  critical: { pill: 'bg-rose-500/15 text-rose-300', label: 'urgent' },
  high: { pill: 'bg-amber-500/15 text-amber-300', label: 'soon' },
  medium: { pill: 'bg-slate-500/15 text-slate-300', label: 'when you can' },
};
const RANK = { critical: 0, high: 1, medium: 2 };

const STATE = {
  implemented: { pill: 'bg-emerald-500/15 text-emerald-300', label: 'has code' },
  scaffold: { pill: 'bg-rose-500/15 text-rose-300', label: 'set up, but no code found' },
  empty: { pill: 'bg-rose-500/15 text-rose-300', label: 'no code found' },
};

const KIND = {
  no_timeout: 'Can wait for ever',
  unsafe_retry: 'Can do the same thing twice',
  swallowed_error: 'Hides an error',
  error_as_success: 'Says it worked when it did not',
  not_implemented: 'No code found',
};

const toneOf = (health) => (health >= 70 ? 'text-emerald-300' : health >= 40 ? 'text-amber-300' : 'text-rose-300');

/**
 * The services of the repository and how well they hold together. A folder with no code in it is shown as
 * a hole, not as a service without problems, and one the checks cannot read has no score.
 */
export default function Services({ managers }) {
  const res = useResource('services', api.services, { interval: SAFETY_NET_MS });
  const [chosen, setChosen] = useState(null);
  const brief = (managers?.briefs || []).find((b) => b.name === 'Services');

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Services')} subtitle={tr('The parts of the project that run on their own, and what can go wrong where they meet.')} />
      <Resource
        {...res}
        rows={5}
        isEmpty={(d) => !d?.services?.length}
        emptyIcon="link"
        emptyTitle={tr('No separate services')}
        emptyHint={tr('ISL looks for them in a folder named services. Many projects do not have one, and that is fine.')}
      >
        {({ services, totals, health, contracts }) => {
          const selected = services.find((s) => s.name === chosen);
          return (
            <>
              <section className="card p-4">
                <dl className="flex flex-wrap gap-x-8 gap-y-3">
                  <Figure label={tr('How well they hold together')} value={health ?? '—'} of={health == null ? undefined : 100} tone={health == null ? undefined : toneOf(health)} />
                  <Figure label={tr('Services')} value={totals.services} />
                  <Figure label={tr('No code found')} value={totals.scaffolds} tone={totals.scaffolds ? 'text-rose-300' : undefined} />
                  <Figure label={tr('Weak points')} value={totals.findings} tone={totals.findings ? 'text-amber-300' : undefined} />
                </dl>
                {brief?.headline && <p className={`mt-3 text-[12px] leading-relaxed ${brief.status === 'alert' ? 'text-rose-300' : 'text-slate-400'}`}>{say(brief.headline)}</p>}
                {brief?.recommendations?.length > 0 && (
                  <ul className="mt-1 space-y-1 text-[12px] text-slate-400">
                    {brief.recommendations.map((r, i) => <li key={i} className="flex gap-1.5"><span className="text-slate-500"><Icon name="bulb" /></span>{say(r)}</li>)}
                  </ul>
                )}
              </section>

              <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <section className="card">
                  <CardHead title={tr('In the repository')} level={3} />
                  <ul className="space-y-1.5 p-2">
                    {services.map((s) => <li key={s.name}><Service s={s} active={s.name === chosen} onClick={() => setChosen(s.name === chosen ? null : s.name)} /></li>)}
                  </ul>
                </section>
                <section className="card">
                  <CardHead title={selected ? tr('Weak points of {name}', { name: selected.name }) : tr('Weak points')} level={3}>
                    {selected && <button type="button" onClick={() => setChosen(null)} className="btn-ghost">{tr('Show all')}</button>}
                  </CardHead>
                  <WeakPoints services={selected ? [selected] : services} />
                </section>
              </div>
              <Contracts contracts={contracts} />
            </>
          );
        }}
      </Resource>
      <Graph />
    </div>
  );
}

function Service({ s, active, onClick }) {
  const state = STATE[s.state] || STATE.empty;
  const unread = s.health == null;
  const facts = [
    s.state === 'implemented' && s.language,
    unread && tr('its code was not checked'),
    s.files === 1 ? tr('1 file') : s.files > 1 && tr('{n} files', { n: s.files }),
    s.findings.length === 1 ? tr('1 weak point') : s.findings.length > 1 && tr('{n} weak points', { n: s.findings.length }),
  ].filter(Boolean);
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${active ? 'border-brand/50 bg-brand/5' : 'border-ink-700/60 hover:bg-ink-800/60'}`}>
      <span className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all text-[13px] font-medium text-slate-200">{s.name}</span>
        <span className={`pill ${state.pill}`}>{tr(state.label)}</span>
        {!unread && <span className={`ml-auto text-[12px] tabular-nums ${toneOf(s.health)}`}>{s.health}</span>}
      </span>
      <span className="mt-0.5 block text-[11px] text-slate-500">{facts.join(' · ')}</span>
      {s.dependsOn.length > 0 && <span className="mt-0.5 block break-words text-[11px] text-slate-500">{tr('Calls: {names}', { names: s.dependsOn.join(', ') })}</span>}
    </button>
  );
}

function WeakPoints({ services }) {
  const rows = services.flatMap((s) => s.findings.map((f) => ({ ...f, service: s.name })))
    .sort((a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3));
  if (!rows.length && services.every((s) => s.health == null)) return <Empty icon="search" title={tr('Nothing was checked here')} hint={tr('These checks read JavaScript and TypeScript only. A service in another language is listed, not judged.')} />;
  if (!rows.length) return <Empty icon="check" title={tr('No weak points found')} hint={tr('ISL looked for calls that can wait for ever, actions that can happen twice and hidden errors. It reads JavaScript and TypeScript only, and runs nothing.')} />;
  return (
    <ul className="divide-y divide-ink-800">
      {rows.map((f, i) => {
        const severity = SEVERITY[f.severity] || SEVERITY.medium;
        return (
          <li key={i} className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`pill ${severity.pill}`}>{tr(severity.label)}</span>
              <h4 className="text-[13px] font-medium text-slate-200">{KIND[f.kind] ? tr(KIND[f.kind]) : f.kind}</h4>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-400">{say(f.detail)}</p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{f.file}{f.line ? `:${f.line}` : ''}</p>
          </li>
        );
      })}
    </ul>
  );
}

const Figure = ({ label, value, of, tone = 'text-slate-200' }) => (
  <div>
    <dt className="stat-label">{label}</dt>
    <dd className={`stat mt-1 ${tone}`}>{value}{of && <span className="text-sm text-slate-500">/{of}</span>}</dd>
  </div>
);
