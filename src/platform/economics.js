import { companyFigures } from '../core/companyFigures.js';
import { costOf, getRates } from '../core/costMeter.js';
import { remoteHostOf } from '../core/egress.js';
import { letterOf } from '../iteration/debt.js';
import { pdb } from './platformDb.js';
import { listProjects } from './projects.js';
import { openReadOnly } from './projectsOverview.js';
import { can } from './rbac.js';

/**
 * WHAT ISL GAVE BACK, IN ALL THE PROJECTS A PERSON MAY SEE.
 *
 * The hours are worked out, not measured: nobody wrote the same changes by hand to compare. So they are worked out in the
 * open, from the figures of the company (`companyFigures`), and only for changes that were kept: one that was undone
 * later saved nothing, and what it cost still counts. A project that cannot be read is left out by name, never as zero.
 */
const DAY = 86_400_000;
const LANDED = "status IN ('committed', 'promoted')";
const two = (n) => Math.round(n * 100) / 100;

/** The hours a person would have needed for one change. */
export const hoursOf = (additions, f) => Math.min(f.mostHours, f.minutesPerChange / 60 + (additions || 0) / f.linesPerHour);

/**
 * Days for a short period, about a week for a long one: enough points to see a line, few enough to read them. All of the
 * same length: a last week of two days would look like a fall.
 */
function stretches({ since, until }) {
  const days = (until - since) / DAY;
  const n = Math.max(1, Math.round(days <= 14 ? days : days / 7));
  const step = (until - since) / n;
  return Array.from({ length: n }, (_, i) => ({ from: since + i * step, to: since + (i + 1) * step }));
}

const spendOf = (() => {
  const read = pdb.prepare(`SELECT project_id, provider, model, ts, prompt_tokens, eval_tokens, ms FROM model_usage WHERE ts >= ? AND ts < ? AND project_id = ?`);
  return (projectId, since, until, rates, machineHourly) => read.all(since, until, projectId).map((u) => {
    const priced = costOf(u, rates);
    const own = u.provider === 'ollama' && !remoteHostOf(u.model);
    return { ts: u.ts, cost: (priced ?? 0) + (own ? (u.ms / 3_600_000) * machineHourly : 0), unpriced: priced === null && !own };
  });
})();

/** The figures of a period and, for the comparison, those of as much time before it. */
function readProject(db, { since, until, spans, f, rates, projectId }) {
  const from = since - (until - since);
  const all = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch { return []; } }; // a project not opened since the last update may miss a table
  const changes = all(`SELECT additions, rolled_back AS undone, COALESCE(finished_at, started_at) AS ts FROM iterations WHERE ${LANDED} AND COALESCE(finished_at, started_at) >= ? AND COALESCE(finished_at, started_at) < ?`, from, until);
  const runs = all('SELECT COUNT(*) AS n FROM iterations WHERE started_at >= ? AND started_at < ? AND status != ?', since, until, 'running')[0]?.n ?? 0;
  const reviews = all("SELECT decided_at AS ts FROM review_queue WHERE status IN ('approved', 'rejected') AND decided_at >= ? AND decided_at < ?", from, until);
  const health = all('SELECT ts, score FROM health_snapshots WHERE ts <= ? ORDER BY id', until);
  const debt = all('SELECT ts, minutes, lines FROM debt_snapshots WHERE ts <= ? ORDER BY id DESC LIMIT 1', until)[0];
  const debtBefore = all('SELECT minutes FROM debt_snapshots WHERE ts <= ? ORDER BY id DESC LIMIT 1', since)[0];
  const spend = spendOf(projectId, from, until, rates, f.machineHourly);
  const scoreAt = (t) => health.findLast((h) => h.ts <= t)?.score ?? null;

  const between = (list, s) => list.filter((x) => x.ts >= s.from && x.ts < s.to);
  const count = (c, r, s) => {
    const kept = c.filter((x) => !x.undone);
    const saved = kept.reduce((n, x) => n + hoursOf(x.additions, f), 0);
    const reviewed = (r.length * f.reviewMinutes) / 60;
    return { landed: kept.length, undone: c.length - kept.length, saved, reviewed, hours: saved - reviewed, value: (saved - reviewed) * f.hourly, cost: s.reduce((n, x) => n + x.cost, 0) };
  };
  const during = (s) => count(between(changes, s), between(reviews, s), between(spend, s));
  return {
    ...during({ from: since, to: until }), before: during({ from, to: since }), runs, unpriced: spend.filter((s) => s.unpriced && s.ts >= since).length,
    health: health.at(-1)?.score ?? null, healthBefore: scoreAt(since),
    debt: debt ? { minutes: debt.minutes, before: debtBefore?.minutes ?? null, money: Math.round((debt.minutes / 60) * f.hourly), letter: letterOf(debt.minutes, debt.lines, f.minutesPerLine), at: debt.ts } : null,
    spans: spans.map((s) => ({ ...during(s), health: scoreAt(s.to) })),
  };
}

const SUMS = ['landed', 'undone', 'saved', 'reviewed', 'hours', 'value', 'cost'];
const summed = (list) => Object.fromEntries(SUMS.map((k) => [k, list.reduce((n, x) => n + x[k], 0)]));
const average = (list) => { const known = list.filter((v) => v != null); return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null; };
const share = (part, of) => (of ? Math.round((part / of) * 100) : null);
const shown = (o) => ({
  ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, SUMS.includes(k) ? two(v) : v])),
  costPerChange: o.landed ? two(o.cost / o.landed) : null,
  // How much came back for each unit spent. Nothing spent is not an infinite return: there is no answer.
  back: o.cost > 0 ? two(o.value / o.cost) : null,
  undoneShare: share(o.undone, o.landed + o.undone),
});

/** @param {object} user only the projects they may look at  @param {{ since: number, until: number }} during */
export function portfolio(user, { since, until }) {
  const f = companyFigures();
  const rates = getRates();
  const spans = stretches({ since, until });
  const unread = [];
  const projects = listProjects().filter((p) => can(p.id, user, 'project.read')).flatMap((p) => {
    const db = openReadOnly(p.id);
    if (!db) { unread.push({ id: p.id, name: p.name }); return []; }
    try { return [{ id: p.id, name: p.name, color: p.color ?? null, ...readProject(db, { since, until, spans, f, rates, projectId: p.id }) }]; } finally { db.close(); }
  });
  const owed = projects.filter((p) => p.debt);
  return {
    since, until, currency: f.currency, figures: f, unread,
    before: shown(summed(projects.map((p) => p.before))),
    totals: {
      ...shown(summed(projects)), runs: projects.reduce((n, p) => n + p.runs, 0), unpriced: projects.reduce((n, p) => n + p.unpriced, 0),
      health: average(projects.map((p) => p.health)),
      debt: owed.length ? { minutes: owed.reduce((n, p) => n + p.debt.minutes, 0), money: owed.reduce((n, p) => n + p.debt.money, 0), projects: owed.length } : null,
    },
    over: spans.map((s, i) => ({ from: Math.round(s.from), to: Math.round(s.to), ...shown(summed(projects.map((p) => p.spans[i]))), health: average(projects.map((p) => p.spans[i].health)) })),
    projects: projects.map(({ spans: own, before: _before, ...p }) => ({ ...shown(p), over: own.map((s) => ({ landed: s.landed, health: s.health })) })).sort((a, b) => b.value - a.value),
  };
}
