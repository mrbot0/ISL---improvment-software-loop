import { mayWrite } from '../agents/roles.js';
import { db, listAgents, listProposals } from '../db.js';
import { notifyOnce, pickFeatures, pickFunctionsToImprove } from '../db_iteration.js';
import { controller } from '../core/controller.js';
import { prioritise } from '../core/decisionNetwork.js';
import { asData } from '../core/untrusted.js';
import { goalProgress } from '../iteration/goal.js';
import { waitingSince } from './advice.js';
import { BaseManager } from './baseManager.js';
import { mayAct, threshold } from './policy.js';
import { bootBlocker, debounced, open, short } from './signals.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BETWEEN_MS = 60_000;

/** What matters most now, and who does it. The only manager that sends an agent to work. */
export class DirectorManager extends BaseManager {
  constructor() {
    super('Director', { icon: 'compass', accent: 'sky', role: 'Critical task & dispatch' });
    this.lastDispatch = 0;
    this.answers.what_matters_now = () => { const c = this.critical(); return { ...c, summary: c.why ? `${c.headline}. ${c.why}` : c.headline }; };
    this.answers.how_far_is_the_goal = () => {
      const g = goalProgress();
      if (!g) return { summary: 'the objective has no figure to reach: choose one on the Backlog page' };
      if (g.now === null) return { ...g, summary: 'nobody has measured it yet' };
      return { ...g, summary: g.reached ? `reached: it is at ${g.now}, the figure was ${g.target}` : `${g.pct}% of the way: it is at ${g.now} and has to get to ${g.target}` };
    };
    const recompute = debounced(() => this.analyze(), 600);
    for (const e of ['proposal.created', 'verify.finished', 'agent.finished', 'iteration.finished', 'proposal.rejected', 'proposal.applied', 'config.changed']) this.on(e, recompute);
    this.every(HOUR, () => { this.remind(); this.analyze(); });
  }

  /** The one thing that comes before the others. `owner` is the agent that can do it; null when it is up to a person. */
  critical() {
    const waiting = listProposals({ status: ['verified', 'failed', 'verifying'], limit: 200 });
    const count = (severity) => waiting.filter((p) => p.severity === severity).length;
    if (count('critical')) return { kind: 'review', headline: `Review the ${count('critical')} CRITICAL proposal(s) awaiting you`, owner: null, criticality: 'critical' };
    if (count('high') >= 3) return { kind: 'review', headline: `${count('high')} high-severity proposals need review`, owner: null, criticality: 'high' };
    // Before any improvement: a change made on a program that does not start cannot be checked, and would be judged on somebody else's fault.
    const blocker = bootBlocker(this);
    if (blocker) return { kind: 'unblock', headline: `Get the application starting again — ${short(blocker.detail || blocker.headline, 90)}`, owner: null, criticality: 'critical' };
    const on = listAgents().filter((a) => a.enabled && mayWrite(a)).map((a) => a.id); // an agent switched off stays off, and who only judges is not sent to repair
    if (!on.length) return { kind: 'staff', headline: 'Switch on at least one agent', owner: null, criticality: 'medium' };
    const { fleet } = controller.state();
    if (fleet.pending >= fleet.maxPending) return { kind: 'review', headline: `Make room: ${fleet.pending} proposals wait for a review, and nobody else is sent until there are fewer`, owner: null, criticality: 'medium' };
    return this.worthiest(on) ?? { kind: 'rest', headline: 'Everything worth a look has been looked at today', owner: null, criticality: 'low' };
  }

  /** What would do the most good and is likely to succeed, among what nobody has been sent to in the last day. */
  worthiest(on) {
    const sent = new Set(this.recall('sent', []).filter((s) => Date.now() - s.at < DAY).map((s) => s.ref));
    const candidates = [
      ...pickFunctionsToImprove(12).map((f) => ({ ref: `fn:${f.path}#${f.name}`, kind: 'improvement', title: `${f.path}#${f.name}`, file: f.path, complexity: f.complexity, fanIn: f.fanIn, todos: f.todos, failures: f.failures, why: '' })),
      ...pickFeatures(12).map((f) => ({ ref: `feat:${f.id}`, kind: 'feature', title: f.title, file: null, failures: f.failures, agent: f.agent, why: f.description || '', priority: f.priority })),
    ].filter((c) => !sent.has(c.ref));
    // A feature has no size to be weighed by: what counts is the place somebody gave it in the queue.
    const [best] = prioritise(candidates)
      .map((c) => ({ ...c, owner: on.includes(c.agent) ? c.agent : c.owner, worth: c.ev * (c.priority ? 1 + c.priority / 25 : 1) }))
      .filter((c) => on.includes(c.owner))
      .sort((a, b) => b.worth - a.worth);
    if (best) {
      return {
        kind: 'improve', ref: best.ref, owner: best.owner, criticality: 'medium', headline: `Send ${best.owner} to “${short(best.title, 90)}”`,
        why: `It is the most useful work that is likely to succeed: ${Math.round(best.likelihood * 100)}% of the changes of ${best.owner} land there`,
        instruction: `Look closely at what is named below, and propose the change that is worth most there. Nothing else.\n${asData([best.title, best.why].filter(Boolean).join('\n'), 'the backlog')}`,
      };
    }
    const last = new Map(db.prepare('SELECT agent_id, MAX(started_at) t FROM runs GROUP BY agent_id').all().map((r) => [r.agent_id, r.t]));
    // Its round is for the ones of ISL. A team that came in whole works when there is work for it: thirty more rounds a day
    // would only spend.
    const fromATeam = new Set(listAgents().filter((a) => a.custom?.plugin).map((a) => a.id));
    const [idle] = on.filter((id) => !fromATeam.has(id)).filter((id) => !sent.has(`agent:${id}`) && Date.now() - (last.get(id) ?? 0) > DAY).sort((a, b) => (last.get(a) ?? 0) - (last.get(b) ?? 0));
    return idle ? { kind: 'improve', ref: `agent:${idle}`, owner: idle, criticality: 'medium', headline: `Send ${idle} on its usual round`, why: 'It is the agent that has not worked for longest', instruction: null } : null;
  }

