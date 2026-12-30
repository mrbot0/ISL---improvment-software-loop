import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, BarChart, Figures, Kpi } from '../components/charts.jsx';
import { Panel, compact, num, took } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { AGENT_META, PageHeader, When } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Period from '../components/Period.jsx';
import { usePeriod } from '../components/period.js';
import { openRunsOf, shiftedOnto, useMoments } from '../components/charts/moments.js';
import Table from '../components/table/Table.jsx';
import { getLocale, t as tr } from '../i18n.js';
import { day } from '../dates.js';

/** What a call to a model was made for. The name is the one the server records with the call. */
const PURPOSE = {
  implement: 'Writing the changes', plan: 'Planning', survey: 'Looking for work', review: 'Review', security: 'Security', workbench: 'Boot check',
  research: 'Research', context: 'Understanding the project', chat: 'Chat with Alfred', agent: 'Single agents', embed: 'Search by meaning',
  summary: 'Summaries', compliance: 'Best practices', deploy: 'Release', ops: 'Repairs', reliability: 'Reliability',
};
const RUN_STATE = { running: ['Running', 'text-info'], error: ['error', 'text-bad'], done: ['Done', 'text-slate-400'] };

function money(amount, currency) {
  try {
    return new Intl.NumberFormat(getLocale(), { style: 'currency', currency }).format(amount);
  } catch {
    return `${num(amount)} ${currency || ''}`.trim(); // the currency is free text on the server
  }
}

/**
 * What the models are consuming, and how close that is to the limit.
 *
 * It counts every call ISL made. The figures it used to show came from the agents started by hand alone,
 * so with only the loop working they said that nothing had been spent.
 */
export default function Telemetry({ runs = [] }) {
  const [period] = usePeriod();
  const res = useResource(`governance-cost:${period.key}`, () => api.costGovernance(period.query), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Cost & tokens')} subtitle={tr('What the models have consumed, and on what.')}><Period compared /></PageHeader>
      <Resource {...res} shape="page" rows={4} isEmpty={(d) => !d?.state?.calls && !d?.used?.calls} emptyIcon="cost" emptyTitle={tr('No model has been called yet in this period')} emptyHint={tr('Tokens, time and cost appear here as soon as a run starts.')}>
        {(d) => <Usage d={d} period={period} />}
      </Resource>
      {runs.length > 0 && <AgentRuns runs={runs} />}
    </div>
  );
}

