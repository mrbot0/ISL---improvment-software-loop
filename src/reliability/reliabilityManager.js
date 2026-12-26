import { BaseManager } from '../managers/baseManager.js';
import { computeMetrics, updateAgent, getAgent } from '../db.js';
import { listIterations } from '../db_iteration.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { IMPROVEMENT_SIGNALS } from '../core/answerShapes.js';
import { llmJson } from '../iteration/llm.js';
import { briefingFor } from '../context/fleetBriefing.js';
import { controller } from '../core/controller.js';
import { remember } from '../memory/memoryDb.js';
import { lessonFor } from '../memory/lessons.js';
import { lessonsNotLanding } from '../memory/lessonImpact.js';
import { managerOf } from '../core/modelAssignments.js';
import { getProposal } from '../db.js';
import {
  recordError,
  recordAnomaly,
  resolveAnomalies,
  errorClusters,
  errorsByAgent,
  countErrors,
  countAnomalies,
  listAnomalies,
  listErrors,
  listSignals,
  upsertSignal,
  expireSignals,
  setSignalStatus,
  getSignal,
} from './reliabilityDb.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const TWIN_MS = 2000; // a failure and the log line about it arrive within this
const short = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const pct = (x) => `${Math.round((x ?? 0) * 100)}%`;

/**
 * The Reliability Manager — the platform's self-monitoring layer.
 *
 * Everything the other agents get wrong flows here: raised errors, failed
 * verifications, failed applies, and iterations that fail or behave strangely.
 * It clusters those into recurring signatures, flags anomalies (an agent that
 * never produces output, a phase that keeps failing, a verification pass-rate
 * collapse), and distils the patterns into concrete improvement signals for
 * tuning the fleet. Three internal "agents" cooperate under it:
 *   • collector  — captures + normalises every error into a clusterable signature
 *   • detective  — spots anomalous runs the raw error stream doesn't show
 *   • advisor    — turns clusters + stats into recommendations (LLM-assisted)
 */
export class ReliabilityManager extends BaseManager {
  constructor() {
    super('Reliability', { icon: 'health', accent: 'rose', role: 'Agent errors, anomalies & self-improvement' });
    this.failureStreak = 0;
    this._handed = new Map(); // lessons given to another manager: code → manager
    this.emptyStreak = 0; // runs in a row that ended without changing a file
    this._last = null; //     the last failure seen, and through which channel
    this.answers.what_is_failing = () => {
      const [top] = errorClusters({ sinceMs: Date.now() - DAY, limit: 1 });
      if (!top) return null;
      const who = top.agents.length ? ` (${top.agents.join(', ')})` : '';
      return {
        count: top.count, sample: top.sample, agents: top.agents,
        summary: `The most common error of the last day, seen ${top.count} time(s)${who}: “${short(top.sample)}”`,
        advice: `Start from the most common error${who}: “${short(top.sample, 100)}”`,
      };
    };

    // collector: capture every error-shaped event.
    this.on('agent.error', (e) => this.collect({ source: e.agentId || 'agent', agentId: e.agentId, runId: e.runId, category: 'error', message: e.error || 'agent error' }));
    this.on('proposal.apply_failed', (e) => this.collect({ source: 'apply', agentId: e.agentId, category: 'apply', message: e.error || 'apply failed' }));
    this.on('log.error', (e) => {
      // Ignore our own noise; capture everything else.
      if (String(e.source || '').startsWith('manager:Reliability')) return;
      this.collect({ source: e.source || 'log', agentId: e.agentId, runId: e.runId, category: 'error', message: e.message }, 'log');
    });
    this.on('verify.finished', (e) => {
      if (e.ok === false) this.collect({ source: 'verifier', agentId: e.agentId, runId: e.runId, category: 'verify', message: e.failed ? `verification failed at ${e.failed}` : 'verification failed' });
    });

    // detective: iteration outcomes → streaks + anomalies.
    this.on('iteration.finished', (e) => this.onIteration(e));
    // learner: turn rejections into shared-memory pitfalls the agents will read.
    this.on('proposal.rejected', (e) => this.learnFromRejection(e));
    for (const ev of ['iteration.finished', 'verify.finished', 'proposal.rejected', 'control.loop']) this.on(ev, () => this.analyze());
  }