  analyze() {
    const crit = this.critical();
    const s = controller.state();
    const goal = goalProgress();
    const stats = {
      criticalTask: crit.headline,
      owner: crit.owner || 'you',
      criticality: crit.criticality,
      loopRunning: s.looping,
      iterating: s.running,
      goalPct: goal?.pct ?? null,
      waitingForDays: threshold('remindDays') ? waitingSince(threshold('remindDays')).length : null,
    };
    let status = crit.criticality === 'critical' ? 'alert' : crit.kind === 'rest' ? 'idle' : 'watching';
    let headline = `Critical task: ${crit.headline}.`;
    const recommendations = [];
    const decided = [];
    const needs = [];
    if (crit.kind === 'rest') headline = `${crit.headline}.`;
    if (crit.kind === 'unblock') {
      status = 'watching'; // the alarm is Workbench's: said twice, it would take two lines of every prompt
      decided.push('Nothing is being dispatched while the application does not start: a change built on a tree that does not run cannot be verified.');
      needs.push({ who: 'Workbench', what: 'The application starting again.' });
    }
    if (crit.owner && s.looping && !s.running) {
      if (!mayAct(this.name)) {
        recommendations.push({ topic: `send:${crit.ref}`, text: `${crit.headline}. ${crit.why}.`, action: { do: 'run_agent', agent: crit.owner, instruction: crit.instruction } });
      } else if (Date.now() - this.lastDispatch > BETWEEN_MS && this._send(crit)) {
        status = 'acting';
        headline = `Dispatching ${crit.owner}: ${crit.headline}.`;
      }
    }
    if (crit.kind === 'review') recommendations.push({ text: 'The critical task is yours: review the queued proposals.', action: open('proposals') });
    if (crit.kind === 'staff') recommendations.push({ text: 'Every agent is switched off, so there is nobody to send. Switch one on from the Fleet page.', action: open('fleet') });
    if (goal?.reached) {
      recommendations.push({ topic: `goal:${goal.measure}:${goal.target}`, text: `The objective is reached: the figure is at ${goal.now}, and ${goal.target} was asked. Choose the next one.`, action: open('backlog') });
      if (this.changed('goal', `${goal.measure}:${goal.target}`)) {
        notifyOnce({ windowMs: 30 * DAY, kind: 'system', severity: 'info', title: 'The objective of the project is reached', body: null, link: '#backlog' });
      }
    }
    this.setBrief({ status, headline, stats, recommendations, decided, needs: [...recommendations.map((r) => r.text), ...needs] });
  }

  _send(crit) {
    this.lastDispatch = Date.now();
    try {
      controller.runAgent(crit.owner, crit.instruction);
    } catch { return false; } // busy, or gone in the meantime
    this.keep('sent', [{ ref: crit.ref, at: Date.now() }, ...this.recall('sent', []).filter((x) => Date.now() - x.at < DAY)].slice(0, 100));
    this.did(`Sent ${crit.owner} to work: ${crit.headline}. ${crit.why}.`);
    this.send('broadcast', 'decision', { action: 'dispatch', agent: crit.owner, reason: crit.headline }, { severity: 'info', title: `Director dispatched ${crit.owner}` });
    this.log.info(`dispatched ${crit.owner} for the critical task: ${crit.headline}`);
    return true;
  }

  /** What has waited for days becomes a notification, once a day. Only how many: a notification is read also by who may not see the project. */
  remind() {
    const days = threshold('remindDays');
    const n = days ? waitingSince(days).length : 0;
    if (!n) return;
    notifyOnce({ windowMs: DAY, kind: 'system', severity: 'warn', title: 'Something has been waiting for you for days', body: `${n} request(s) of the managers have waited more than ${days} day(s). They are on the Managers page.`, link: '#managers' });
  }
}
