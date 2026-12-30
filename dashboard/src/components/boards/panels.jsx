import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import ActivityFeed from '../ActivityFeed.jsx';
import { AreaChart, Figures, Kpi } from '../charts.jsx';
import { openRunsOf, shiftedOnto, useMoments } from '../charts/moments.js';
import Helping from '../metrics/Helping.jsx';
import Languages from '../metrics/Languages.jsx';
import NeedsYou from '../metrics/NeedsYou.jsx';
import Now from '../metrics/Now.jsx';
import { Panel, compact, kept, num, tone, when } from '../metrics/parts.jsx';
import { cash, hours, time } from '../metrics/worth.js';
import { addDays, dayStart, dayText, stretch, usePeriod } from '../period.js';
import { Resource } from '../Resource.jsx';
import AllProjects from './AllProjects.jsx';

/**
 * WHAT A DASHBOARD CAN BE MADE OF.
 *
 * Each panel asks for its own figures, so any of them can stand beside any other, and a role that may not read one of
 * them loses that panel and not the page. Two panels that need the same answer ask for it once (`useResource`).
 * An id never changes: it is written in the dashboards people have made. `paper` is for what still says something once printed,
 * `every` for what is about all the projects and not about the open one.
 */
const day = (ts) => when(ts, { dateStyle: 'medium' });
const Soon = () => <p className="text-body text-slate-500">{tr('The line appears after the second measurement. ISL takes one after each run that changes the code.')}</p>;
const inPeriod = (key, ask) => (period) => useResource(`${key}:${period.key}`, () => ask(period.query), { interval: SAFETY_NET_MS, keep: true }); // the keys the pages use
const useHealth = inPeriod('health-index', api.healthIndex);
const useDigest = inPeriod('digest', api.digest);
const useMoney = inPeriod('economics', api.economics);
const useSpent = inPeriod('governance-cost', api.costGovernance);
const useDebt = inPeriod('debt', api.debt);

function MainFigures({ project }) {
  const [period] = usePeriod();
  const health = useHealth(period), digest = useDigest(period), money = useMoney(period);
  const mine = money.data?.projects?.find((p) => p.id === project?.id); // the answer is about every project: these figures are of one
  const h = health.data, d = digest.data;
  const now = h?.end ?? h?.score;
  return (
    <Panel title={tr('The main figures')} level={2} note={period.name}>
      <Figures>
        <Kpi flat about="health" at={h?.trend?.at(-1)?.ts} label={tr('Codebase health')} value={now ?? '—'} unit={now == null ? null : '/ 100'} accent={tone(now)} spark={h?.trend?.map((t) => t.score)} change={h?.trend?.length > 1 ? { now, before: h.trend[0].score, better: 'up', points: true } : null} />
        <Kpi flat about="kept-share" label={tr('Runs that kept their changes')} value={d?.counts?.total ? num(d.landRate) : '—'} unit={d?.counts?.total ? '%' : null} change={d?.before?.total ? { now: d.landRate, before: d.before.landRate, better: 'up', points: true, format: (v) => `${num(v)}%` } : null} />
        <Kpi flat about="hours" label={tr('Hours saved, estimated')} value={mine ? hours(mine.hours) : '—'} />
        <Kpi flat about="cost" label={tr('What they cost')} value={mine ? cash(mine.cost, money.data.currency) : '—'} />
      </Figures>
    </Panel>
  );
}

function HealthLine({ onNavigate }) {
  const [period] = usePeriod();
  const res = useHealth(period);
  const moments = useMoments(period);
  return (
    <Panel title={tr('Health over time')} level={2} note={period.name} onOpen={() => onNavigate?.('health')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(h) => h?.score == null}>
        {(h) => (h.trend?.length > 1
          ? <AreaChart saved={false} label={tr('Health score over time')} data={h.trend} series={[{ key: 'score', accent: 'info', label: tr('Health') }]} max={100} at={(d) => day(d.ts)} span={{ from: period.from, to: period.end }} before={shiftedOnto(period, h.before)} goal={h.goal == null ? null : { value: h.goal, label: tr('Objective') }} marks={moments} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />
          : <Soon />)}
      </Resource>
    </Panel>
  );
}

