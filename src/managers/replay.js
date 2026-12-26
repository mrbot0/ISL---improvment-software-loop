import { db } from '../db.js';
import { bootTimes, bootTrend } from '../workbench/bootTimes.js';
import { historyOf } from './history.js';
import { THRESHOLDS, threshold } from './policy.js';

/**
 * HOW OFTEN WOULD IT HAVE RAISED ITS VOICE?
 *
 * A threshold is a guess until somebody tries it on what has already happened. Every day of the last two months is
 * looked at again with the figures it had that evening, with the number in use and with the one being thought of.
 */
const DAY = 86_400_000;
const LANDED = new Set(['committed', 'promoted']);
const pct = (good, all) => (all ? (good / all) * 100 : null);

const decided = () => db.prepare("SELECT agent_id, status, updated_at AS t FROM proposals WHERE status IN ('verified', 'approved', 'applied', 'failed', 'rejected') ORDER BY t").all();
const runs = () => db.prepare("SELECT status, total_score, started_at AS t, rolled_back FROM iterations WHERE status NOT IN ('running', 'interrupted') ORDER BY t").all();

/** For each evening, whether `alarm` is true on what had happened in the days before it. */
function evenings(rows, alarm, { days, judge }) {
  const end = Date.now();
  const out = [];
  for (let t = end - days * DAY; t <= end; t += DAY) {
    const seen = rows.filter((r) => r.t > t - judge * DAY && r.t <= t);
    if (seen.length && alarm(seen)) out.push(t);
  }
  return out;
}

const lowPassRate = (limit, least) => (seen) => {
  const good = seen.filter((r) => ['verified', 'approved', 'applied'].includes(r.status)).length;
  const bad = seen.filter((r) => r.status === 'failed').length;
  return good + bad >= least && pct(good, good + bad) < limit;
};
const landing = (seen) => { const good = seen.filter((r) => r.status === 'applied').length; const all = good + seen.filter((r) => r.status === 'rejected').length; return { all, rate: pct(good, all) }; };

/** The moments in which a streak of failures got to `most`. */
function streaks(rows, most) {
  const at = [];
  let n = 0;
  for (const r of rows) {
    if (LANDED.has(r.status) && !r.rolled_back) n = 0;
    else if (++n === most) at.push(r.t);
  }
  return at;
}
const figure = (key, limit, { of = 'Operations', above = false } = {}) => {
  const at = new Map();
  for (const h of historyOf(of, { limit: 3000 })) if (above ? h.figures[key] >= limit : h.figures[key] < limit) at.set(Math.floor(h.ts / DAY), h.ts);
  return [...at.values()];
};

/** key → (value, { days, judge, least }) → when it would have said something */
const TRY = {
  passRate: (v, o) => evenings(decided(), lowPassRate(v, o.least), o),
  judgeDays: (v, o) => evenings(decided(), lowPassRate(threshold('passRate'), o.least), { ...o, judge: v }),
  minCases: (v, o) => evenings(decided(), lowPassRate(threshold('passRate'), v), o),
  approvalRate: (v, o) => evenings(decided(), (seen) => { const { all, rate } = landing(seen); return all >= o.least && rate < v; }, o),
  effectiveness: (v, o) => evenings(decided(), (seen) => Object.values(Object.groupBy(seen, (r) => r.agent_id ?? '')).some((own) => { const { all, rate } = landing(own); return all >= o.least && rate < v; }), o),
  iterationScore: (v, o) => evenings(runs().filter((r) => r.total_score != null), (seen) => { const last = seen.slice(-20); return last.length >= 3 && last.reduce((a, r) => a + r.total_score, 0) / last.length < v; }, o),
  slowRunSeconds: (v, o) => evenings(db.prepare('SELECT started_at AS t, finished_at FROM runs WHERE finished_at IS NOT NULL ORDER BY t').all(), (seen) => seen.reduce((a, r) => a + r.finished_at - r.t, 0) / seen.length > v * 1000, o),
  failuresInARow: (v) => streaks(runs(), v),
  stopAfterFailures: (v) => (v ? streaks(runs(), v) : []),
  freeDiskGb: (v) => figure('freeDiskGb', v),
  freeMemoryPct: (v) => figure('freeMemoryPct', v),
  bootSlowdown: (v) => { const all = bootTimes({ limit: 400 }); return all.filter((_, i) => (bootTrend(all.slice(Math.max(0, i - 59), i + 1)).factor ?? 0) >= v).map((b) => b.t); },
  budgetWarnPct: (v) => figure('budgetPct', v, { of: 'Costs', above: true }),
  scanDays: (v) => figure('scanAgeDays', v, { of: 'Security', above: true }),
  reviewDays: (v) => db.prepare("SELECT created_at, COALESCE(decided_at, ?) AS until FROM review_queue WHERE decision = 'review'").all(Date.now()).filter((r) => r.until - r.created_at >= v * DAY).map((r) => r.created_at + v * DAY),
  forgottenDays: (v) => db.prepare("SELECT updated_at AS t FROM memory WHERE uses <= 1 AND pinned = 0 AND COALESCE(source, '') <> 'operator'").all().map((r) => r.t + v * DAY).filter((t) => t <= Date.now()),
  remindDays: (v) => (v ? db.prepare('SELECT first_seen, COALESCE(ended_at, decided_at, last_seen) AS until FROM manager_advice').all().filter((r) => r.until - r.first_seen > v * DAY).map((r) => r.first_seen + v * DAY) : []),
};

/** @returns {{key, days, unit: 'days'|'times', now: {value, times, last}, then: {value, times, last}}} */
export function tryThreshold(key, value, { days = 60 } = {}) {
  const t = Object.hasOwn(THRESHOLDS, key) ? THRESHOLDS[key] : null;
  const v = Number(value);
  if (!t) throw Object.assign(new Error(`there is no threshold called "${key}"`), { status: 400 });
  if (!Number.isFinite(v) || v < t.min || v > t.max) throw Object.assign(new Error(`"${key}" must be a number from ${t.min} to ${t.max}`), { status: 400 });
  const since = Date.now() - days * DAY;
  const o = { days, judge: threshold('judgeDays'), least: threshold('minCases') };
  const count = (x) => { const at = TRY[key](x, o).filter((ts) => ts >= since); return { value: x, times: at.length, last: at.length ? Math.max(...at) : null }; };
  const byDay = ['passRate', 'judgeDays', 'minCases', 'approvalRate', 'effectiveness', 'iterationScore', 'slowRunSeconds', 'freeDiskGb', 'freeMemoryPct', 'budgetWarnPct', 'scanDays'].includes(key);
  return { key, days, unit: byDay ? 'days' : 'times', now: count(threshold(key)), then: count(v) };
}
