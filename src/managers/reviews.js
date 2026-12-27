import { ACTIVE_PROJECT_ID } from '../config.js';
import { listReviewQueue } from '../core/reviewQueue.js';
import { notifyOnce } from '../db_iteration.js';
import { can, sodCheck } from '../platform/rbac.js';
import { listUsers } from '../platform/users.js';
import { BaseManager } from './baseManager.js';
import { threshold } from './policy.js';
import { debounced, open, short } from './signals.js';

const DAY = 86_400_000;
const days = (ms) => Math.floor(ms / DAY);

/** Who may decide on a change: the right to, not being its author, and not having said yes already. */
export function whoCanDecide(item, users = listUsers()) {
  const said = new Set((item.approvals?.given || []).map((g) => String(g.by).trim().toLowerCase()));
  return users.filter((u) => u.status === 'active' && can(ACTIVE_PROJECT_ID, u, 'review.decide')
    && sodCheck({ authoredBy: item.authoredBy, decidedBy: u.email }).allowed && !said.has(u.email.toLowerCase()));
}
export const called = (u) => u.name?.trim() || u.email.split('@')[0];

/** How long each change has waited, who can decide it, and when to say so again. */
export class ReviewsManager extends BaseManager {
  constructor() {
    super('Reviews', { icon: 'check', accent: 'emerald', role: 'What waits for a decision' });
    this.answers.what_waits_longest = () => {
      const [first] = this.waiting();
      return first ? { id: first.id, days: days(Date.now() - first.createdAt), summary: `“${short(first.title, 90)}”, for ${days(Date.now() - first.createdAt)} day(s)` } : { summary: 'nothing is waiting for a review' };
    };
    this.answers.who_can_decide = () => {
      const [first] = this.waiting();
      if (!first) return { summary: 'nothing is waiting for a review' };
      const who = whoCanDecide(first);
      return { summary: who.length ? `on “${short(first.title, 70)}”: ${who.slice(0, 6).map(called).join(', ')}` : `nobody can decide on “${short(first.title, 70)}”` };
    };
    const recompute = debounced(() => this.analyze());
    for (const e of ['review.decided', 'iteration.finished', 'config.changed']) this.on(e, recompute);
    this.every(30 * 60_000, () => this.analyze());
  }

  /** The oldest first. */
  waiting() { return listReviewQueue({ status: 'pending', limit: 200 }).reverse(); }

  analyze() {
    const waiting = this.waiting();
    const least = threshold('reviewDays');
    const now = Date.now();
    const old = waiting.filter((r) => now - r.createdAt >= least * DAY);
    const users = waiting.length ? listUsers() : [];
    const stuck = waiting.filter((r) => whoCanDecide(r, users).length < Math.max(1, r.approvals?.missing || 1));
    const spent = listReviewQueue({ limit: 100 }).filter((r) => r.decidedAt && r.decision === 'review' && now - r.decidedAt < 30 * DAY).map((r) => r.decidedAt - r.createdAt).sort((a, b) => a - b);
    const usual = spent.length ? spent[Math.floor(spent.length / 2)] : null;
    const stats = {
      toDecide: waiting.length, oldestDays: waiting.length ? days(now - waiting[0].createdAt) : null, waitingTooLong: old.length, nobodyCanDecide: stuck.length,
      usualHours: usual === null ? null : Math.round((usual / 3_600_000) * 10) / 10, highRisk: waiting.filter((r) => r.risk === 'high').length,
    };
    const recommendations = [];
    let status = waiting.length ? 'watching' : 'idle';
    let headline = waiting.length ? `${waiting.length} change(s) wait for a decision, the oldest for ${stats.oldestDays} day(s).` : 'Nothing is waiting for a review.';
    if (stuck.length) {
      status = 'alert';
      headline = `Nobody can decide on ${stuck.length} change(s): there are fewer people with the right to than the approvals they need.`;
      recommendations.push({ topic: `stuck:${stuck[0].id}`, text: `Give one more person the right to decide: “${short(stuck[0].title, 80)}” cannot be approved by anybody who is here. Whoever wrote a change does not count.`, action: open('admin') });
    } else if (old.length) {
      recommendations.push({ topic: `old:${old[0].id}`, text: `Decide on “${short(old[0].title, 80)}”: it has waited ${days(now - old[0].createdAt)} days, and the code under it keeps changing.`, action: open('review') });
    }
    if (old.length && least) notifyOnce({ windowMs: DAY, kind: 'review', severity: 'warn', title: 'Some changes have been waiting for a review for days', body: `${old.length} change(s) have waited ${least} day(s) or more.`, link: '#review' });
    if (waiting.length >= 10) recommendations.push({ topic: 'many', text: `${waiting.length} changes wait together. Decide several at once from the Review page, or let the low-risk ones land by themselves with a rule.`, action: open('review') });
    this.setBrief({ status, headline, stats, recommendations });
  }
}
