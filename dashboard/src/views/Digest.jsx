import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Kpi } from '../components/charts.jsx';
import { Panel, num, tone } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const WINDOWS = [
  { hours: 24, label: 'Last 24 hours', none: 'No change landed in the last 24 hours.', one: '1 change landed in the last 24 hours.', many: '{n} changes landed in the last 24 hours.' },
  { hours: 168, label: 'Last 7 days', none: 'No change landed in the last 7 days.', one: '1 change landed in the last 7 days.', many: '{n} changes landed in the last 7 days.' },
  { hours: 720, label: 'Last 30 days', none: 'No change landed in the last 30 days.', one: '1 change landed in the last 30 days.', many: '{n} changes landed in the last 30 days.' },
];

/** What came out of a period, for who was not looking. Every figure is recorded, none is an estimate. */
export default function Digest() {
  const [hours, setHours] = useState(24);
  const period = WINDOWS.find((w) => w.hours === hours);
  const res = useResource(`digest:${hours}`, () => api.digest(hours), { interval: SAFETY_NET_MS });
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Digest')} subtitle={tr('What landed in a period, in plain language.')}>
        <div role="group" aria-label={tr('Period')} className="flex flex-wrap rounded-lg border border-ink-700 p-0.5">
          {WINDOWS.map((w) => (
            <button key={w.hours} type="button" aria-pressed={hours === w.hours} onClick={() => setHours(w.hours)} className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${hours === w.hours ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{tr(w.label)}</button>
          ))}
        </div>
      </PageHeader>
      <Resource {...res} rows={5} isEmpty={(d) => !d?.counts}>
        {(d) => <Period d={d} period={period} />}
      </Resource>
    </div>
  );
}

function Period({ d, period }) {
  const c = d.counts;
  const landed = d.highlights || [];
  const cves = d.dependencies?.totals;
  const blocked = d.gate?.vetoes || 0;
  return (
    <>
      <section className="card p-4" aria-label={tr('In short')}>
        <p className="text-[14px] font-medium text-white">{c.committed === 0 ? tr(period.none) : c.committed === 1 ? tr(period.one) : tr(period.many, { n: num(c.committed) })}</p>
        <p className="mt-1 text-[12px] text-slate-400">
          {c.total === 0 ? tr('No run was started.') : c.total === 1 ? tr('1 run was started.') : tr('{n} runs were started.', { n: num(c.total) })}{' '}
          {d.totals?.files > 0 && (d.totals.files === 1 ? tr('1 file was changed.') : tr('{n} files were changed.', { n: num(d.totals.files) }))}
        </p>
        <p className="mt-2 text-[11px] text-slate-500">{tr('Updated {when}', { when: ago(d.generatedAt) })}</p>
      </section>

      {c.total > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label={tr('Runs that kept their changes')} value={`${num(d.landRate)}%`} accent="emerald" icon="check" />
          <Kpi label={tr('Average score')} value={d.avgScore ?? '—'} sub={d.avgScore == null ? tr('no change has a score') : tr('of the changes that landed')} accent={tone(d.avgScore)} icon="target" />
          <Kpi label={tr('Undone')} value={num(c.blocked)} sub={tr('the checks did not accept them')} accent={c.blocked ? 'amber' : 'slate'} icon="undo" />
          <Kpi label={tr('Ended early')} value={num(c.interrupted + c.errored)} sub={tr('interrupted, or stopped by an error')} accent={c.errored ? 'rose' : 'slate'} icon="alert" />
        </div>
      )}

      <Panel title={tr('What landed')}>
        {landed.length ? (
          <ul className="divide-y divide-ink-800">
            {landed.map((h) => (
              <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-[12px]">
                <span className="min-w-0 flex-1 basis-56 break-words text-slate-200">{h.title}</span>
                {h.files > 0 && <span className="text-slate-500">{h.files === 1 ? tr('1 file') : tr('{n} files', { n: num(h.files) })}</span>}
                {h.score != null && <span className="text-slate-400">{tr('score {n}', { n: h.score })}</span>}
                <span className="font-mono text-[11px] text-slate-500">{h.sha || `#${h.id}`}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-[12px] text-slate-500">{tr('Nothing yet. Choose a longer period, or look at the runs that ended badly on the Runs page.')}</p>}
        {c.committed > landed.length && landed.length > 0 && <p className="mt-2 text-[11px] text-slate-500">{tr('These are the last {n}. The others are on the Runs page.', { n: landed.length })}</p>}
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title={tr('Codebase health')} note={tr('now')}>
          {d.health
            ? <p className="text-[12px] text-slate-400"><span className="text-2xl font-semibold tabular-nums text-white">{d.health.score}</span> {tr('out of 100')}</p>
            : <p className="text-[12px] text-slate-500">{tr('Not measured yet.')}</p>}
        </Panel>
        <Panel title={tr('Security')} note={tr('now')}>
          <div className="space-y-1 text-[12px] text-slate-400">
            {/* The server counts these from its own start, not from the start of the period. */}
            {blocked > 0 && <p>{blocked === 1 ? tr('1 unsafe change was stopped since ISL was started.') : tr('{n} unsafe changes were stopped since ISL was started.', { n: num(blocked) })}</p>}
            <p>{!cves
              ? tr('The dependencies have never been checked for vulnerabilities.')
              : cves.total === 0 ? tr('No known vulnerability in the dependencies.')
                : tr('Known vulnerabilities in the dependencies: {n} (critical: {critical}, high: {high}).', { n: num(cves.total), critical: num(cves.critical), high: num(cves.high) })}</p>
          </div>
        </Panel>
      </div>
    </>
  );
}