function Usage({ d, period }) {
  const moments = useMoments(period);
  const s = d.state; // the day or the month of the limit, whatever period one looks at
  const [u, was] = [d.used, d.before];
  const cash = (v) => money(v, s.currency);
  const month = s.period === 'month';
  const priced = s.unpricedCalls < s.calls;
  const b = s.budget || {};
  const tokenCap = b.hardTokens ?? b.softTokens;
  const costCap = b.hardCost ?? b.softCost;
  const ofLimit = (used, cap) => tr('{n}% of the limit', { n: num(Math.round((used / cap) * 100)) });
  const byModel = (d.breakdown?.byModel || []).map((r) => ({ label: r.key, value: r.tokens, accent: 'info' }));
  const byPurpose = (d.breakdown?.byPurpose || []).map((r) => ({ label: tr(PURPOSE[r.key] || r.key), value: r.tokens, accent: 'cat-2' }));
  return (
    <>
      {(s.hardBreached || s.softBreached) && (
        <div role="alert" className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-body ${s.hardBreached ? 'border-bad bg-bad-soft text-bad' : 'border-warn bg-warn-soft text-warn'}`}>
          <span className="min-w-0 flex-1 basis-60">{s.hardBreached ? tr('The spending limit is reached: no new run starts until the period ends or the limit is raised.') : tr('Close to the spending limit. Runs go on until it is reached.')}</span>
          <a href="#/governance" className="btn-ghost">{tr('Change the limits')}</a>
        </div>
      )}
      <Figures>
        <Kpi about="tokens" label={tr('Tokens')} value={compact(u.tokens)} accent="info" icon="bolt" change={{ now: u.tokens, before: was.tokens, format: compact }} />
        <Kpi about="calls" label={tr('Calls to the models')} value={num(u.calls)} accent="slate" icon="model" change={{ now: u.calls, before: was.calls }} />
        <Kpi about="model-time" label={tr('Time spent by the models')} value={took(u.ms)} accent="slate" icon="clock" change={{ now: u.ms, before: was.ms, format: took }} />
        <Kpi about="model-cost" label={tr('Cost')} value={u.cost == null || !u.calls ? '—' : cash(u.cost)} sub={u.calls > 0 && u.cost == null ? tr('no price is set for these models') : null} accent="slate" icon="cost" change={u.cost == null || was.cost == null ? null : { now: u.cost, before: was.cost, format: cash }} />
      </Figures>
      {u.cost != null && u.unpriced > 0 && <p className="text-body text-warn">{tr('{n} of {m} calls went to a model without a price: the cost above does not include them.', { n: num(u.unpriced), m: num(u.calls) })}</p>}
      <Panel title={tr('Tokens, day by day')} note={period.name}>
        <AreaChart
          label={tr('Tokens, day by day')} data={u.byDay} series={[{ key: 'tokens', accent: 'info', label: tr('Tokens') }]} format={compact} at={(x) => day(x.t)}
          span={{ from: period.from, to: u.byDay.at(-1).t }} before={shiftedOnto(period, was.byDay)} marks={moments}
          goal={!month && tokenCap ? { value: tokenCap, label: tr('Limit of a day') } : null} onPoint={openRunsOf} pointHint={tr('Press to see the runs of that day')}
        />
      </Panel>
      <Panel title={month ? tr('This month, against the limit') : tr('Today, against the limit')}>
        <p className="text-body text-slate-300">
          {tr('{n} tokens', { n: compact(s.tokens) })}{tokenCap ? ` · ${ofLimit(s.tokens, tokenCap)}` : ''}
          {priced && <> · {cash(s.cost)}{costCap ? ` · ${ofLimit(s.cost, costCap)}` : ''}</>}
          {!tokenCap && !costCap && <span className="text-slate-500"> · {tr('no limit set')}</span>}
        </p>
        {/* The forecast is a straight line from the start of the period: early on it would be a guess. */}
        {Date.now() - s.since > 6 * 3600_000 && s.forecast?.tokens > 0 && (
          <p className="mt-1 text-body text-slate-400">{month ? tr('At this pace it will be about {n} tokens by the end of the month.', { n: compact(s.forecast.tokens) }) : tr('At this pace it will be about {n} tokens by the end of the day.', { n: compact(s.forecast.tokens) })}</p>
        )}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="flex flex-col" title={tr('Tokens by kind of work')} note={period.name}><BarChart tall rows={byPurpose} format={compact} label={tr('Tokens by kind of work')} /></Panel>
        <Panel className="flex flex-col" title={tr('Tokens by model')} note={period.name}><BarChart tall rows={byModel} format={compact} label={tr('Tokens by model')} /></Panel>
      </div>
    </>
  );
}

function AgentRuns({ runs }) {
  return (
    <Panel title={tr('Agents started one by one')}>
      <Table id="agent-runs" name={tr('Agents started one by one')} rows={runs} step={20} columns={[
        { key: 'agentId', label: tr('Agent'), main: true, render: (r) => <><Icon name={AGENT_META[r.agentId]?.icon} /> {r.agentId}</> },
        { key: 'status', label: tr('Outcome'), filter: 'choice', raw: (r) => r.status, value: (r) => tr(RUN_STATE[r.status]?.[0] ?? r.status), render: (r) => <span className={RUN_STATE[r.status]?.[1] ?? 'text-slate-400'}>{tr(RUN_STATE[r.status]?.[0] ?? r.status)}</span> },
        { key: 'steps', label: tr('Steps'), num: true, total: 'sum' },
        { key: 'tokens', label: tr('Tokens'), num: true, total: 'sum', value: (r) => (r.tokensIn || 0) + (r.tokensOut || 0), render: (r) => compact((r.tokensIn || 0) + (r.tokensOut || 0)), format: compact },
        { key: 'durationMs', label: tr('Duration'), num: true, render: (r) => (r.durationMs ? took(r.durationMs) : '—') },
        { key: 'when', label: tr('When'), num: true, filter: 'date', value: (r) => new Date(r.startedAt), render: (r) => <When ts={r.startedAt} /> },
      ]} />
    </Panel>
  );
}