const MOST = 500; // the same question as the page of the runs, so it is asked once
/** The runs of each day, the ones that kept their changes and the others. A day without runs is a zero: nothing was missed. */
export function byDay(list, period) {
  const days = new Map();
  for (let t = dayStart(dayText(period.from)); t < period.end; t = addDays(t, 1)) days.set(dayText(t), { t, kept: 0, others: 0 });
  for (const r of list) { const d = r.status !== 'running' && days.get(dayText(r.startedAt)); if (d) d[kept(r) ? 'kept' : 'others'] += 1; }
  return [...days.values()];
}
function RunsByDay({ onNavigate }) {
  const [period] = usePeriod();
  const res = useResource(`iterations:in:${period.key}`, () => api.iterations(MOST, undefined, period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <Panel title={tr('Runs, day by day')} level={2} note={period.name} onOpen={() => onNavigate?.('analytics')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !Array.isArray(d) || !d.length} emptyIcon="runs" emptyTitle={tr('No run in this period')} emptyHint={tr('The line appears with the first run.')}>
        {(d) => <AreaChart saved={false} label={tr('Runs, day by day')} data={byDay(d, period)} series={[{ key: 'kept', accent: 'good', label: tr('Changes kept') }, { key: 'others', accent: 'slate', label: tr('The others') }]} at={(x) => day(x.t)} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />}
      </Resource>
    </Panel>
  );
}

function Tokens({ onNavigate }) {
  const [period] = usePeriod();
  const res = useSpent(period);
  return (
    <Panel title={tr('Tokens, day by day')} level={2} note={period.name} onOpen={() => onNavigate?.('telemetry')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.used?.byDay?.length} emptyIcon="cost" emptyTitle={tr('No model has been called yet in this period')} emptyHint={tr('Tokens, time and cost appear here as soon as a run starts.')}>
        {(d) => <AreaChart saved={false} label={tr('Tokens, day by day')} data={d.used.byDay} series={[{ key: 'tokens', accent: 'info', label: tr('Tokens') }]} format={compact} at={(x) => day(x.t)} span={{ from: period.from, to: d.used.byDay.at(-1).t }} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />}
      </Resource>
    </Panel>
  );
}

function Worth({ onNavigate }) {
  const [period] = usePeriod();
  const res = useMoney(period);
  return (
    <Panel title={tr('Worth and cost over time')} level={2} note={tr('in all your projects')} onOpen={() => onNavigate?.('returns')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.projects?.length} emptyIcon="chart" emptyTitle={tr('No project has worked yet')} emptyHint={tr('Open a project and start a run: the figures appear here.')}>
        {(d) => <AreaChart saved={false} label={tr('Worth and cost over time')} data={d.over.map((o) => ({ ...o, value: Math.max(0, o.value) }))} series={[{ key: 'value', accent: 'good', label: tr('Worth') }, { key: 'cost', accent: 'warn', label: tr('Cost') }]} at={(o) => stretch(o.from, o.to)} format={(v) => cash(v, d.currency)} />}
      </Resource>
    </Panel>
  );
}

function DebtLine({ onNavigate }) {
  const [period] = usePeriod();
  const res = useDebt(period);
  return (
    <Panel title={tr('Technical debt')} level={2} note={period.name} onOpen={() => onNavigate?.('debt')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.lines} emptyIcon="health" emptyTitle={tr('There is no code to look at')} emptyHint={tr('Open a project with some code in it.')}>
        {(d) => (
          <>
            <p className="mb-3 text-body text-slate-400"><span className="text-figure font-semibold tabular-nums text-white">{time(d.minutes)}</span> {tr('to put it right')}</p>
            {d.trend.length > 1
              ? <AreaChart saved={false} height={100} label={tr('Hours of technical debt over time')} data={d.trend.map((t) => ({ ...t, hours: t.minutes / 60 }))} series={[{ key: 'hours', accent: 'info', label: tr('Hours') }]} at={(x) => day(x.ts)} span={{ from: period.from, to: period.end }} />
              : <Soon />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Landed({ onNavigate }) {
  const [period] = usePeriod();
  const res = useDigest(period);
  return (
    <Panel title={tr('What landed')} level={2} note={period.name} onOpen={() => onNavigate?.('digest')} openLabel={tr('Open')}>
      <Resource {...res} rows={3} isEmpty={(d) => !d?.highlights?.length} emptyIcon="check" emptyTitle={tr('No change landed in this period')} emptyHint={tr('Choose a longer one, or start a run.')}>
        {(d) => (
          <ul className="divide-y divide-ink-800">
            {d.highlights.slice(0, 6).map((h) => (
              <li key={h.id} className="flex items-baseline gap-3 py-2 text-body">
                <a href={`#/iterations/${h.id}`} className="min-w-0 flex-1 break-words text-slate-200 hover:underline">{h.title}</a>
                {h.score != null && <span className="shrink-0 text-slate-400">{tr('score {n}', { n: h.score })}</span>}
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

function Security({ onNavigate }) {
  const [period] = usePeriod();
  const res = useDigest(period);
  return (
    <Panel title={tr('Security')} level={2} note={tr('now')} onOpen={() => onNavigate?.('security')} openLabel={tr('Open')}>
      <Resource {...res} rows={2} isEmpty={(d) => !d}>
        {(d) => {
          const known = d.dependencies?.totals, stopped = d.gate?.vetoes || 0;
          return (
            <div className="space-y-2 text-body leading-relaxed text-slate-400">
              <p className="text-lead font-medium text-slate-200">{!known ? tr('The dependencies have never been checked for vulnerabilities.') : known.total === 0 ? tr('No known vulnerability in the dependencies.') : tr('Known vulnerabilities in the dependencies: {n} (critical: {critical}, high: {high}).', { n: num(known.total), critical: num(known.critical), high: num(known.high) })}</p>
              <p>{stopped === 0 ? tr('No unsafe change was stopped in the last {n} days.', { n: d.gate?.days ?? 14 }) : stopped === 1 ? tr('1 unsafe change was stopped in the last {days} days.', { days: d.gate?.days ?? 14 }) : tr('{n} unsafe changes were stopped in the last {days} days.', { n: num(stopped), days: d.gate?.days ?? 14 })}</p>
            </div>
          );
        }}
      </Resource>
    </Panel>
  );
}

export const PANELS = [
  { id: 'figures', title: 'The main figures', paper: true, wide: true, hint: 'Health, runs that kept their changes, hours saved, cost', draw: (c) => <MainFigures project={c.project} /> },
  { id: 'now', title: 'What ISL is doing now', wide: true, hint: 'The run at work, or the last ones', draw: (c) => <Now control={c.control} activeRun={c.activeRun} events={c.events} onNavigate={c.onNavigate} /> },
  { id: 'projects', title: 'All the projects', paper: true, every: true, wide: true, hint: 'How each one is, and which one needs somebody', draw: (c) => <AllProjects onNavigate={c.onNavigate} /> },
  { id: 'needs-you', title: 'Needs you', hint: 'The three most urgent things that wait for whoever looks', draw: (c) => <NeedsYou onNavigate={c.onNavigate} /> },
  { id: 'helping', title: 'Is it helping?', hint: 'What stayed in the code in a week, in words', draw: (c) => <Helping onNavigate={c.onNavigate} /> },
  { id: 'health', title: 'Health over time', paper: true, hint: 'The line of the health, with the objective', draw: (c) => <HealthLine onNavigate={c.onNavigate} /> },
  { id: 'runs', title: 'Runs, day by day', paper: true, hint: 'How many kept their changes, and how many did not', draw: (c) => <RunsByDay onNavigate={c.onNavigate} /> },
  { id: 'worth', title: 'Worth and cost over time', paper: true, every: true, hint: 'In all the projects one can see', draw: (c) => <Worth onNavigate={c.onNavigate} /> },
  { id: 'tokens', title: 'Tokens, day by day', paper: true, hint: 'What the models consume', draw: (c) => <Tokens onNavigate={c.onNavigate} /> },
  { id: 'debt', title: 'Technical debt', paper: true, hint: 'How long it would take to put right what was found', draw: (c) => <DebtLine onNavigate={c.onNavigate} /> },
  { id: 'landed', title: 'What landed', paper: true, hint: 'The last changes that were kept', draw: (c) => <Landed onNavigate={c.onNavigate} /> },
  { id: 'security', title: 'Security', paper: true, hint: 'Vulnerabilities known now, and unsafe changes stopped', draw: (c) => <Security onNavigate={c.onNavigate} /> },
  { id: 'activity', title: 'Activity', hint: 'What happened lately, one line for each thing', draw: (c) => <ActivityFeed events={c.events} /> },
  { id: 'languages', title: 'What the project is made of', paper: true, hint: 'The languages of the code', draw: (c) => <Languages codeStats={c.codeStats} onNavigate={c.onNavigate} /> },
];
export const panelOf = (id) => PANELS.find((p) => p.id === id);
