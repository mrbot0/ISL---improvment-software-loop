import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { BarChart, Kpi } from '../components/charts.jsx';
import { Panel, compact, num, took } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { AGENT_META, PageHeader, When } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Period, { lastDays, usePeriod } from '../components/Period.jsx';
import Table from '../components/table/Table.jsx';
import { getLocale, t as tr } from '../i18n.js';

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
  const [days] = usePeriod();
  const res = useResource(`governance-cost:${days}`, () => api.costGovernance(days), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="page">
      <PageHeader title={tr('Cost & tokens')} subtitle={tr('What the models have consumed, and on what.')}><Period /></PageHeader>
      <Resource {...res} rows={4} isEmpty={(d) => !d?.state?.calls && !d?.breakdown?.byModel?.length} emptyIcon="cost" emptyTitle={tr('No model has been called yet in this period')} emptyHint={tr('Tokens, time and cost appear here as soon as a run starts.')}>
        {(d) => <Usage d={d} days={days} />}
      </Resource>
      {runs.length > 0 && <AgentRuns runs={runs} />}
    </div>
  );
}

function Usage({ d, days }) {
  const s = d.state;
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
          <span className="min-w-0 flex-1 basis-60">{s.hardBreached ? tr('The spending limit is reached: no new run starts until the period ends or the limit is raised.') : tr('Close to the spending limit: ISL is using lighter models until the period ends.')}</span>
          <a href="#/governance" className="btn-ghost">{tr('Change the limits')}</a>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={month ? tr('Tokens this month') : tr('Tokens today')} value={compact(s.tokens)} sub={tokenCap ? ofLimit(s.tokens, tokenCap) : costCap ? null : tr('no limit set')} accent={s.hardBreached ? 'bad' : s.softBreached ? 'warn' : 'info'} icon="bolt" />
        <Kpi label={tr('Calls to the models')} value={num(s.calls)} accent="slate" icon="model" />
        <Kpi label={tr('Time spent by the models')} value={took(s.ms)} accent="slate" icon="clock" />
        <Kpi label={tr('Cost')} value={priced ? money(s.cost, s.currency) : '—'} sub={!priced ? tr('no price is set for these models') : costCap ? ofLimit(s.cost, costCap) : null} accent="slate" icon="cost" />
      </div>
      {/* The forecast is a straight line from the start of the period: early on it would be a guess. */}
      {Date.now() - s.since > 6 * 3600_000 && s.forecast?.tokens > 0 && (
        <p className="text-body text-slate-400">{month ? tr('At this pace it will be about {n} tokens by the end of the month.', { n: compact(s.forecast.tokens) }) : tr('At this pace it will be about {n} tokens by the end of the day.', { n: compact(s.forecast.tokens) })}</p>
      )}
      {priced && s.unpricedCalls > 0 && <p className="text-body text-warn">{tr('{n} of {m} calls went to a model without a price: the cost above does not include them.', { n: num(s.unpricedCalls), m: num(s.calls) })}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr('Tokens by kind of work')} note={lastDays(days)}><BarChart rows={byPurpose} format={compact} label={tr('Tokens by kind of work')} /></Panel>
        <Panel title={tr('Tokens by model')} note={lastDays(days)}><BarChart rows={byModel} format={compact} label={tr('Tokens by model')} /></Panel>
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
