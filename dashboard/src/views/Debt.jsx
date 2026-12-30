import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, BarChart, Figures, Kpi } from '../components/charts.jsx';
import Icon from '../components/Icon.jsx';
import { openRunsOf, useMoments } from '../components/charts/moments.js';
import { Panel, TONE_PILL, num, when } from '../components/metrics/parts.jsx';
import { LETTER, cash, time } from '../components/metrics/worth.js';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { Resource } from '../components/Resource.jsx';
import { useAction } from '../components/rules/hooks.js';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const KINDS = {
  tangled: ['Functions with too many branches', '{name}: about {n} branches'],
  long: ['Functions that are too long', '{name}: {n} lines'],
  bigFile: ['Files that are too big', '{n} lines in one file'],
  todo: ['Notes of things to do', '{name}: {n} notes of things to do'],
  practice: ['Good practices not followed', '{n} good practices not followed'],
  untested: ['Lines no test reaches', '{n} lines no test reaches'],
  vulnerability: ['Libraries with known weaknesses', '{n} libraries with known weaknesses'],
};
const MISSING = {
  tangled: 'The functions of the project were not listed yet: ISL does it at the first run.',
  practice: 'The good practices were never checked.',
  untested: 'The tests were never measured, so the lines they do not reach are not counted.',
  vulnerability: 'The libraries were not checked since ISL started.',
};
const day = (ts) => when(ts, { dateStyle: 'medium' });

