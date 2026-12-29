import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, BarChart, Donut, Figures, Kpi } from '../components/charts.jsx';
import { CHECKS, Panel, RUN_ACCENT, TONE_TEXT, kept, num, percent, tone, took } from '../components/metrics/parts.jsx';
import { runStatus } from '../components/runs/states.js';
import { Resource } from '../components/Resource.jsx';
import { AGENT_META, PageHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { useMoments } from '../components/charts/moments.js';
import Table from '../components/table/Table.jsx';
import { t as tr } from '../i18n.js';

const LAST = 40;
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? null;

/** The figures of the finished runs, oldest first. Exported for the tests. */
export function summarise(list) {
  const done = list.filter((i) => i.status !== 'running').sort((a, b) => a.id - b.id);
  const scored = done.filter((i) => i.scores?.total != null);
  const times = done.filter((i) => i.finishedAt && i.startedAt).map((i) => i.finishedAt - i.startedAt);
  const by = {};
  for (const i of done) by[i.status] = (by[i.status] || 0) + 1;
  return {
    done,
    kept: done.filter(kept).length,
    mean: mean(scored.map((i) => i.scores.total)),
    time: median(times),
    scored: scored.slice(-LAST),
    outcomes: Object.entries(by).sort((a, b) => b[1] - a[1]),
    checks: CHECKS.map((c) => ({ ...c, value: mean(done.map((i) => i.scores?.[c.id]).filter((v) => v != null)) })).filter((c) => c.value != null),
  };
}

/**
 * How the runs are going: how many keep their changes, how they score, which check holds them back.
 *
 * It reads the runs of the loop. The proposals of the agents started by hand are another thing, and
 * have a table of their own, shown only when there are any.
 */
const MOST = 500; // more than these are not all here: then nothing is compared, because half of a period is not a period

export default function Analytics({ metrics }) {
  const [period] = usePeriod();
  const res = useResource(`iterations:in:${period.key}`, () => api.iterations(MOST, undefined, period.query), { interval: SAFETY_NET_MS, keep: true });
  const { from, to } = period.before;
  const { data: earlier } = useResource(`iterations:before:${period.key}`, () => api.iterations(MOST, undefined, { from, to }), { interval: 0, keep: true });
  const agents = (metrics?.byAgent || []).filter((a) => a.proposals > 0);
  return (
    <div className="page">
      <PageHeader title={tr('Run analytics')} subtitle={tr('How many runs keep their changes, how they score, and what holds them back.')}><Period compared /></PageHeader>
      <Resource {...res} shape="page" rows={4} isEmpty={(d) => !Array.isArray(d) || !d.some((i) => i.status !== 'running')} emptyIcon="chart" emptyTitle={tr('No run ended in this period')} emptyHint={tr('Choose a longer one. After the first runs you will see here how many keep their changes, how they score and how long they take.')}>
        {(d) => <RunFigures s={summarise(d)} before={d.length < MOST && earlier?.length < MOST ? summarise(earlier) : null} period={period} />}
      </Resource>
      {agents.length > 0 && <Agents agents={agents} />}
    </div>
  );
}

function RunFigures({ s, before, period }) {
  const moments = useMoments(period);
  const { data: gates } = useResource('governance-gates', () => api.qualityGates(), { interval: 0 });
  const was = before?.done.length ? before : null;
  const share = (x) => percent(x.kept, x.done.length);
  const weakest = [...s.checks].sort((a, b) => a.value - b.value)[0];
  const last = s.scored.length;
  return (
    <>
      <Figures>
        <Kpi about="kept-share" label={tr('Runs that kept their changes')} value={percent(s.kept, s.done.length)} unit="%" sub={tr('{n} of {m}', { n: num(s.kept), m: num(s.done.length) })} accent="good" icon="check" change={was && { now: share(s), before: share(was), better: 'up', points: true, format: (v) => `${v}%` }} />
        <Kpi about="score" label={tr('Average score')} value={s.mean ?? '—'} unit={s.mean == null ? null : '/ 100'} sub={s.mean == null ? tr('no run has a score yet') : null} accent={tone(s.mean)} icon="target" change={was && { now: s.mean, before: was.mean, better: 'up', points: true }} />
        <Kpi about="duration" label={tr('Typical duration')} value={s.time == null ? '—' : took(s.time)} sub={tr('half of the runs take less')} accent="slate" icon="clock" change={was && { now: s.time, before: was.time, better: 'down', format: took }} />
        <Kpi about="weakest-check" label={tr('Weakest check')} value={weakest ? tr(weakest.label) : '—'} sub={weakest ? tr('{n} out of 100 on average', { n: weakest.value }) : null} accent={weakest ? tone(weakest.value) : 'slate'} icon="alert" />
      </Figures>
      <Panel title={tr('Score, run by run')} note={last > 1 ? tr('the last {n} runs', { n: last }) : null}>
        <AreaChart data={s.scored.map((i) => ({ id: i.id, t: i.finishedAt || i.startedAt, score: i.scores.total }))} series={[{ key: 'score', accent: 'info', label: tr('Score') }]} max={100} label={tr('Score, run by run')} at={(d) => `#${d.id}`} goal={gates?.bar == null ? null : { value: gates.bar, label: tr('Lowest to be kept') }} marks={last ? moments.filter((m) => m.t >= (s.scored[0].finishedAt || 0)) : []} onPoint={(d) => { location.hash = `#/iterations/${d.id}`; }} pointHint={tr('Press to open the run')} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr('How the runs ended')}>
          <Donut label={tr('How the runs ended')} segments={s.outcomes.map(([status, n]) => ({ label: runStatus(status), value: n, accent: RUN_ACCENT[status] }))} centerLabel={s.done.length === 1 ? tr('run') : tr('runs')} />
        </Panel>
        <Panel className="flex flex-col" title={tr('Average score of each check')}>
          <BarChart tall label={tr('Average score of each check')} rows={s.checks.map((c) => ({ label: tr(c.label), value: c.value, accent: 'info' }))} max={100} />
        </Panel>
      </div>
    </>
  );
}

const shareOf = (a) => (a.applied + a.rejected ? percent(a.applied, a.applied + a.rejected) : null);

function Agents({ agents }) {
  return (
    <Panel title={tr('Proposals of the agents started one by one')}>
      <Table id="proposers" name={tr('Proposals of the agents started one by one')} rows={agents} rowKey={(a) => a.agentId} columns={[
        { key: 'agentId', label: tr('Agent'), main: true, filter: 'text', render: (a) => <><Icon name={AGENT_META[a.agentId]?.icon} /> {a.agentId}</> },
        { key: 'proposals', label: tr('Proposals'), num: true, total: 'sum' },
        { key: 'applied', label: tr('Accepted'), num: true, total: 'sum' },
        { key: 'rejected', label: tr('Refused'), num: true, total: 'sum' },
        { key: 'share', label: tr('Accepted, out of those decided'), num: true, value: shareOf, render: (a) => <span className={TONE_TEXT[tone(shareOf(a), 50, 25)]}>{shareOf(a) == null ? '—' : `${shareOf(a)}%`}</span> },
      ]} />
    </Panel>
  );
}
