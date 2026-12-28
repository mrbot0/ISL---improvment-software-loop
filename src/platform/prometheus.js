import { ACTIVE_PROJECT_ID } from '../config.js';
import { controller } from '../core/controller.js';
import { budgetState, usageBreakdown } from '../core/costMeter.js';
import { reviewStats } from '../core/reviewQueue.js';
import { db } from '../db.js';
import { countFeaturesByStatus } from '../db_iteration.js';
import { slowRequests } from './slowRequests.js';
import { getProject } from './projects.js';

/**
 * ISL IN THE TOOLS PEOPLE ALREADY WATCH.
 *
 * The figures of the open project as Prometheus reads them (text format 0.0.4). Every figure is read from what ISL
 * already keeps: asking for them often costs a few small queries. One that cannot be read is left out, the others stay.
 */
const label = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
const line = (name, labels, value) => {
  const all = Object.entries(labels).filter(([, v]) => v != null).map(([k, v]) => `${k}="${label(v)}"`).join(',');
  return `${name}${all ? `{${all}}` : ''} ${value}`;
};

/** `[name, kind, what it is, how to read it]`. The last one answers a number, or `[labels, number]` for each part. */
const FIGURES = [
  ['isl_loop_running', 'gauge', 'Whether ISL is working by itself (1) or stopped (0).', () => (controller.looping ? 1 : 0)],
  ['isl_iterations_total', 'counter', 'Runs of this project, by how they ended.', () => db.prepare('SELECT status, COUNT(*) AS n FROM iterations GROUP BY status').all().map((r) => [{ status: r.status }, r.n])],
  ['isl_last_iteration_timestamp_seconds', 'gauge', 'When the last run ended.', () => { const t = db.prepare('SELECT MAX(finished_at) AS t FROM iterations').get().t; return t ? Math.round(t / 1000) : null; }],
  ['isl_backlog_entries', 'gauge', 'Entries of the backlog, by status.', () => Object.entries(countFeaturesByStatus()).map(([status, n]) => [{ status }, n])],
  ['isl_reviews_pending', 'gauge', 'Changes that wait for a person.', () => reviewStats().pending],
  ['isl_proposals_pending', 'gauge', 'Proposals that wait for a person.', () => db.prepare("SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending'").get().n],
  ['isl_health_score', 'gauge', 'Health of the code, from 0 to 100.', () => db.prepare('SELECT score FROM health_snapshots ORDER BY id DESC LIMIT 1').get()?.score],
  ['isl_model_calls', 'gauge', 'Calls to the models in this period of the budget.', () => usageBreakdown({ groupBy: 'model', limit: 50 }).map((r) => [{ model: r.key }, r.calls])],
  ['isl_model_tokens', 'gauge', 'Tokens used in this period of the budget.', () => usageBreakdown({ groupBy: 'model', limit: 50 }).map((r) => [{ model: r.key }, r.tokens])],
  ['isl_budget_used_ratio', 'gauge', 'Part of the budget already used, from 0. Absent without a limit.', () => { const s = budgetState(); const parts = [[s.tokens, s.budget.hardTokens], [s.cost, s.budget.hardCost]].filter(([, cap]) => cap).map(([used, cap]) => used / cap); return parts.length ? Math.max(...parts) : null; }],
  ['isl_messages_undelivered', 'gauge', 'Messages to other tools that wait to be tried again, or were given up.', () => db.prepare("SELECT status, COUNT(*) AS n FROM deliveries WHERE status <> 'sent' GROUP BY status").all().map((r) => [{ status: r.status }, r.n])],
  ['isl_http_requests_total', 'counter', 'Requests answered since ISL started.', () => slowRequests().answered],
  ['isl_http_slow_requests', 'gauge', 'Of the last ones, those that took more than a second.', () => slowRequests().slow],
  ['isl_longest_stall_seconds', 'gauge', 'The longest time the server did not answer at all since it started.', () => slowRequests().longestStallMs / 1000],
  ['process_resident_memory_bytes', 'gauge', 'Memory in use.', () => process.memoryUsage.rss()],
  ['process_start_time_seconds', 'gauge', 'When this process started.', () => Math.round(Date.now() / 1000 - process.uptime())],
];

/** @returns {{name:string, kind:string, help:string, points:[object, number][]}[]} */
export const readFigures = () => FIGURES.flatMap(([name, kind, help, read]) => {
  let value;
  try { value = read(); } catch { return []; }
  if (value == null) return [];
  return [{ name, kind, help, points: (Array.isArray(value) ? value : [[{}, value]]).filter(([, v]) => Number.isFinite(v)) }];
});

export function prometheusText() {
  const project = getProject(ACTIVE_PROJECT_ID)?.name;
  const lines = readFigures().flatMap(({ name, kind, help, points }) => {
    const own = name.startsWith('isl_') ? { project } : {};
    return [`# HELP ${name} ${help}`, `# TYPE ${name} ${kind}`, ...points.map(([labels, v]) => line(name, { ...own, ...labels }, v))];
  });
  return `${lines.join('\n')}\n`;
}
