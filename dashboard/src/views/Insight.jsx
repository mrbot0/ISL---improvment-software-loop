import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, BarChart, Figures, Kpi } from '../components/charts.jsx';
import { HEALTH_PARTS, Panel, compact, num, tone, took, when } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { PageHeader } from '../components/ui.jsx';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { openRunsOf, shiftedOnto, useMoments } from '../components/charts/moments.js';
import { t as tr } from '../i18n.js';

const day = (ts) => when(ts, { dateStyle: 'medium' });
const Line = ({ children }) => <p className="text-body leading-relaxed text-slate-400">{children}</p>;

/**
 * Is ISL helping? One screen that answers, and sends to the page that owns each figure.
 *
 * Two rules, because a summary is where a page starts lying without meaning to: what was never measured
 * is said to be so and is never a zero, and every figure says where it comes from.
 */
export default function Insight({ onNavigate }) {
  const [period] = usePeriod();
  const res = useResource(`health-index:${period.key}`, () => api.healthIndex(period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Is it helping?')} subtitle={tr('What has changed in the code while ISL was working on it.')}><Period compared /></PageHeader>
      <Resource {...res} shape="page" rows={5} isEmpty={(h) => h?.score == null}>
        {(h) => <Answer h={h} period={period} onNavigate={onNavigate} />}
      </Resource>
    </div>
  );
}

/** The answer in words, from the first and the last measurement. Too little data is an answer as well. */
export function verdict(h) {
  const first = h.trend?.[0];
  if (!first || h.trend.length < 2) return { tone: 'slate', text: tr('Too early to say: there is only one measurement of the code so far.') };
  const last = h.end ?? h.score; // how the period ended: now, unless it is a past one
  const values = { from: first.score, to: last, date: day(first.ts) };
  if (last > first.score) return { tone: 'good', text: tr('The code is healthier: from {from} to {to} points since {date}.', values) };
  if (last < first.score) return { tone: 'bad', text: tr('The code is less healthy: from {from} to {to} points since {date}.', values) };
  return { tone: 'slate', text: tr('The health of the code is the same as on {date}: {to} points.', values) };
}

const EDGE = { good: 'border-good', bad: 'border-bad', slate: '' };

function Answer({ h, period, onNavigate }) {
  const moments = useMoments(period);
  const { data: month } = useResource(`digest:${period.key}`, () => api.digest(period.query), { interval: SAFETY_NET_MS, keep: true });
  const { data: cov } = useResource('coverage', () => api.coverage(), { interval: 0 });
  const { data: review } = useResource('insight:review', () => api.reviewQueue(), { interval: SAFETY_NET_MS });
  const { data: deps } = useResource('security:deps', () => api.dependencies(), { interval: 0 });
  const { data: cost } = useResource('governance-cost:now', () => api.costGovernance(), { interval: SAFETY_NET_MS });

  const go = (to) => () => onNavigate?.(to);
  const v = verdict(h);
  const trend = h.trend || [];
  const measured = cov?.source === 'measured' ? cov.measured : null;
  const runs = month?.counts;
  const waiting = review?.stats?.pending;
  const vulnerable = deps?.scan?.totals;
  const state = cost?.state;

  return (
    <>
      <section className={`card p-4 ${EDGE[v.tone]}`} aria-label={tr('Is it helping?')}>
        <p className="text-lead font-medium text-white">{v.text}</p>
        {runs?.total > 0 && <Line>{runs.committed === 1 ? tr('{period}: 1 run kept its changes, out of {m}.', { period: period.name, m: num(runs.total) }) : tr('{period}: {n} runs kept their changes, out of {m}.', { period: period.name, n: num(runs.committed), m: num(runs.total) })}</Line>}
      </section>

      <Figures>
        <Kpi about="health" at={trend.at(-1)?.ts} label={tr('Codebase health')} value={h.end ?? h.score} unit="/ 100" accent={tone(h.end ?? h.score)} icon="health" change={trend.length > 1 ? { now: h.end ?? h.score, before: trend[0].score, better: 'up', points: true } : null} />
        <Kpi about="kept-share" label={tr('Runs that kept their changes')} value={runs?.total ? num(month.landRate) : '—'} unit={runs?.total ? '%' : null} sub={runs?.total ? period.name : tr('no run yet')} accent={runs?.total ? 'good' : 'slate'} icon="check" change={runs?.total ? { now: month.landRate, before: month.before?.landRate, better: 'up', points: true, format: (v) => `${num(v)}%` } : null} />
        <Kpi about="coverage" at={measured?.measuredAt} label={tr('Lines the tests run')} value={measured ? num(measured.totals.pct) : '—'} unit={measured ? '%' : null} sub={measured ? tr('measured on {date}', { date: day(measured.measuredAt) }) : tr('never measured')} accent={measured ? tone(measured.totals.pct, 60, 30) : 'slate'} icon="ruler" />
        <Kpi about="to-review" label={tr('Changes waiting for you')} value={waiting ?? '—'} sub={review?.stats ? tr('{n} approved, {m} refused so far', { n: num(review.stats.approved), m: num(review.stats.rejected) }) : null} accent={waiting ? 'warn' : 'slate'} icon="square-check" />
      </Figures>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr('Health over time')} onOpen={go('health')} openLabel={tr('Codebase health')}>
          {trend.length > 1
            ? <AreaChart label={tr('Health score over time')} data={trend} series={[{ key: 'score', accent: 'info', label: tr('Health') }]} max={100} at={(d) => day(d.ts)} span={{ from: period.from, to: period.end }} before={shiftedOnto(period, h.before)} goal={h.goal == null ? null : { value: h.goal, label: tr('Objective') }} marks={moments} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')} />
            : <Line>{tr('The line appears after the second measurement. ISL takes one after each run that changes the code.')}</Line>}
        </Panel>

        <Panel className="flex flex-col" title={tr('What the health is made of')}>
          <BarChart tall label={tr('What the health is made of')} rows={Object.entries(h.components || {}).map(([k, value]) => ({ label: tr(HEALTH_PARTS[k] || k), value, accent: tone(value) }))} max={100} />
        </Panel>

        <Panel title={tr('Tests')} onOpen={go('health')} openLabel={measured ? tr('What is missing') : tr('Measure')}>
          {!cov ? null : measured ? (
            <Line>
              {tr('The tests run {n}% of the lines. {c}% of the important files are covered.', { n: num(measured.totals.pct), c: num(cov.criticalCoverage) })}
              {measured.suiteGreen === false && <span className="text-warn"> {tr('Some tests failed while measuring, so the real figure is at least this one.')}</span>}
            </Line>
          ) : <Line>{tr('Nobody has measured how much of the code the tests run. A test mentions {n}% of the important files.', { n: num(cov.criticalCoverage) })}</Line>}
          {cov?.gaps?.[0] && <Line>{tr('First file to cover:')} <code className="break-all font-mono text-slate-300">{cov.gaps[0].file}</code></Line>}
        </Panel>

        <Panel title={tr('Security')} onOpen={go('security')} openLabel={vulnerable ? tr('See them') : tr('Check now')}>
          <Line>{vulnerable
            ? vulnerable.total === 0 ? tr('No known vulnerability in the dependencies.') : vulnerable.total === 1 ? tr('1 known vulnerability in the dependencies.') : tr('{n} known vulnerabilities in the dependencies.', { n: num(vulnerable.total) })
            : tr('The dependencies have never been checked for vulnerabilities.')}</Line>
          <Line>{tr('A change that contains a secret or weakens a protection is always refused, whatever its score.')}</Line>
        </Panel>

        <Panel title={tr('What it costs')} onOpen={go('telemetry')} openLabel={tr('Cost & tokens')} className="lg:col-span-2">
          {state?.calls ? (
            <Line>{state.period === 'month'
              ? tr('This month: {tokens} tokens and {time} of model time.', { tokens: compact(state.tokens), time: took(state.ms) })
              : tr('Today: {tokens} tokens and {time} of model time.', { tokens: compact(state.tokens), time: took(state.ms) })}</Line>
          ) : <Line>{tr('No model has been called yet in this period')}</Line>}
        </Panel>
      </div>
    </>
  );
}
