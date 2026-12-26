import { listIterations } from '../db_iteration.js';
import { listRuns } from '../db.js';
import { controller } from '../core/controller.js';
import { BaseManager } from './baseManager.js';
import { backlogForecast, costPerChange, recentMetrics } from './measures.js';
import { threshold } from './policy.js';
import { bootBlocker, debounced, failureStreak, open, short } from './signals.js';

const QUIET_MS = 6 * 3_600_000;

/** How much gets done, when it will be finished and what a change costs. */
export class ThroughputManager extends BaseManager {
  constructor() {
    super('Throughput', { icon: 'bolt', accent: 'amber', role: 'Fleet velocity & cost' });
    this.answers.when_will_it_end = () => {
      const f = backlogForecast();
      if (!f.open) return { ...f, summary: 'the backlog is empty' };
      if (f.days) return { ...f, summary: `${f.open} entries left, about ${f.days} day(s) at the pace of the last ${f.over}` };
      return { ...f, summary: `not at this pace: ${f.addedPerDay} entries come in a day and ${f.donePerDay} are done` };
    };
    this.answers.what_a_change_costs = () => {
      const c = costPerChange();
      return c.landed ? { ...c, summary: `${c.tokensEach.toLocaleString('en')} tokens for each change that landed, over the last 8 weeks` } : null;
    };
    const recompute = debounced(() => this.analyze());
    for (const e of ['agent.finished', 'proposal.created', 'agent.started', 'iteration.finished']) this.on(e, recompute);
  }

  analyze() {
    const m = recentMetrics();
    const perRun = m.runs.total ? (m.totals.proposals / m.runs.total).toFixed(2) : '0';
    const pace = backlogForecast();
    const cost = costPerChange();
    const stats = {
      runs: m.runs.total,
      proposals: m.totals.proposals,
      proposalsPerRun: Number(perRun),
      avgRunSec: Math.round(m.runs.avgDurationMs / 1000),
      tokens: m.runs.tokensIn + m.runs.tokensOut,
      llmCalls: m.runs.llmCalls,
      recent6h: m.timeline.slice(-6).reduce((a, b) => a + b.proposals, 0),
      tokensPerChange: cost.tokensEach,
      entriesPerDay: pace.donePerDay,
      backlogDaysLeft: pace.days,
    };
    let status = 'watching';
    let headline = `${m.totals.proposals} proposals across ${m.runs.total} runs · ${perRun}/run · avg ${stats.avgRunSec}s.`;
    const recommendations = [];
    const decided = [];
    let asking = false;
    let wondering = false;
    if (m.runs.total >= 3 && m.totals.proposals === 0) {
      status = 'alert';
      const upstream = bootBlocker(this) || failureStreak(this);
      if (upstream) {
        headline =
          `${m.runs.total} runs, zero proposals. ${upstream.from} says why: “${short(upstream.headline, 110)}” — ` +
          `the cause is upstream of velocity, not in the objectives.`;
        decided.push(`Not blaming the objectives while ${upstream.from} reports a cause upstream.`);
      } else {
        const why = this.ask('Insights', 'why_no_output', { runs: m.runs.total }, { title: 'Why do the runs end without a proposal?' });
        asking = true;
        headline = why.reply
          ? `${m.runs.total} runs, zero proposals — ${why.reply.summary}.`
          : `${m.runs.total} runs, zero proposals — agents are exploring but never committing.`;
        if (why.reply) recommendations.push({ text: why.reply.advice, action: open(why.reply.cause ? 'runs' : 'fleet') });
      }
    } else if (stats.avgRunSec > threshold('slowRunSeconds')) {
      headline = `Runs are slow (avg ${stats.avgRunSec}s) — the model is CPU-bound. ${m.totals.proposals} proposals so far.`;
      recommendations.push({ text: 'A smaller model, or one that fits in the GPU, would shorten every run: see the Models page.', action: open('models') });
    } else if (pace.open && this._quiet()) {
      const why = this.ask('Operations', 'why_nothing_runs', {}, { title: 'Why has nothing run for hours?', severity: 'info' });
      wondering = true;
      headline = why.reply ? `Nothing has run for 6 hours, with ${pace.open} entries waiting: ${why.reply.summary}.` : `Nothing has run for 6 hours, with ${pace.open} entries waiting.`;
    }
    if (pace.open && pace.done >= 3 && pace.days === null) {
      recommendations.push({ text: `The backlog grows faster than it is worked: ${pace.addedPerDay} entries a day come in, ${pace.donePerDay} are done. Let ISL look for less new work, or close what no longer matters.`, action: open('backlog') });
    }
    const [before, last] = halves(cost.steps);
    if (before && last && last > before * 1.5) {
      stats.costGrowth = Math.round((last / before) * 10) / 10;
      recommendations.push({ text: `A change that lands now takes ${stats.costGrowth} times the tokens it used to: runs that come to nothing are paid too.`, topic: 'cost-growth', action: open('telemetry') });
    }
    if (!asking) this.withdraw('Insights', 'why_no_output');
    if (!wondering) this.withdraw('Operations', 'why_nothing_runs');
    this.setBrief({ status, headline, stats, recommendations, decided });
  }

  _quiet() {
    const s = controller.state();
    const last = Math.max(listRuns(1)[0]?.startedAt ?? 0, listIterations(1)[0]?.startedAt ?? 0);
    return !s.running && !!last && Date.now() - last > QUIET_MS;
  }
}

/** What a change cost in the first weeks and in the last two, only where some landed in both. */
function halves(steps) {
  const each = (list) => { const n = list.reduce((a, s) => a + s.landed, 0); return n >= 3 ? list.reduce((a, s) => a + s.tokens, 0) / n : null; };
  return [each(steps.slice(0, -2)), each(steps.slice(-2))];
}
