import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Figures, Kpi } from '../components/charts.jsx';
import { Panel, num, tone } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { Ago, filled, PageHeader } from '../components/ui.jsx';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { t as tr } from '../i18n.js';

const landedIn = (n, period) => (n === 0 ? tr('{period}: no change landed.', { period }) : n === 1 ? tr('{period}: 1 change landed.', { period }) : tr('{period}: {n} changes landed.', { period, n: num(n) }));

export default function Digest() {
  const [today, setToday] = useState(true);
  const [period] = usePeriod();
  const res = useResource(`digest:${today ? 24 : period.key}`, () => api.digest(today ? { hours: 24 } : period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Digest')} subtitle={tr('What landed in a period, in plain language.')}><Period today={today} onToday={setToday} compared /></PageHeader>
      <Resource {...res} shape="page" rows={5} isEmpty={(d) => !d?.counts}>
        {(d) => <InShort d={d} period={today ? tr('Last 24 hours') : period.name} />}
      </Resource>
    </div>
  );
}

function InShort({ d, period }) {
  const c = d.counts;
  const was = d.before?.total ? d.before : null;
  const landed = d.highlights || [];
  const cves = d.dependencies?.totals;
  const blocked = d.gate?.vetoes || 0;
  return (
    <>
      <section className="card-main p-4" aria-label={tr('In short')}>
        <p className="text-lead font-medium text-white">{landedIn(c.committed, period)}</p>
        <p className="mt-1 text-body text-slate-400">
          {c.total === 0 ? tr('No run was started.') : c.total === 1 ? tr('1 run was started.') : tr('{n} runs were started.', { n: num(c.total) })}{' '}
          {d.totals?.files > 0 && (d.totals.files === 1 ? tr('1 file was changed.') : tr('{n} files were changed.', { n: num(d.totals.files) }))}
        </p>
        <p className="mt-2 text-note text-slate-500">{filled(tr('Updated {when}'), { when: <Ago ts={d.generatedAt} /> })}</p>
      </section>

      {c.total > 0 && (
        <Figures>
          <Kpi about="kept-share" label={tr('Runs that kept their changes')} value={num(d.landRate)} unit="%" accent="good" icon="check" change={was && { now: d.landRate, before: was.landRate, better: 'up', points: true, format: (v) => `${num(v)}%` }} />
          <Kpi about="score-landed" label={tr('Average score')} value={d.avgScore ?? '—'} unit={d.avgScore == null ? null : '/ 100'} sub={d.avgScore == null ? tr('no change has a score') : tr('of the changes that landed')} accent={tone(d.avgScore)} icon="target" change={was && { now: d.avgScore, before: was.avgScore, better: 'up', points: true }} />
          <Kpi about="undone-runs" label={tr('Undone')} value={num(c.blocked)} sub={tr('the checks did not accept them')} accent={c.blocked ? 'warn' : 'slate'} icon="undo" change={was && { now: c.blocked, before: was.blocked, better: 'down' }} />
          <Kpi about="early-runs" label={tr('Ended early')} value={num(c.interrupted + c.errored)} sub={tr('interrupted, or stopped by an error')} accent={c.errored ? 'bad' : 'slate'} icon="alert" change={was && { now: c.interrupted + c.errored, before: was.early, better: 'down' }} />
        </Figures>
      )}

      <Panel title={tr('What landed')}>
        {landed.length ? (
          <ul className="divide-y divide-ink-800">
            {landed.map((h) => (
              <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-body">
                <span className="min-w-0 flex-1 basis-56 break-words text-slate-200">{h.title}</span>
                {h.files > 0 && <span className="text-slate-500">{h.files === 1 ? tr('1 file') : tr('{n} files', { n: num(h.files) })}</span>}
                {h.score != null && <span className="text-slate-400">{tr('score {n}', { n: h.score })}</span>}
                <span className="font-mono text-note text-slate-500">{h.sha || `#${h.id}`}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-body text-slate-500">{tr('Nothing yet. Choose a longer period, or look at the runs that ended badly on the Runs page.')}</p>}
        {c.committed > landed.length && landed.length > 0 && <p className="mt-2 text-note text-slate-500">{tr('These are the last {n}. The others are on the Runs page.', { n: landed.length })}</p>}
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title={tr('Codebase health')} note={tr('now')}>
          {d.health
            ? <p className="text-body text-slate-400"><span className="text-figure font-semibold tabular-nums text-white">{d.health.score}</span> {tr('out of 100')}</p>
            : <p className="text-body text-slate-500">{tr('Not measured yet.')}</p>}
        </Panel>
        <Panel title={tr('Security')} note={tr('now')}>
          <div className="space-y-1 text-body text-slate-400">
            {/* The server counts these over the days its managers judge, whatever the period of the page. */}
            {blocked > 0 && <p>{blocked === 1 ? tr('1 unsafe change was stopped in the last {days} days.', { days: d.gate?.days ?? 14 }) : tr('{n} unsafe changes were stopped in the last {days} days.', { n: num(blocked), days: d.gate?.days ?? 14 })}</p>}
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
