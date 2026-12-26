import { budgetOutlook, budgetState, usageBreakdown } from '../core/costMeter.js';
import { notifyOnce } from '../db_iteration.js';
import { BaseManager } from './baseManager.js';
import { threshold } from './policy.js';
import { debounced, open } from './signals.js';

const HOUR = 3_600_000;
const now = (period) => (period === 'month' ? 'this month' : 'this day');
const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const inTime = (ms) => (ms < HOUR ? `${Math.max(1, Math.round(ms / 60_000))} minute(s)` : ms < 48 * HOUR ? `${Math.round(ms / HOUR)} hour(s)` : `${Math.round(ms / (24 * HOUR))} day(s)`);

/** What the work costs, against what may be spent. The limit stops everything: this one speaks before that, not after. */
export class CostsManager extends BaseManager {
  constructor() {
    super('Costs', { icon: 'cost', accent: 'amber', role: 'Budget, prices & pace' });
    this.answers.how_much_is_left = () => {
      const o = budgetOutlook();
      if (!o.limit) return { summary: `no limit is set. Tokens of ${now(o.period)}: ${big(o.tokens)}` };
      return { ...o, summary: `${o.pct}% of the budget of ${now(o.period)} is used${o.endsBefore ? `, and at this pace the rest ends in ${inTime(o.endsIn)}` : ', and at this pace it is enough'}` };
    };
    this.answers.what_costs_most = () => {
      const [first, second] = usageBreakdown({ groupBy: 'purpose', limit: 2 });
      return first ? { first, summary: `most of it goes to “${first.key}” (${big(first.tokens)} tokens in ${first.calls} calls)${second ? `, then to “${second.key}” (${big(second.tokens)})` : ''}` } : null;
    };
    const recompute = debounced(() => this.analyze(), 2000);
    for (const e of ['iteration.finished', 'agent.finished', 'budget.reached', 'config.changed']) this.on(e, recompute);
    this.every(10 * 60_000, () => this.analyze());
  }

  analyze() {
    const o = budgetOutlook();
    const when = now(o.period);
    const s = budgetState();
    const warnAt = threshold('budgetWarnPct');
    const [top] = usageBreakdown({ groupBy: 'purpose', limit: 1 });
    const stats = {
      tokensUsed: o.tokens, spent: s.cost || null, budgetPct: o.pct, hoursLeft: o.endsBefore ? Math.round((o.endsIn / HOUR) * 10) / 10 : null,
      usualTokens: o.usual, unpricedCalls: s.pricedModels ? s.unpricedCalls : null, costsMost: top?.key ?? null,
    };
    const recommendations = [];
    const budget = open('governance');
    const often = o.usual && o.tokens > 3 * o.usual && o.tokens > 50_000 ? Math.round(o.tokens / o.usual) : 0;
    let status = 'watching';
    let headline = o.limit ? `${o.pct}% of the budget of ${when} is used.` : `Tokens of ${when}: ${big(o.tokens)}. No limit is set.`;
    if (s.hardBreached) {
      status = 'alert';
      headline = `The budget of ${when} is finished: no run starts until it begins again.`;
      recommendations.push({ topic: 'budget:over', text: `Raise the budget, or wait: it begins again in ${inTime(o.renewsIn)}.`, action: budget });
    } else if (o.limit && (o.endsBefore || o.pct >= warnAt)) {
      status = 'alert';
      headline = o.endsBefore ? `At this pace the budget of ${when} ends in ${inTime(o.endsIn)}: too early.` : `${o.pct}% of the budget of ${when} is used.`;
      recommendations.push({ topic: 'budget:soon', text: `Decide now what happens when the budget ends: raise it, run fewer tasks at a time, or let the work stop${top ? `. Most of it goes to “${top.key}”` : ''}.`, action: budget });
      // Told once for each period: the page repeats it, a notice must not.
      if (this.changed('soon', s.since)) notifyOnce({ windowMs: 12 * HOUR, kind: 'system', severity: 'warn', title: 'The budget is about to end', body: headline, link: '#governance' });
    } else if (s.softBreached) {
      headline = `The warning level of the budget of ${when} is reached.`;
    } else if (often) {
      headline = `The tokens of ${when} are ${often} times the usual.`;
      recommendations.push({ topic: 'budget:spike', text: `Look at what uses so much more than usual${top ? `: “${top.key}” comes first` : ''}.`, action: budget });
    }
    if (!o.limit && s.cost > 0) recommendations.push({ topic: 'budget:none', text: 'The models cost money and there is no limit. Set one, so that a run that goes wrong cannot spend without end.', action: budget });
    if (s.pricedModels && s.unpricedCalls) recommendations.push({ topic: 'budget:unpriced', text: `${s.unpricedCalls} call(s) went to models without a price, so the cost shown is less than the real one.`, action: budget });
    this.setBrief({ status, headline, stats, recommendations });
  }
}
