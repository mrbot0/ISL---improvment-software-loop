import { getAllManagerBriefs } from '../db.js';
import { listRestartable } from '../db_iteration.js';
import { listReviewQueue } from '../core/reviewQueue.js';
import { called } from './reviewDuty.js';
import { getUser } from './users.js';
import { budgetState } from '../core/costMeter.js';
import { listQuestions } from '../context/contextDb.js';
import { listAnomalies } from '../reliability/reliabilityDb.js';
import { listDeployments } from '../deploy/dora.js';
import { requestNeeds } from '../deploy/requestKeeper.js';
import { unlandedWork } from '../iteration/parkWork.js';
import { effectiveModels, getDetected, modelsInUse } from '../core/models.js';
import { refreshIfStale, withoutModel } from '../core/modelAssignments.js';

/**
 * EVERYTHING THAT IS WAITING FOR A PERSON, IN ONE LIST.
 *
 * It was spread over eight pages, each with its own badge, and a loop stopped by an unanswered question
 * looked exactly like a loop with nothing to do. An entry says what is waiting, why it matters, and the
 * tab where it is decided. Nothing is decided here: the inbox reads the same tables as those pages, so
 * it cannot disagree with them.
 *
 * `urgent` is reserved for what makes the fleet stop or leaves a bad release out. If everything is
 * urgent the word is worth nothing.
 */
const RANK = { urgent: 0, soon: 1, whenever: 2 };
const oneLine = (s, max = 240) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * A sentence of ours, as it reads and as a template with its values: the interface translates the
 * template. Text written by a model or by a person has no template and is shown as it is.
 */
const say = (key, vars = {}) => ({ title: key.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ''), key, vars });

/** Without a model nothing in ISL works, and until now only the log said so. */
export function modelTrouble(detected) {
  if (!detected) return []; // nobody has looked yet
  const local = detected.activeProvider === 'ollama';
  const provider = local ? detected.providers.ollama : detected.providers.openaiCompat;
  const entry = (title, detail) => [{ id: 'models', kind: 'model', level: 'urgent', ...title, detail, at: detected.detectedAt, to: 'model-shelf' }];
  if (!provider) return entry(say('No model server is configured'), null);
  if (!provider.ok) return entry(say('The model server does not answer'), `${provider.host || provider.baseUrl}: ${provider.error}`);
  if (!detected.chatModels.length) return entry(say('No model is installed'), provider.host || provider.baseUrl);
  return [];
}

/** The models somebody chose and that are not on this computer: the work goes on with another, and it is better to know. */
export function missingModels() {
  const { default: base, chat, roles, embed } = effectiveModels();
  const gone = new Map([base, chat, ...Object.values(roles)].filter((m) => m.missing && m.missing !== m.model).map((m) => [m.missing, m.model]));
  const entry = (model, title) => ({ id: `model-missing:${model}`, kind: 'model', level: 'soon', ...title, detail: null, at: getDetected()?.detectedAt ?? null, to: 'models' });
  return [
    ...[...gone].map(([model, other]) => entry(model, say('{model} is not installed: {other} works in its place', { model, other }))),
    ...(embed.missing && embed.from !== 'default' ? [entry(embed.missing, say('{model} is not installed: the code is searched by words', { model: embed.missing }))] : []),
  ];
}

/** Who is expected to decide on a change, and by when. */
function forWhom({ assignedTo, dueAt }) {
  const person = assignedTo && getUser(assignedTo);
  return person ? { forUser: assignedTo, forName: called(person), dueAt } : {};
}