/** What it would take to put right what is already known to be wrong, in hours and money, part by part. */
export default function Debt({ toast }) {
  const [period] = usePeriod();
  const res = useResource(`debt:${period.key}`, () => api.debt(period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Technical debt')} subtitle={tr('How long it would take to put right what the checks have found, and where it is worth starting.')}><Period /></PageHeader>
      <Resource {...res} shape="page" rows={5} isEmpty={(d) => !d?.lines} emptyIcon="health" emptyTitle={tr('There is no code to look at')} emptyHint={tr('Open a project with some code in it.')}>
        {(d) => <Owed d={d} period={period} toast={toast} />}
      </Resource>
    </div>
  );
}

function Owed({ d, period, toast }) {
  const moments = useMoments(period);
  const [accent, share] = LETTER[d.letter] ?? ['slate', ''];
  const trend = d.trend.map((t) => ({ ...t, hours: t.minutes / 60 }));
  return (
    <>
      <Figures>
        <Kpi about="debt-time" label={tr('Time to put it right')} value={time(d.minutes)} icon="clock" change={trend.length > 1 ? { now: d.minutes, before: trend[0].minutes, better: 'down', format: time } : null} />
        <Kpi about="debt-money" label={tr('In money')} value={cash(d.money, d.currency)} sub={tr('at {money} an hour', { money: cash(d.hourly, d.currency) })} icon="cost" />
        <Kpi about="debt-letter" label={tr('Compared with the code')} value={d.letter ?? '—'} sub={share ? tr(share) : tr('too little was measured to say')} accent={accent} icon="health" />
        <Kpi about="lines" label={tr('Lines of code')} value={num(d.lines)} sub={tr('tests not counted')} icon="book" />
      </Figures>
      {d.unknown.length > 0 && (
        <ul className="space-y-1 text-body text-warn">{d.unknown.map((k) => <li key={k}>{tr(MISSING[k])}</li>)}</ul>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="flex flex-col" title={tr('What it is made of')}>
          <BarChart tall label={tr('What it is made of')} format={time} rows={Object.entries(d.kinds).sort((a, b) => b[1] - a[1]).map(([k, m]) => ({ label: tr(KINDS[k][0]), value: m, accent: 'warn' }))} />
        </Panel>
        <Panel title={tr('How it moved')}>
          {trend.length > 1
            ? <AreaChart label={tr('Hours of technical debt over time')} data={trend} series={[{ key: 'hours', accent: 'info', label: tr('Hours') }]} at={(x) => day(x.ts)} span={{ from: period.from, to: period.end }} marks={moments} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />
            : <p className="text-body text-slate-500">{tr('The line appears after the second measurement. ISL takes one after each run that changes the code.')}</p>}
        </Panel>
      </div>
      <Panel title={tr('Part by part')} note={tr('the heaviest first')}>
        {d.areas.length === 0
          ? <p className="text-body text-slate-400">{tr('Nothing to put right was found.')}</p>
          : <ul className="divide-y divide-ink-800">{d.areas.map((a, i) => <Area key={a.area} a={a} currency={d.currency} first={i === 0} toast={toast} />)}</ul>}
      </Panel>
      <Rule d={d} />
    </>
  );
}

function Area({ a, currency, first, toast }) {
  const [busy, act] = useAction(toast);
  const add = async () => {
    const r = await act(() => api.debtToBacklog(a.area));
    if (!r) return;
    toast?.(r.added === 0 ? tr('Nothing to add: they are in the backlog already') : r.added === 1 ? tr('1 task added to the backlog') : tr('{n} tasks added to the backlog', { n: r.added }), { type: r.added ? 'success' : 'info' });
    invalidateResource('backlog');
  };
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <details open={first}>
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-lead">
          {a.letter && <span className={`rounded px-1.5 py-0.5 text-note font-semibold ${TONE_PILL[LETTER[a.letter][0]]}`} title={tr(LETTER[a.letter][1])}>{a.letter}</span>}
          <span className="min-w-0 flex-1 truncate font-medium text-slate-200">{a.area === 'project' ? tr('The whole project') : a.area}</span>
          <span className="tabular-nums text-slate-300">{time(a.minutes)}</span>
          <span className="w-24 text-right tabular-nums text-slate-500">{cash(a.money, currency)}</span>
        </summary>
        <div className="mt-2 space-y-3 pl-1">
          <p className="text-body text-slate-400">{Object.entries(a.kinds).sort((x, y) => y[1] - x[1]).map(([k, m]) => `${tr(KINDS[k][0])}: ${time(m)}`).join(' · ')}</p>
          {a.files.length > 0 && (
            <>
              <ul className="space-y-2">
                {a.files.map((f) => (
                  <li key={f.file} className="text-body">
                    <div className="flex gap-3"><span className="min-w-0 flex-1 break-all font-mono text-slate-300">{f.file}</span><span className="tabular-nums text-slate-400">{time(f.minutes)}</span></div>
                    <div className="text-slate-500">{f.why.map((w) => tr(KINDS[w.kind][1], { name: w.name, n: num(w.n) })).join(' · ')}</div>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-ghost" disabled={busy} onClick={add}><Icon name="plus" /> {tr('Put the three heaviest files in the backlog')}</button>
            </>
          )}
        </div>
      </details>
    </li>
  );
}

/** The times are a convention. They are written here, so nobody takes them for a measure. */
function Rule({ d }) {
  const r = d.rule;
  return (
    <details className="card p-4 text-body text-slate-400">
      <summary className="cursor-pointer text-lead font-medium text-slate-200">{tr('How the time is worked out')}</summary>
      <p className="mt-2 leading-relaxed">{tr('Each thing the checks found has a time, always the same, so two parts and two months can be compared. It is a convention and not a promise about how long the work will take.')}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>{tr('A function with more than {over} branches: {base} minutes, and {each} for each branch more', r.tangled)}</li>
        <li>{tr('A function longer than {over} lines: {base} minutes, and {each} for every {every} lines more', r.long)}</li>
        <li>{tr('A file longer than {over} lines: {base} minutes, and {each} for every {every} lines more', r.bigFile)}</li>
        <li>{tr('A note of something to do: {each} minutes', r.todo)}</li>
        <li>{tr('A line no test reaches: {each} minutes', r.untested)}</li>
        <li>{tr('A good practice not followed: from {low} to {critical} minutes, by how serious it is', r.practice)}</li>
        <li>{tr('A library with a known weakness: from {info} to {critical} minutes, by how serious it is', r.vulnerability)}</li>
        <li>{tr('The letter compares the total with what the code cost to write, at {n} minutes a line', { n: d.minutesPerLine })}</li>
      </ul>
    </details>
  );
}
