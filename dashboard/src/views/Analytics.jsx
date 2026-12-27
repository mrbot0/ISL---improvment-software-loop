import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, BarChart, Donut, Kpi } from '../components/charts.jsx';
import { CHECKS, Panel, RUN_ACCENT, TONE_TEXT, kept, num, percent, tone, took } from '../components/metrics/parts.jsx';
import { runStatus } from '../components/runs/states.js';
import { Resource } from '../components/Resource.jsx';
import { AGENT_META, PageHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Period, { DAY, usePeriod } from '../components/Period.jsx';
import { SavedTable } from '../components/Saved.jsx';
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
const inside = (list, days) => { const since = Date.now() - days * DAY; return list.filter((i) => (i.finishedAt || i.startedAt || 0) >= since); };

export default function Analytics({ metrics }) {
  const [days] = usePeriod();
  const res = useResource('iterations', () => api.iterations(500), { interval: SAFETY_NET_MS });
  const agents = (metrics?.byAgent || []).filter((a) => a.proposals > 0);
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Run analytics')} subtitle={tr('How many runs keep their changes, how they score, and what holds them back.')}><Period /></PageHeader>
      <Resource {...res} rows={4} isEmpty={(d) => !Array.isArray(d) || !d.some((i) => i.status !== 'running')} emptyIcon="chart" emptyTitle={tr('No run has finished yet')} emptyHint={tr('After the first runs you will see here how many keep their changes, how they score and how long they take.')}>
        {(d) => { const s = summarise(inside(d, days)); return s.done.length ? <RunFigures s={s} /> : <p className="card p-4 text-[12px] text-slate-400">{tr('No run in this period. Choose a longer one.')}</p>; }}
      </Resource>
      {agents.length > 0 && <Agents agents={agents} />}
    </div>
  );
}

function RunFigures({ s }) {
  const weakest = [...s.checks].sort((a, b) => a.value - b.value)[0];
  const last = s.scored.length;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tr('Runs that kept their changes')} value={`${percent(s.kept, s.done.length)}%`} sub={tr('{n} of {m}', { n: num(s.kept), m: num(s.done.length) })} accent="emerald" icon="check" />
        <Kpi label={tr('Average score')} value={s.mean ?? '—'} sub={s.mean == null ? tr('no run has a score yet') : tr('out of 100')} accent={tone(s.mean)} icon="target" />
        <Kpi label={tr('Typical duration')} value={s.time == null ? '—' : took(s.time)} sub={tr('half of the runs take less')} accent="slate" icon="clock" />
        <Kpi label={tr('Weakest check')} value={weakest ? tr(weakest.label) : '—'} sub={weakest ? tr('{n} out of 100 on average', { n: weakest.value }) : null} accent={weakest ? tone(weakest.value) : 'slate'} icon="alert" />
      </div>
      <Panel title={tr('Score, run by run')} note={last > 1 ? tr('the last {n} runs', { n: last }) : null}>
        <AreaChart data={s.scored.map((i) => ({ id: i.id, score: i.scores.total }))} series={[{ key: 'score', accent: 'sky', label: tr('Score') }]} max={100} height={130} label={tr('Score, run by run')} ends={last ? [`#${s.scored[0].id}`, `#${s.scored.at(-1).id}`] : null} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr('How the runs ended')}>
          <Donut label={tr('How the runs ended')} segments={s.outcomes.map(([status, n]) => ({ label: runStatus(status), value: n, accent: RUN_ACCENT[status] }))} centerLabel={s.done.length === 1 ? tr('run') : tr('runs')} />
        </Panel>
        <Panel title={tr('Average score of each check')}>
          <BarChart label={tr('Average score of each check')} rows={s.checks.map((c) => ({ label: tr(c.label), value: c.value, accent: c.accent }))} max={100} />
        </Panel>
      </div>
    </>
  );
}

function Agents({ agents }) {
  return (
    <Panel title={tr('Proposals of the agents started one by one')}>
      <SavedTable name={tr('Proposals of the agents started one by one')}>
        <table className="table min-w-[480px]">
          <thead>
            <tr>
              <th>{tr('Agent')}</th>
              <th className="num">{tr('Proposals')}</th>
              <th className="num">{tr('Accepted')}</th>
              <th className="num">{tr('Refused')}</th>
              <th className="num">{tr('Accepted, out of those decided')}</th>
            </tr>
          </thead>
          <tbody>
            {[...agents].sort((a, b) => b.proposals - a.proposals).map((a) => {
              const decided = a.applied + a.rejected;
              const share = decided ? percent(a.applied, decided) : null;
              return (
                <tr key={a.agentId}>
                  <td><Icon name={AGENT_META[a.agentId]?.icon} /> {a.agentId}</td>
                  <td className="num">{num(a.proposals)}</td>
                  <td className="num">{num(a.applied)}</td>
                  <td className="num">{num(a.rejected)}</td>
                  <td className="num"><span className={TONE_TEXT[tone(share, 50, 25)]}>{share == null ? '—' : `${share}%`}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </SavedTable>
    </Panel>
  );
}
