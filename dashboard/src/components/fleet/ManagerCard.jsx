import { accentRgb } from '../charts.jsx';
import Icon from '../Icon.jsx';
import Switch from './Switch.jsx';
import { Ago, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Advice from '../managers/Advice.jsx';
import { STATUS } from '../managers/words.js';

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
  Costs: { text: 'Watches what the work costs, and warns before the budget ends.', page: 'governance' },
  Security: { text: 'Watches what is exposed: vulnerable libraries, secrets, licences, data that leaves.', page: 'security' },
  Reviews: { text: 'Follows the changes that wait for a decision, and who can take it.', page: 'review' },
  Knowledge: { text: 'Keeps the lessons in order: none said twice, none against another.', page: 'memory' },
  Data: { text: 'Watches the database of the project: its schema and its migrations.', page: 'explorer' },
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
  openTerraformFindings: 'infrastructure findings', hasGcpStrategy: 'GCP release plan', hasAwsStrategy: 'AWS release plan', dockerfile: 'has a Dockerfile', lessonsNotLanding: 'lessons that change nothing',
  mostFailedCheck: 'check that stops most of them', weakestArea: 'where most of them fail', tokensPerChange: 'tokens for each change', entriesPerDay: 'entries done a day', backlogDaysLeft: 'days to the end of the backlog',
  costGrowth: 'cost of a change, times what it was', widestReach: 'file most used by others', freeDiskGb: 'free disk (GB)', freeMemoryPct: 'free memory (%)', cpuPct: 'processor in use (%)',
  serviceCalls: 'calls between services', missingContracts: 'calls nobody answers', brokenContracts: 'calls that failed when tried', bootSeconds: 'seconds to start', usualBootSeconds: 'seconds it used to take',
  elapsedMin: 'minutes since the run started', usualMin: 'minutes a run like this takes', goalPct: 'of the way to the objective (%)', waitingForDays: 'requests waiting for days', onTrial: 'corrections on trial',
  wordsExplained: 'words explained', filesEverChecked: 'files read so far', changesToRelease: 'changes to release', canRelease: 'can be released now', releasesPerWeek: 'releases a week', lastReleaseAt: 'last release',
  tokensUsed: 'tokens used', spent: 'spent', budgetPct: 'budget used (%)', hoursLeft: 'hours before the budget ends', usualTokens: 'usual tokens', unpricedCalls: 'calls without a price', costsMost: 'what costs most',
  criticalVulns: 'critical vulnerabilities', highVulns: 'high vulnerabilities', secretsInCode: 'secrets in the code', licencesToCheck: 'licences to look at', requestsOut: 'requests that left this machine', requestsRefused: 'requests refused', scanAgeDays: 'days since the libraries were checked',
  toDecide: 'changes to decide on', oldestDays: 'days the oldest has waited', waitingTooLong: 'waiting too long', nobodyCanDecide: 'nobody can decide', usualHours: 'hours a decision usually takes', highRisk: 'high risk', late: 'past the time to decide',
  lessons: 'lessons', saidTwice: 'said twice', mayDisagree: 'may say the opposite', aboutLostFiles: 'about files that are gone', notNeeded: 'not needed for a long time',
  migrations: 'migrations', sameNumber: 'migrations with the same number', rewrittenMigrations: 'migrations changed later', tablesChecked: 'tables compared', tablesThatDiffer: 'tables that differ',
  strongestPairing: 'agent and area that work best', weakestPairing: 'agent and area that work worst',
};
/** Said better elsewhere on the card. */
export const NOT_FIGURES = new Set(['criticalTask', 'criticality', 'owner', 'phase', 'batch', 'lastBootChecked']);

const latest = (list) => list.reduce((best, x) => (!best || x.ts > best.ts ? x : best), null);

/** What a manager writes to ask, or to report that something of its own broke: not something it says. */
const NOT_SAID = new Set(['error', 'request', 'withdrawn', 'unanswered']);

/**
 * The last decision of a manager; failing that, the last thing it said. Its own list comes first, with `at`
 * null for a decision still in force. A change of model is taken from the history instead, which says it
 * piece by piece and can be translated.
 */
export function lastDecision(brief, messages = [], history = []) {
  const mine = messages.filter((m) => m.from === brief.name && !NOT_SAID.has(m.kind) && m.title);
  const model = latest(history.filter((h) => h.decided_by === brief.name));
  const own = brief.decided?.[0];
  if (own && !(model && own.what.startsWith(`${model.agent} now works with`))) return { at: own.at, decided: true, agents: [], title: own.what };
  const decided = latest(mine.filter((m) => m.kind === 'decision'));
  if (model && !(decided?.ts > model.ts)) return { at: model.ts, decided: true, agents: [model.agent], byModel: true, model: model.model, reason: model.reason };
  const said = decided || latest(mine);
  if (!said) return null;
  const { agents, agent } = said.payload || {};
  return { at: said.ts, decided: !!decided, agents: Array.isArray(agents) ? agents.map((a) => a?.agent ?? a) : agent ? [agent] : [], title: said.title };
}

/** What it asks of a person, each once. A brief saved by an older version has no `needs`, only its advice. */
export const requestsOf = (brief) => {
  const asked = brief.needs
    ? brief.needs.filter((n) => n.who === 'you')
    : [...(brief.recommendations || []), ...(brief.models || []).map((d) => d.advice).filter(Boolean)].map((what) => ({ what }));
  return [...new Map(asked.map((a) => [a.what, a])).values()];
};