  /**
   * Record an error, for the clusters. It is not taught to anybody: what an agent can learn from comes
   * from a judged run, through `lessonFor`.
   *
   * Whoever fails usually says it twice, with an event and with a log line that quotes it. Counting
   * both doubled every failure in the health score, so the second one within a moment is skipped.
   */
  collect(err, channel = 'event') {
    try {
      const said = String(err.message || '');
      const last = this._last;
      const twin = last && last.channel !== channel && Date.now() - last.at < TWIN_MS && (said.includes(last.said) || last.said.includes(said));
      this._last = twin ? null : { said, channel, at: Date.now() };
      if (!twin) recordError(err);
    } catch {
      /* the project DB may be between switches */
    }
  }

  learnFromRejection(e = {}) {
    try {
      const p = e.proposalId ? getProposal(e.proposalId) : null;
      const agentId = e.agentId || p?.agentId || null;
      const reason = e.note || p?.reviewNote || 'rejected in review';
      const title = p?.title || e.title || 'a proposed change';
      remember({
        scope: agentId ? `agent:${agentId}` : 'global',
        kind: 'pitfall',
        title: `Rejected: ${String(title).slice(0, 110)}`,
        content: `Why: ${String(reason).slice(0, 180)}. Avoid proposing this kind of change.`,
        source: 'reliability:rejection',
      });
    } catch {
      /* best-effort */
    }
  }

  onIteration(e = {}) {
    const failure = e.failure;
    if (failure && failure.kind && failure.kind !== 'interruption') {
      this.failureStreak++;
      this.collect({
        source: 'iteration',
        iterationId: e.iterationId,
        category: 'failure',
        severity: 'error',
        message: failure.title || failure.code || 'iteration failed',
        detail: failure,
      });
      // Learn from the failure — but only when there IS a lesson. Restating the failure's own title
      // back to the fleet ("Iteration failure: Implementation error") taught nothing and crowded out
      // the lessons that do.
      const lesson = lessonFor(failure);
      if (lesson) remember(lesson);
      this.emptyStreak = failure.code === 'empty' ? this.emptyStreak + 1 : 0;
      if (this.emptyStreak >= 2) {
        resolveAnomalies(['no_output']);
        recordAnomaly({ kind: 'no_output', iterationId: e.iterationId, message: `${this.emptyStreak} runs in a row ended without changing a file` });
      }
      if (this.failureStreak >= 3) {
        // One open anomaly that says how long the streak is now, not one for each run of it.
        resolveAnomalies(['repeated_failure']);
        recordAnomaly({
          kind: 'repeated_failure',
          iterationId: e.iterationId,
          severity: 'critical',
          message: `${this.failureStreak} consecutive iterations failed`,
          detail: failure,
        });
      }
    } else if (failure) {
      // Interrupted, not judged: it counts neither as a failure nor as a success.
      this._last = failure.title ? { said: failure.title, channel: 'event', at: Date.now() } : null;
    } else if (e.status === 'committed') {
      // A change that landed ends both streaks; nothing else ever closed these, so one bad evening kept
      // this manager in alarm for good.
      this.failureStreak = 0;
      this.emptyStreak = 0;
      resolveAnomalies(['repeated_failure', 'no_output']);
    }
  }

  /**
   * A lesson that is taught and changes nothing goes to the manager of the agent that keeps making the
   * mistake: it can put a stronger model on the work, and it puts the rest in front of a person.
   */
  handOverLessons(stuck) {
    const now = new Map();
    for (const l of stuck) {
      const owner = managerOf(l.agent) ?? 'Implementation';
      now.set(l.code, owner);
      const about = { code: l.code, title: l.title, agent: l.agent, verdict: l.verdict };
      const note = `It went from ${pct(l.before.rate)} to ${pct(l.after.rate)} of the runs.`;
      if (owner === this.name) this._takeLesson({ ...about, note });
      else {
        this.ask(owner, 'lesson_not_landing', about, {
          topic: l.code, detail: { note }, again: Infinity,
          title: `“${l.title}” is taught and keeps happening${l.agent ? ` to ${l.agent}` : ''}. What can you change?`,
        });
      }
    }
    for (const [code, owner] of this._handed) {
      if (now.get(code) === owner) continue;
      if (owner === this.name) this._lessons.delete(code);
      else this.withdraw(owner, 'lesson_not_landing', code);
    }
    this._handed = now;
  }

