import { accentRgb } from '../charts.jsx';
import Icon from '../Icon.jsx';
import { ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

const STATUS = {
  idle: { label: 'all quiet', cls: 'text-slate-500' },
  watching: { label: 'watching', cls: 'text-sky-300' },
  acting: { label: 'doing something', cls: 'text-violet-300' },
  alert: { label: 'Needs attention', cls: 'text-amber-300' },
};

/** What each one looks after, and the page where its subject is decided. */
export const ABOUT = {
  Director: { text: 'Decides what matters most right now and sends an agent to it.', page: 'proposals' },
  Quality: { text: 'Checks that changes pass the tests and the review.', page: 'iterations' },
  Throughput: { text: 'Watches how much work gets done, and what it costs.', page: 'telemetry' },
  Implementation: { text: 'Follows the improvement runs and the backlog.', page: 'backlog' },
  Services: { text: 'Watches how the services of the project talk to each other.', page: 'services' },
  Workbench: { text: 'Checks that the app still starts.', page: 'workbench' },
  Context: { text: 'Keeps what ISL knows about the project up to date.', page: 'context' },
  Reliability: { text: 'Learns from errors, so that they do not come back.', page: 'reliability' },
  Compliance: { text: 'Checks the code against the good practices of its languages.', page: 'compliance' },
  Deployment: { text: 'Watches the releases and the infrastructure.', page: 'cloud' },
  Risk: { text: 'Watches security and risky changes.', page: 'proposals' },
  Insights: { text: 'Compares the agents and finds where the work gathers.', page: 'decisions' },
  Operations: { text: 'Keeps the improvement cycle running well.', page: 'runs' },
};

/** The figures a manager keeps, in words. One that is not here is shown under the name it came with. */
export const FIGURES = {
  passRate: 'checks passed (%)', passed: 'checks passed', failed: 'checks failed', approvalRate: 'approved (%)', applied: 'proposals applied', rejected: 'proposals rejected',
  avgIterationScore: 'average score', iterationsRolledBack: 'runs undone', runs: 'agent runs', proposals: 'proposals', proposalsPerRun: 'proposals per run', avgRunSec: 'seconds per run',
  tokens: 'tokens', llmCalls: 'calls to the model', recent6h: 'proposals in the last 6 hours', critical: 'critical proposals', high: 'high severity proposals', medium: 'medium severity proposals', low: 'low severity proposals', openSecurity: 'security proposals to review',
  failedApplies: 'approved but not applied', openTotal: 'proposals to review', gateVetoes: 'changes blocked', recentGateFindings: 'recent findings', failingVerification: 'failed checks by agent',
  loopRunning: 'improvement cycle on', iterating: 'run in progress', pending: 'proposals waiting', maxPending: 'most proposals allowed to wait', errorStreak: 'failures in a row', backpressure: 'too many waiting',
  parallel: 'tasks at a time', llmQueued: 'calls waiting', restartable: 'runs you can restart', services: 'services', implemented: 'with code', scaffolds: 'without code', health: 'health (out of 100)',
  noTimeout: 'calls without a time limit', unsafeRetry: 'risky retries', lastBootOk: 'the app started', lastBootScore: 'last start (out of 100)', avgBootScore: 'average start (out of 100)', bootFailures: 'failed starts',
  autoHealed: 'starts repaired', iterationsThatBrokeBoot: 'runs that broke the start', today: 'runs today', committed: 'changes applied', backlogFeatures: 'entries in the backlog', hotspots: 'code worth improving',
  improved: 'code improved', timeSavedMin: 'minutes saved by working in parallel', documents: 'documents', staleDocs: 'documents out of date', unreadableDocs: 'documents it cannot read', pendingQuestions: 'questions waiting',
  openFindings: 'open findings', contextReady: 'context ready', errors24h: 'errors in 24 hours', openAnomalies: 'open anomalies', clusters: 'kinds of error', failedIterations: 'failed runs', openSignals: 'suggested improvements',
  score: 'score', openViolations: 'rules broken', languagesInProject: 'languages in the project', languagesChecked: 'languages checked', lastRunAt: 'last check', terraformFiles: 'infrastructure files',
  openTerraformFindings: 'infrastructure findings', hasGcpStrategy: 'GCP release plan', hasAwsStrategy: 'AWS release plan', dockerfile: 'has a Dockerfile',
};
/** Said better elsewhere on the card. */
const NOT_FIGURES = new Set(['criticalTask', 'criticality', 'owner', 'phase', 'batch']);

const latest = (list) => list.reduce((best, x) => (!best || x.ts > best.ts ? x : best), null);

/** The last decision of a manager, about a model or anything else; failing that, the last thing it said. */
export function lastDecision(brief, messages = [], history = []) {
  const mine = messages.filter((m) => m.from === brief.name && m.kind !== 'error' && m.title);
  const model = latest(history.filter((h) => h.decided_by === brief.name));
  const decided = latest(mine.filter((m) => m.kind === 'decision'));
  if (model && !(decided?.ts > model.ts)) return { at: model.ts, decided: true, agents: [model.agent], byModel: true, model: model.model, reason: model.reason };
  const said = decided || latest(mine);
  if (!said) return null;
  const { agents, agent } = said.payload || {};
  return { at: said.ts, decided: !!decided, agents: Array.isArray(agents) ? agents.map((a) => a?.agent ?? a) : agent ? [agent] : [], title: said.title };
}

/** What it asks of a person: its own advice, and the models it would need. */
export const requestsOf = (brief) => [...new Set([...(brief.recommendations || []), ...(brief.models || []).map((d) => d.advice).filter(Boolean)])];

export default function ManagerCard({ brief, agents, models = [], decision, nameOf }) {
  const status = STATUS[brief.status] || STATUS.idle;
  const about = ABOUT[brief.name];
  const alert = brief.status === 'alert';
  const requests = requestsOf(brief);
  const page = (brief.models || []).some((d) => d.advice) && !brief.recommendations?.length ? 'models' : about?.page;

  return (
    <article className={`card flex flex-col gap-3 p-4 ${alert ? 'border-amber-900/50' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: accentRgb(brief.accent, 0.12), color: accentRgb(brief.accent) }}><Icon name={brief.icon || 'managers'} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 className="text-[13px] font-medium text-slate-200">{brief.name}</h3>
            <span className={`text-[11px] ${status.cls}`}>{tr(status.label)}</span>
          </div>
          <p className="text-[12px] text-slate-500">{about ? tr(about.text) : brief.role}</p>
        </div>
      </div>

      {brief.headline && <p className="text-[12px] leading-relaxed text-slate-300">{brief.headline}</p>}

      <Row label={!decision || decision.decided ? tr('Decided last') : tr('Said last')}>
        {decision ? (
          <>
            {decision.byModel
              ? decision.model
                ? tr('{agent} now works with {model}', { agent: nameOf(decision.agents[0]), model: decision.model })
                : tr('{agent} is back on the model set in Settings', { agent: nameOf(decision.agents[0]) })
              : decision.title}
            <span className="text-slate-500"> · {ago(decision.at)}</span>
            {decision.reason && <span className="block text-slate-500">{decision.reason}</span>}
            {!decision.byModel && decision.agents.length > 0 && <span className="block text-slate-500">{tr('About: {agents}', { agents: decision.agents.map(nameOf).join(', ') })}</span>}
          </>
        ) : <span className="text-slate-500">{tr('Nothing recently')}</span>}
      </Row>

      <Row label={tr('Its agents')}>
        {agents.length ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {agents.map((id) => {
              const model = models.find((m) => m.agent === id)?.model;
              return <li key={id}>{nameOf(id)}{model && <span className="ml-1.5 font-mono text-[11px] text-slate-500">{model}</span>}</li>;
            })}
          </ul>
        ) : <span className="text-slate-500">{tr('None of its own: it watches the whole fleet')}</span>}
      </Row>

      <Row label={tr('Needs from you')}>
        {requests.length ? (
          <ul className={`space-y-1 ${alert ? 'text-amber-300' : ''}`}>{requests.map((r) => <li key={r}>{r}</li>)}</ul>
        ) : <span className={alert ? 'text-amber-300' : 'text-slate-500'}>{alert ? tr('Read what it reports above, then decide') : tr('Nothing, it can go on by itself')}</span>}
        {(alert || requests.length > 0) && page && (
          <a href={`#/${page}`} className="btn-ghost mt-2 inline-flex" aria-label={`${tr('Open the page')}: ${brief.name}`}>{tr('Open the page')} <Icon name="chevron-right" /></a>
        )}
      </Row>

      <Figures stats={brief.stats} />
    </article>
  );
}

const Row = ({ label, children }) => (
  <div className="grid gap-x-3 gap-y-0.5 border-t border-ink-800 pt-3 text-[12px] leading-relaxed sm:grid-cols-[7rem_minmax(0,1fr)]">
    <span className="text-slate-500">{label}</span>
    <div className="min-w-0 break-words text-slate-300">{children}</div>
  </div>
);

function Figures({ stats }) {
  const entries = Object.entries(stats || {}).filter(([k, v]) => v != null && v !== '' && typeof v !== 'object' && !NOT_FIGURES.has(k));
  if (!entries.length) return null;
  const show = (k, v) => (typeof v === 'boolean' ? (v ? tr('yes') : tr('no')) : k === 'lastRunAt' ? ago(v) : typeof v === 'number' ? v.toLocaleString() : v);
  return (
    <details className="mt-auto border-t border-ink-800 pt-3 text-[12px]">
      <summary className="cursor-pointer text-slate-500">{tr('Its figures')}</summary>
      <dl className="mt-2 grid gap-x-5 gap-y-1 sm:grid-cols-2">
        {entries.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-slate-500">{FIGURES[k] ? tr(FIGURES[k]) : k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt>
            <dd className="text-right tabular-nums text-slate-300">{show(k, v)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
