import { listProposals, listRuns } from '../db.js';
import { modelOutcomeLedger } from '../core/modelOutcomes.js';
import { BaseManager } from './baseManager.js';
import { objectiveFor, recentMetrics } from './measures.js';
import { threshold } from './policy.js';
import { bootBlocker, debounced, open, short } from './signals.js';

/** Which agents bring work home, on what, and why the others do not. */
export class InsightsManager extends BaseManager {
  constructor() {
    super('Insights', { icon: 'bulb', accent: 'sky', role: 'Effectiveness & focus' });
    this.answers.agents_failing_verification = () => {
      const agents = this.failingVerification();
      return agents.length ? { agents, summary: `verification failures concentrate in ${agents.map((a) => `${a.agent} (${a.failed})`).join(', ')}` } : null;
    };
    this.answers.why_no_output = () => this.whyNoOutput();
    this.answers.who_works_best = () => {
      const [best] = this.ranking().filter((a) => a.decided >= threshold('minCases'));
      return best ? { ...best, summary: `${best.agentId}: ${best.effectiveness}% of its ${best.decided} decided proposals landed` } : null;
    };
    const recompute = debounced(() => this.analyze());
    for (const e of ['proposal.created', 'proposal.approved', 'proposal.rejected', 'agent.finished', 'manager.message']) this.on(e, recompute);
  }

  /** Which agents the failed verifications belong to, worst first. */
  failingVerification(proposals = this._recent()) {
    const by = {};
    for (const p of proposals) if (p.status === 'failed' && p.agentId) by[p.agentId] = (by[p.agentId] || 0) + 1;
    return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([agent, failed]) => ({ agent, failed }));
  }

  _recent() {
    const since = Date.now() - threshold('judgeDays') * 86_400_000;
    return listProposals({ limit: 300 }).filter((p) => (p.updatedAt ?? p.createdAt) >= since);
  }

  ranking() {
    return recentMetrics().byAgent.map((a) => {
      const decided = a.applied + a.rejected;
      return { ...a, decided, effectiveness: decided ? Math.round((a.applied / decided) * 100) : null };
    }).sort((a, b) => (b.effectiveness ?? -1) - (a.effectiveness ?? -1));
  }

  /** Runs that broke and runs that found nothing look the same from outside, and the cure is the opposite. */
  whyNoOutput() {
    const runs = listRuns(20).filter((r) => r.status !== 'running');
    if (!runs.length) return null;
    const broken = runs.filter((r) => r.status === 'error');
    if (broken.length * 2 >= runs.length) {
      const causes = {};
      for (const r of broken) { const c = short(r.error || 'no reason recorded', 80); causes[c] = (causes[c] || 0) + 1; }
      const [cause, times] = Object.entries(causes).sort((a, b) => b[1] - a[1])[0];
      return {
        broken: broken.length, runs: runs.length, cause,
        summary: `${broken.length} of the last ${runs.length} broke before finishing, ${times} with “${cause}”`,
        advice: 'Fix what stops the runs first: changing the objectives would not help.',
      };
    }
    return {
      broken: broken.length, runs: runs.length, cause: null,
      summary: `${runs.length - broken.length} of the last ${runs.length} finished normally and found nothing to propose`,
      advice: 'The agents work but propose nothing: widen their objectives, or the files they may look at, on the Fleet page.',
    };
  }

  analyze() {
    const least = threshold('minCases');
    const ranked = this.ranking();
    const judged = ranked.filter((a) => a.decided >= least); // two or three cases are chance, not a habit
    const best = judged[0];
    const worst = judged.at(-1);
    const all = this._recent();
    const hits = {};
    for (const p of all) for (const f of p.paths) hits[f] = (hits[f] || 0) + 1;
    const hotFiles = Object.entries(hits).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([path, n]) => ({ path, n }));
    const stats = {
      bestAgent: best ? { id: best.agentId, effectiveness: best.effectiveness } : null,
      worstAgent: worst ? { id: worst.agentId, effectiveness: worst.effectiveness } : null,
      hotFiles,
      ranked: ranked.map((a) => ({ id: a.agentId, proposals: a.proposals, applied: a.applied, effectiveness: a.effectiveness })),
    };
    const recommendations = [];
    const blocker = bootBlocker(this);
    if (worst && worst.effectiveness < threshold('effectiveness')) {
      const agent = worst.agentId;
      if (blocker) {
        // Every agent loses on a program that does not start, and an agent switched off stays off.
        recommendations.push({
          topic: `confounded:${agent}`,
          text: `${agent} lands almost nothing (${worst.effectiveness}%), but ${blocker.from} reports the application does not start — ` +
            `these rankings are confounded until startup is fixed. Not a reason to disable anything yet.`,
          action: open('workbench'),
        });
      } else {
        const better = objectiveFor(agent);
        if (better) {
          recommendations.push({
            topic: `objective:${agent}`, action: { do: 'agent_objective', agent, added: better.added },
            text: `Give ${agent} the objective that its own results suggest: “${better.added}”`,
          });
        }
        recommendations.push({ topic: `disable:${agent}`, text: `The ${agent} agent's proposals are almost always rejected — refine its objective or disable it.`, action: { do: 'agent_off', agent } });
      }
    }
    if (hotFiles[0]?.n >= 3) recommendations.push({ topic: `hot:${hotFiles[0].path}`, text: `${hotFiles[0].path} attracts the most proposals — it may be a genuine hotspot worth a focused pass.`, action: open('health') });

    // Which model lands which kind of work: said with the numbers behind it, or not at all.
    const ledger = modelOutcomeLedger({ limit: 40 }).filter((s) => s.decided >= least);
    stats.models = ledger.slice(0, 8).map((s) => ({ model: s.model, role: s.role, genre: s.genre, landed: s.landed, decided: s.decided }));
    const weakest = [...ledger].sort((a, b) => b.failed / b.decided - a.failed / a.decided)[0];
    if (weakest && weakest.failed * 2 >= weakest.decided) {
      const kind = weakest.genre === '*' ? weakest.role : weakest.genre;
      recommendations.push({ topic: `model:${weakest.model}:${kind}`, text: `${weakest.model} failed ${weakest.failed} of ${weakest.decided} “${kind}” tasks — a stronger model for that kind of work would pay off.`, action: open('models') });
    }

    let status = 'watching';
    let headline = best
      ? `${best.agentId} is most effective (${best.effectiveness}% landed). ${hotFiles.length} hotspot file(s) identified.`
      : 'Gathering data — no decided proposals yet to rank agents by.';
    // Only a brief in alarm reaches the planner: the answer to Quality is said out loud while Quality needs it.
    if (this.requestFrom('Quality', 'agents_failing_verification')) {
      const failing = this.failingVerification(all);
      if (failing.length) {
        const list = failing.map((a) => `${a.agent} (${a.failed})`).join(', ');
        stats.failingVerification = failing.map((a) => `${a.agent} ${a.failed}`).join(', ');
        headline = `Verification failures concentrate in ${list} — answering Quality.`;
        recommendations.unshift({ topic: `failing:${failing[0].agent}`, text: `${failing[0].agent} accounts for ${failing[0].failed} failed verification(s): narrow that objective before touching the others.`, action: open('fleet') });
        if (!blocker) status = 'alert';
      }
    }
    this.setBrief({
      status, headline, stats, recommendations,
      decided: blocker ? [`Not ranking the agents while ${blocker.from} reports that the application does not start.`] : [],
    });
  }
}