/** `onSwitch` is left out for whoever may not turn a manager on or off. */
export default function ManagerCard({ brief, agents, models = [], decision, nameOf, on = true, busy, onSwitch, onOpen, record }) {
  const status = on ? STATUS[brief.status] || STATUS.idle : { label: 'Off', cls: 'text-slate-500' };
  const about = ABOUT[brief.name];
  const alert = on && brief.status === 'alert';
  const requests = on ? requestsOf(brief) : [];
  const questions = on ? (brief.asks || []).filter((q) => q.status !== 'answered') : [];
  const page = about?.page;
  const opens = requests.some((r) => r.action?.do === 'open'); // that advice has its own way there

  return (
    <article className={`card flex flex-col gap-3 p-4 ${alert ? 'border-warn' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: accentRgb(brief.accent, 0.12), color: accentRgb(brief.accent) }}><Icon name={brief.icon || 'managers'} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 className="text-lead font-medium text-slate-200">{brief.name}</h3>
            <span className={`text-note ${status.cls}`}>{tr(status.label)}</span>
          </div>
          <p className="text-body text-slate-500">{about ? tr(about.text) : brief.role}</p>
        </div>
        <span title={onSwitch ? undefined : tr('Only an administrator can turn a manager on or off')}>
          <Switch checked={on} disabled={busy || !onSwitch} onChange={onSwitch} label={tr('{name} is on', { name: brief.name })} />
        </span>
      </div>

      {on ? brief.headline && <p className="text-body leading-relaxed text-slate-300">{say(brief.headline)}</p>
        : <p className="text-body leading-relaxed text-slate-500">{tr('It does not watch, answer or decide anything until it is turned on again.')}</p>}

      <Row label={!decision || decision.decided ? tr('Decided last') : tr('Said last')}>
        {decision ? (
          <>
            {decision.byModel
              ? decision.model
                ? tr('{agent} now works with {model}', { agent: nameOf(decision.agents[0]), model: decision.model })
                : tr('{agent} is back on the model set in Settings', { agent: nameOf(decision.agents[0]) })
              : say(decision.title)}
            <span className="text-slate-500"> · {decision.at ? <Ago ts={decision.at} /> : tr('still in force')}</span>
            {decision.reason && <span className="block text-slate-500">{say(decision.reason)}</span>}
            {!decision.byModel && decision.agents.length > 0 && <span className="block text-slate-500">{tr('About: {agents}', { agents: decision.agents.map(nameOf).join(', ') })}</span>}
          </>
        ) : <span className="text-slate-500">{tr('Nothing recently')}</span>}
      </Row>

      <Row label={tr('Its agents')}>
        {agents.length ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {agents.map((id) => {
              const model = models.find((m) => m.agent === id)?.model;
              return <li key={id}>{nameOf(id)}{model && <span className="ml-1.5 font-mono text-note text-slate-500">{model}</span>}</li>;
            })}
          </ul>
        ) : <span className="text-slate-500">{tr('None of its own: it watches the whole fleet')}</span>}
      </Row>

      <Row label={tr('Needs from you')}>
        {requests.length ? (
          <ul className="space-y-3">{requests.map((r) => <li key={r.what}><Advice advice={r} urgent={alert} /></li>)}</ul>
        ) : <span className={alert ? 'text-warn' : 'text-slate-500'}>{alert ? tr('Read what it reports above, then decide') : on ? tr('Nothing, it can go on by itself') : tr('Nothing while it is off')}</span>}
        {(alert || requests.length > 0) && page && !opens && (
          <a href={`#/${page}`} className="btn-ghost mt-2 inline-flex" aria-label={`${tr('Open the page')}: ${brief.name}`}>{tr('Open the page')} <Icon name="chevron-right" /></a>
        )}
      </Row>

      {questions.length > 0 && (
        <Row label={tr('Asked the others')}>
          <ul className="space-y-1">
            {questions.map((q) => (
              <li key={`${q.to}:${q.question}`}>
                {q.to}: {say(q.question)}
                <span className={`block ${q.status === 'unanswered' ? 'text-warn' : 'text-slate-500'}`}>
                  {q.status === 'unanswered' ? (q.answer ? tr('Not answered: {why}', { why: say(q.answer) }) : tr('Not answered')) : filled(tr('Waiting for the answer, asked {time}'), { time: <Ago ts={q.at} /> })}
                </span>
              </li>
            ))}
          </ul>
        </Row>
      )}

      <Figures stats={brief.stats} />
      {onOpen && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-ink-800 pt-3">
          <button type="button" className="btn-ghost" onClick={onOpen} aria-label={`${tr('See why')}: ${brief.name}`}><Icon name="search" /> {tr('See why')}</button>
          {record?.followed > 0 && <span className="text-note text-slate-500">{tr('Advice you followed that was enough: {n} of {of}', { n: record.solved, of: record.followed })}</span>}
        </div>
      )}
    </article>
  );
}

const Row = ({ label, children }) => (
  <div className="grid gap-x-3 gap-y-1 border-t border-ink-800 pt-3 text-body leading-relaxed sm:grid-cols-[7rem_minmax(0,1fr)]">
    <span className="text-slate-500">{label}</span>
    <div className="min-w-0 break-words text-slate-300">{children}</div>
  </div>
);

function Figures({ stats }) {
  const entries = Object.entries(stats || {}).filter(([k, v]) => v != null && v !== '' && typeof v !== 'object' && !NOT_FIGURES.has(k));
  if (!entries.length) return null;
  const show = (k, v) => (typeof v === 'boolean' ? (v ? tr('yes') : tr('no')) : k === 'lastRunAt' || k === 'lastReleaseAt' ? <Ago ts={v} /> : typeof v === 'number' ? v.toLocaleString() : v);
  return (
    <details className="mt-auto border-t border-ink-800 pt-3 text-body">
      <summary className="cursor-pointer text-slate-500">{tr('Its figures')}</summary>
      <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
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