const SOURCES = {
  models: () => {
    const detected = getDetected();
    if (detected) refreshIfStale();
    return modelTrouble(detected);
  },

  missingModels,

  notApproved: () => modelsInUse().filter((m) => !m.approved).map(({ model, uses }) => ({
    id: `not-approved:${model}`, kind: 'model', level: 'urgent', ...say('The company has not approved {model}, and it is in use', { model }), detail: uses.join(', '), at: null, to: 'models',
  })),

  agentModels: () => withoutModel().map(({ agent, models }) => ({
    id: `agent-model:${agent}`, kind: 'model', level: 'soon', ...say('None of the models {agent} may use is installed', { agent }), detail: models.join(', '), at: getDetected()?.detectedAt ?? null, to: 'models',
  })),

  releases: () => listDeployments(25)
    .filter((d) => d.bakeStatus === 'breached' && !d.resolvedAt)
    .map((d) => ({ id: `release:${d.id}`, kind: 'release', level: 'urgent', ...say('Release {to} went wrong', { to: d.to }), detail: d.breachReason, at: d.ts, to: 'deploy' })),

  budget: () => {
    const b = budgetState();
    if (!b.hardBreached && !b.softBreached) return [];
    return [{ id: 'budget', kind: 'budget', level: b.hardBreached ? 'urgent' : 'soon', ...say(b.hardBreached ? 'The spending limit is reached' : 'Close to the spending limit'), detail: b.reason, at: null, to: 'telemetry' }];
  },

  reviews: () => listReviewQueue({ status: 'pending', limit: 100 })
    .map((r) => ({ id: `review:${r.id}`, kind: 'review', level: r.risk === 'high' || (r.dueAt && r.dueAt <= Date.now()) ? 'urgent' : 'soon', ...forWhom(r), ...(r.title ? { title: r.title } : say('Change from run #{id}', { id: r.iterationId })), detail: r.reasons.join(' · '), at: r.createdAt, to: 'review' })),

  questions: () => listQuestions()
    .filter((q) => !q.answer?.trim() || q.source === 'pending')
    .map((q) => ({ id: `question:${q.id}`, kind: 'question', level: 'soon', title: q.question, detail: q.rationale, at: q.updatedAt, to: 'context' })),

  managers: () => getAllManagerBriefs()
    .filter((b) => b.status === 'alert')
    .map((b) => ({ id: `manager:${b.name}`, kind: 'manager', level: 'soon', title: `${b.name}: ${b.headline || 'needs attention'}`, detail: (b.recommendations || [])[0], at: b.updatedAt, to: 'managers' })),

  runs: () => listRestartable(10)
    .map((r) => ({ id: `run:${r.id}`, kind: 'run', level: 'soon', ...say('Run #{id} ended badly and can be restarted', { id: r.id }), detail: r.failure?.title || r.failure?.reason || r.planTitle, at: r.finishedAt ?? r.startedAt, to: 'runs' })),

  // One entry for each kind: forty occurrences of the same anomaly are one thing to look at.
  anomalies: () => {
    const kinds = new Map();
    for (const a of listAnomalies({ onlyOpen: true, limit: 200 })) {
      const seen = kinds.get(a.kind);
      if (seen) seen.count++;
      else kinds.set(a.kind, { latest: a, count: 1 });
    }
    return [...kinds.values()].map(({ latest, count }) => ({
      id: `anomaly:${latest.kind}`, kind: 'anomaly', level: ['critical', 'error'].includes(latest.severity) ? 'soon' : 'whenever',
      title: latest.message, detail: count > 1 ? `seen ${count} times` : null, at: latest.ts, to: 'reliability',
    }));
  },

  request: () => {
    const r = requestNeeds();
    return r ? [{ id: `request:${r.number}`, kind: 'release', level: 'soon', ...say('Pull request {number} needs a person', { number: r.number }), detail: r.why, at: r.at, to: 'deploy' }] : [];
  },

  unreleased: () => {
    const w = unlandedWork();
    if (!w.ok || w.identical) return [];
    return [{ id: 'unreleased', kind: 'unreleased', level: 'whenever', ...say('Work on {from} is not in {into} yet', { from: w.workBranch, into: w.baseBranch }), detail: w.summary, at: null, to: 'deploy' }];
  },
};

/** Put entries in the order they should be read: by urgency, then the oldest wait first. */
export function sortInbox(items) {
  return [...items].sort((a, b) => RANK[a.level] - RANK[b.level] || (a.at ?? Infinity) - (b.at ?? Infinity) || a.id.localeCompare(b.id));
}

/**
 * @returns {{items: object[], counts: {urgent: number, soon: number, whenever: number}, unavailable: string[]}}
 *   `unavailable` names what could not be read: an inbox that is empty because a query failed must not
 *   look like one with nothing in it.
 */
export function collectInbox(sources = SOURCES) {
  const items = [];
  const unavailable = [];
  for (const [name, read] of Object.entries(sources)) {
    try {
      items.push(...read());
    } catch {
      unavailable.push(name);
    }
  }
  const counts = { urgent: 0, soon: 0, whenever: 0 };
  for (const i of items) {
    counts[i.level]++;
    i.forUser ??= null; // whoever can, unless it was given to one person
    i.title = oneLine(i.title);
    i.detail = i.detail ? oneLine(i.detail, 400) : null;
  }
  return { items: sortInbox(items), counts, unavailable };
}