  /**
   * Deterministic advisor pass: turn clusters + agent stats into signals, each
   * carrying a CONCRETE, APPLICABLE patch where one is safe to derive.
   *
   * It runs at every event, so three things matter more than the advice itself: two different problems
   * must not overwrite each other (`topic`), one the operator has answered must not come straight back
   * (`quietMs`), and one that is over must leave the list.
   */
  deriveSignals(stuckLessons = []) {
    const stillTrue = [];
    const advise = (s) => {
      const id = upsertSignal({ quietMs: 7 * DAY, ...s });
      if (id) stillTrue.push(id);
    };
    const clusters = errorClusters({ sinceMs: Date.now() - 7 * DAY, limit: 10 });
    for (const c of clusters) {
      if (c.count >= 3) {
        advise({
          agentId: c.agents[0] || null,
          kind: 'reliability',
          topic: `error:${c.signature}`,
          quietMs: 0, // answering it closes the errors: if there is a cluster again, they came back
          recommendation: `Recurring error (${c.count}×): "${c.sample?.slice(0, 140)}". Needs investigation${c.agents.length ? ` in ${c.agents.join(', ')}` : ''}.`,
          evidence: c.signature,
          confidence: Math.min(95, 50 + c.count * 5),
          applyTo: 'none', // a recurring error needs a human/agent to diagnose the root cause
        });
      }
    }

    for (const l of stuckLessons) {
      advise({
        agentId: l.agent,
        kind: 'lesson',
        topic: `lesson:${l.code}`,
        recommendation: `“${l.title}” has been taught for ${l.after.runs} run(s) and changes nothing. Look for a cause the agent cannot act on: a tool that refuses its edits, a guard that is too strict, a difference in the environment.`,
        evidence: `${pct(l.before.rate)} of the runs before, ${pct(l.after.rate)} after`,
        confidence: l.verdict === 'not-landing' ? 85 : 65,
        applyTo: 'none',
      });
    }

    const m = computeMetrics();
    for (const a of m.byAgent || []) {
      const decided = a.applied + a.rejected;
      if (decided < 3) continue;
      const agent = getAgent(a.agentId);
      if (agent?.enabled === false) continue; // nothing left to advise about
      const ratio = a.applied / decided;
      if (ratio < 0.1) {
        advise({
          agentId: a.agentId,
          kind: 'disable',
          topic: 'rejections',
          recommendation: `The ${a.agentId} agent's proposals are rejected ${Math.round((a.rejected / decided) * 100)}% of the time — disable it until its objective is reworked.`,
          evidence: `applied ${a.applied} / rejected ${a.rejected}`,
          confidence: 80,
          applyTo: 'agent',
          patch: { enabled: false },
        });
      } else if (ratio < 0.25 && (agent?.maxProposals ?? 2) > 1) {
        advise({
          agentId: a.agentId,
          kind: 'objective',
          topic: 'rejections',
          recommendation: `The ${a.agentId} agent is rejected ${Math.round((a.rejected / decided) * 100)}% of the time — cap it at 1 proposal per run so it only proposes its most confident change.`,
          evidence: `applied ${a.applied} / rejected ${a.rejected}`,
          confidence: 70,
          applyTo: 'agent',
          patch: { maxProposals: 1 },
        });
      }
    }

    const { passed, failed, passRate } = m.verification || {};
    if (passRate != null && passRate < 50 && passed + failed >= 4) {
      advise({
        agentId: null,
        kind: 'reliability',
        topic: 'pass-rate',
        recommendation: `Verification pass rate is ${passRate}% — the fleet is producing broken changes. Reduce parallelism to 1 and the batch to 2 improvements until quality recovers.`,
        evidence: `${passed} passed / ${failed} failed`,
        confidence: 75,
        applyTo: 'control',
        patch: { parallelism: 1, improvements: 2 },
      });
    }
    expireSignals(stillTrue);
  }

