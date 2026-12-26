import { listIterations } from '../db_iteration.js';
import { BaseManager } from './baseManager.js';
import { failingChecks, passRateBy, recentMetrics } from './measures.js';
import { threshold } from './policy.js';
import { bootBlocker, debounced, open, short } from './signals.js';

/** Each kind of check that fails has its own cure. */
const cureOf = (check) =>
  /test|jest|vitest|pytest|regression/i.test(check) ? 'Run fewer things at a time, or a stronger model for that part: the code compiles and does something else.'
    : /lint|format|style|eslint|ruff|prettier/i.test(check) ? 'It is about form: put the rules of the project in the instructions of the agents.'
      : /build|compile|type|tsc|syntax|check/i.test(check) ? 'The code does not even compile: a stronger model helps more than another objective.'
        : 'Look at what it says in the last proposals that failed.';

/** Do the changes pass their checks, and is what passes worth approving? */
export class QualityManager extends BaseManager {
  constructor() {
    super('Quality', { icon: 'shield', accent: 'emerald', role: 'Verification, review & iteration quality' });
    this.answers.which_check_fails = () => {
      const [first, ...rest] = failingChecks();
      return first ? { checks: [first, ...rest], summary: `“${first.name}” stops ${first.share}% of the proposals that fail` } : null;
    };
    this.answers.where_it_fails = () => {
      const worst = passRateBy().areas.find((a) => a.failed && a.passed + a.failed >= threshold('minCases'));
      return worst ? { ...worst, summary: `${worst.name} is where the checks fail most: ${worst.rate}% pass, ${worst.failed} did not` } : null;
    };
    const recompute = debounced(() => this.analyze());
    for (const e of ['verify.finished', 'proposal.approved', 'proposal.rejected', 'proposal.applied', 'agent.finished', 'iteration.finished']) this.on(e, recompute);
  }

  analyze() {
    const m = recentMetrics();
    const least = threshold('minCases');
    const { passed, failed, passRate } = m.verification;
    const { applied, rejected } = m.totals;
    const decided = applied + rejected;
    const approvalRate = decided ? Math.round((applied / decided) * 100) : null;
    const since = Date.now() - threshold('judgeDays') * 86_400_000;
    const iters = listIterations(20).filter((i) => i.scores.total != null && i.startedAt >= since);
    const avgScore = iters.length ? Math.round(iters.reduce((a, b) => a + b.scores.total, 0) / iters.length) : null;
    const rolledBack = iters.filter((i) => i.rolledBack).length;
    const stats = { passRate, passed, failed, approvalRate, applied, rejected, avgIterationScore: avgScore, iterationsRolledBack: rolledBack };

    let status = 'watching';
    let headline = `Pass rate ${passRate ?? '—'}%, ${applied} landed${avgScore != null ? ` · avg iteration ${avgScore}/100` : ''}.`;
    const recommendations = [];
    const choices = [];
    const needs = [];
    let asking = false;
    const [check] = failingChecks();
    if (check) stats.mostFailedCheck = `${check.name} ${check.share}%`;
    const [where] = passRateBy().areas.filter((a) => a.passed + a.failed >= least);
    if (where) stats.weakestArea = `${where.name} ${where.rate}%`;

    if (avgScore != null && avgScore < threshold('iterationScore') && iters.length >= 3) {
      status = 'alert';
      headline = `Iteration quality low (avg ${avgScore}/100, ${rolledBack} rolled back) — the model is producing weak changes.`;
    } else if (passRate !== null && passRate < threshold('passRate') && passed + failed >= least) {
      // Said in alarm, this reaches the planner and tightens the objectives of agents that may have no fault.
      const blocker = bootBlocker(this);
      if (blocker) {
        headline =
          `Pass rate ${passRate}%, but ${blocker.from} reports the application does not start — ` +
          `verification is failing on a tree that does not run. Waiting for startup before judging the agents.`;
        recommendations.push({ text: `Do not re-tune the agents on this number — fix startup first: ${short(blocker.detail || blocker.headline, 140)}`, topic: 'startup-first', action: open('workbench') });
        choices.push('Not judging the agents on this pass rate until the application starts.');
        needs.push({ who: blocker.from, what: 'The application starting again.' });
      } else {
        status = 'alert';
        headline = `Only ${passRate}% of proposals pass verification — agents are producing broken changes.`;
        // Which agent, not only how many: the answer changes what is advised, never the state.
        const answer = this.ask('Insights', 'agents_failing_verification', { passRate }, { title: 'Which agents are failing verification?' });
        asking = true;
        const agents = answer.reply?.agents ?? [];
        if (agents.length) {
          headline =
            `Only ${passRate}% of proposals pass verification — it concentrates in ` +
            `${agents.map((a) => `${a.agent} (${a.failed})`).join(', ')}.`;
          recommendations.push({ text: `Insights answered: narrow ${agents[0].agent}'s objective first — it accounts for ${agents[0].failed} of the failed verifications.`, topic: `narrow:${agents[0].agent}`, action: open('fleet') });
        }
        if (check?.failed >= 3) recommendations.push({ text: `“${check.name}” is what stops most of them (${check.failed}). ${cureOf(check.name)}`, topic: `check:${check.name}`, action: open('proposals') });
        if (where && where.rate < passRate - 10) recommendations.push({ text: `It is worst in ${where.name}: ${where.rate}% pass there. Leave that part out of the scope until it gets better, or give it to another agent.`, topic: `area:${where.name}`, action: open('scope') });
      }
    } else if (approvalRate !== null && approvalRate < threshold('approvalRate') && decided >= least) {
      headline = `${approvalRate}% approval rate — proposals verify but you reject most of them.`;
    } else if (passRate !== null && passRate >= 80) {
      status = 'idle';
      headline = `Healthy: ${passRate}% verification pass rate, ${applied} landed.`;
    }
    if (approvalRate !== null && approvalRate < threshold('approvalRate') && decided >= least) {
      recommendations.push({ text: 'Approval rate is low — consider tightening agent objectives so they propose less speculative changes.', action: open('fleet') });
    }
    if (!asking) this.withdraw('Insights', 'agents_failing_verification');
    this.setBrief({ status, headline, stats, recommendations, decided: choices, needs: [...recommendations.map((r) => r.text), ...needs] });
  }
}
