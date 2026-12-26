import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Kpi } from '../components/charts.jsx';
import { Panel, num, tone } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { PageHeader, ago } from '../components/ui.jsx';
import Period, { usePeriod } from '../components/Period.jsx';
import { t as tr } from '../i18n.js';

const landedIn = (n, days) => (days == null
  ? (n === 0 ? tr('No change landed in the last 24 hours.') : n === 1 ? tr('1 change landed in the last 24 hours.') : tr('{n} changes landed in the last 24 hours.', { n: num(n) }))
  : (n === 0 ? tr('No change landed in the last {days} days.', { days }) : n === 1 ? tr('1 change landed in the last {days} days.', { days }) : tr('{n} changes landed in the last {days} days.', { n: num(n), days })));

export default function Digest() {
  const [today, setToday] = useState(true);
  const [days] = usePeriod();
  const hours = today ? 24 : days * 24;
  const res = useResource(`digest:${hours}`, () => api.digest(hours), { interval: SAFETY_NET_MS });
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Digest')} subtitle={tr('What landed in a period, in plain language.')}><Period today={today} onToday={setToday} /></PageHeader>
      <Resource {...res} rows={5} isEmpty={(d) => !d?.counts}>
        {(d) => <InShort d={d} days={today ? null : days} />}
      </Resource>
    </div>
  );
}

function InShort({ d, days }) {
  const c = d.counts;
  const landed = d.highlights || [];
  const cves = d.dependencies?.totals;
  const blocked = d.gate?.vetoes || 0;
  return (
    <>
      <section className="card p-4" aria-label={tr('In short')}>
        <p className="text-[14px] font-medium text-white">{landedIn(c.committed, days)}</p>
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