  analyze() {
    let stats;
    try {
      const sinceDay = Date.now() - DAY;
      const clusters = errorClusters({ sinceMs: Date.now() - 7 * DAY, limit: 8 });
      const byAgent = errorsByAgent({ sinceMs: sinceDay });
      const anomalies = listAnomalies({ onlyOpen: true, limit: 50 });
      const errors24h = countErrors({ sinceMs: sinceDay });
      const openAnoms = countAnomalies({ sinceMs: 0 });
      const iters = listIterations(20);
      const failed = iters.filter((i) => i.failure && i.failure.kind && i.failure.kind !== 'interruption').length;
      const health = Math.max(0, 100 - errors24h * 3 - openAnoms * 8 - failed * 5);
      const stuck = lessonsNotLanding();
      this.handOverLessons(stuck);
      this.deriveSignals(stuck);
      const signals = listSignals({ status: 'open', limit: 20 });
      stats = {
        errors24h,
        openAnomalies: openAnoms,
        clusters: clusters.length,
        topCluster: clusters[0] ? { signature: clusters[0].sample?.slice(0, 80), count: clusters[0].count } : null,
        failedIterations: failed,
        openSignals: signals.length,
        health,
        worstAgent: byAgent[0] ? { agent: byAgent[0].agent, errors: byAgent[0].count } : null,
      };

      let status = 'idle';
      let headline = `No agent errors in the last 24h. Fleet reliability ${health}/100.`;
      stats.lessonsNotLanding = stuck.length;
      const recommendations = signals.slice(0, 3).map((s) => s.recommendation);
      if (anomalies.some((a) => a.severity === 'critical') || this.failureStreak >= 3) {
        status = 'alert';
        headline = `Reliability alert: ${this.failureStreak >= 3 ? `${this.failureStreak} consecutive failed iterations` : 'critical anomaly detected'}. ${errors24h} error(s) in 24h.`;
      } else if (errors24h > 0 || openAnoms > 0) {
        status = 'watching';
        headline = `${errors24h} error(s)/24h across ${clusters.length} pattern(s), ${openAnoms} open anomaly(ies). Reliability ${health}/100.`;
      }
      this.setBrief({ status, headline, stats, recommendations });
    } catch {
      this.setBrief({ status: 'idle', headline: 'Reliability monitor initialising…', stats: {} });
    }
  }
}

/* ------------------------------ report + advisor -------------------------- */

export function reliabilityReport() {
  const sinceDay = Date.now() - DAY;
  return {
    errors24h: countErrors({ sinceMs: sinceDay }),
    clusters: errorClusters({ sinceMs: Date.now() - 7 * DAY, limit: 20 }),
    byAgent: errorsByAgent({ sinceMs: sinceDay }),
    anomalies: listAnomalies({ onlyOpen: true, limit: 50 }),
    recentErrors: listErrors({ limit: 60 }),
    signals: listSignals({ status: 'open', limit: 40 }),
  };
}

export { setSignalStatus };

const AGENT_IDS = ['security', 'tests', 'performance', 'quality', 'frontend', 'services', 'workbench', 'resilience', 'compliance', 'docs', 'infra', 'refactor', 'ux'];

const ADVISOR_SYSTEM = `You are the Reliability Advisor for a fleet of autonomous code-improvement agents.
Given clusters of recurring errors and per-agent failure statistics, produce concrete, APPLICABLE
fixes to the agents themselves and the run parameters. Each fix carries a machine-applicable patch.
Return ONLY JSON:
{"signals":[{"agentId":"id or null","kind":"objective|scope|prompt|reliability|disable","recommendation":"one line","evidence":"the data","confidence":0-100,"applyTo":"agent|control|manager|none","patch":{...}}]}
- applyTo "agent": patch may set {"objective":"a rewritten objective for this agent","maxProposals":1-3,"enabled":true|false}. When an agent's proposals are rejected a lot, prefer REWRITING its objective to be narrower/clearer.
- applyTo "control": patch may set {"parallelism":1-4,"improvements":0-6,"features":0-4} to steady the loop.
- applyTo "manager": patch is {"manager":"ManagerName","enabled":false} to pause a misbehaving manager.
- applyTo "none": no patch — the fix needs a human (e.g. a recurring root-cause error).
Valid agent ids: ${AGENT_IDS.join(', ')}. Be specific and grounded. Max 8 signals.`;

/** On-demand LLM distillation of applicable improvement signals from the error data. */
export async function distillImprovements({ signal } = {}) {
  const report = reliabilityReport();
  /*
   * The advisor was reasoning about failures in an application it had never been described. "Agent
   * X keeps failing on services/" is a different diagnosis once you know those are extracted
   * microservices whose outage must never block user access — and once you know the fleet has
   * already been caught assuming models that do not exist.
   */
  const briefing = briefingFor('manager', { includeSituation: false });
  const user = (briefing ? `${briefing}

` : '') + `ERROR CLUSTERS\n${JSON.stringify(report.clusters.slice(0, 12), null, 2)}\n\nERRORS BY AGENT\n${JSON.stringify(report.byAgent, null, 2)}\n\nOPEN ANOMALIES\n${JSON.stringify(report.anomalies.slice(0, 12), null, 2)}`;
  const r = await llmJson({ purpose: 'reliability', system: ADVISOR_SYSTEM, user, temperature: 0.3, schema: IMPROVEMENT_SIGNALS, signal });
  const out = Array.isArray(r.data?.signals) ? r.data.signals.slice(0, 8) : [];
  for (const s of out) {
    const applyTo = ['agent', 'control', 'manager', 'none'].includes(s.applyTo) ? s.applyTo : 'none';
    // Only accept patches for agents that exist.
    let patch = s.patch && typeof s.patch === 'object' ? s.patch : null;
    if (applyTo === 'agent' && (!s.agentId || !AGENT_IDS.includes(s.agentId))) continue;
    upsertSignal({
      agentId: s.agentId && AGENT_IDS.includes(s.agentId) ? s.agentId : null,
      kind: s.kind || 'reliability',
      recommendation: s.recommendation,
      evidence: s.evidence || null,
      confidence: s.confidence ?? null,
      applyTo,
      patch: applyTo === 'none' ? null : patch,
    });
  }
  emit('reliability.distilled', { produced: out.length });
  return { produced: out.length, signals: listSignals({ status: 'open', limit: 40 }) };
}

/**
 * Actually APPLY a signal's fix (on operator approval): update the agent, adjust
 * the run parameters, or pause a manager — not just mark it as advice. This is
 * what makes Reliability *fix* the fleet, not merely suggest changes to it.
 */
export async function applySignal(id) {
  const s = getSignal(id);
  if (!s) throw new Error(`Unknown signal #${id}`);
  if (s.status !== 'open') return { alreadyDone: true, signal: s };

  let applied = null;
  if (s.applyTo === 'agent' && s.agentId && s.patch) {
    if (!getAgent(s.agentId)) throw new Error(`Unknown agent: ${s.agentId}`);
    updateAgent(s.agentId, s.patch, { by: 'reliability', note: String(s.recommendation || '').slice(0, 300) });
    applied = `agent ${s.agentId} ← ${JSON.stringify(s.patch)}`;
  } else if (s.applyTo === 'control' && s.patch) {
    if (s.patch.parallelism != null) controller.setParallelism(s.patch.parallelism);
    if (s.patch.improvements != null || s.patch.features != null) {
      controller.setBatch({ improvements: s.patch.improvements, features: s.patch.features });
    }
    applied = `control ← ${JSON.stringify(s.patch)}`;
  } else if (s.applyTo === 'manager' && s.patch?.manager) {
    const { setManagerEnabled } = await import('../managers/index.js');
    if (!setManagerEnabled(s.patch.manager, s.patch.enabled !== false)) throw new Error(`Unknown manager: ${s.patch.manager}`);
    applied = `manager ${s.patch.manager} ${s.patch.enabled === false ? 'disabled' : 'enabled'}`;
  }

  setSignalStatus(id, 'applied');
  // Record the fix in shared memory so the fleet knows what was changed and why.
  if (applied) {
    remember({
      scope: s.agentId ? `agent:${s.agentId}` : 'global',
      kind: 'fix',
      title: `Applied fix: ${String(s.recommendation).slice(0, 110)}`,
      content: applied,
      source: 'reliability:applied',
    });
  }
  emit('reliability.applied', { id, applied });
  log.info('reliability', `applied signal #${id}${applied ? ' — ' + applied : ' (acknowledged, no auto-change)'}`);
  return { applied, signal: getSignal(id) };
}
