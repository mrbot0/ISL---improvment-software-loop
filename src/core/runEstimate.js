import { db } from '../db.js';
import { getKpi } from '../db_iteration.js';
import { getBudget, priceOfAToken } from './costMeter.js';

/**
 * WHAT A RUN WILL TAKE, BEFORE IT STARTS.
 *
 * Worked out from the runs of this project that were carried through: how much each of their tasks used and how long it
 * took. The middle one, with the quarter above and below it, because a mean is moved by one run that went wrong.
 */
const LOOKS_AT = 20;
const ENOUGH = 3;
const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const spread = (values, times) => {
  const s = [...values].sort((a, b) => a - b);
  return [0.25, 0.5, 0.75].map((q) => Math.round(at(s, q) * times));
};

export function estimateRun({ improvements = null, features = null } = {}) {
  const kpi = getKpi();
  const tasks = Math.max(1, Math.round((improvements ?? kpi.improvements_per_iter ?? 3) + (features ?? kpi.features_per_iter ?? 2)));
  const past = db.prepare(`
    SELECT i.tokens_in + i.tokens_out AS tokens, i.finished_at - i.started_at AS ms, COUNT(t.id) AS n
    FROM iterations i JOIN tasks t ON t.iteration_id = i.id
    WHERE i.status IN ('scored', 'committed', 'promoted', 'rejected', 'rolled_back') AND i.finished_at IS NOT NULL AND i.tokens_in > 0
    GROUP BY i.id ORDER BY i.id DESC LIMIT ?`).all(LOOKS_AT);
  if (past.length < ENOUGH) return { known: false, tasks, basedOn: past.length };

  const [low, tokens, high] = spread(past.map((r) => r.tokens / r.n), tasks);
  const [shortest, minutes, longest] = spread(past.map((r) => r.ms / 60_000 / r.n), tasks);
  const { price, currency } = priceOfAToken();
  const cost = price == null ? null : Math.round(tokens * price * 100) / 100;
  const { askTokens, askCost } = getBudget();
  return {
    known: true, tasks, basedOn: past.length,
    tokens: { low, usual: tokens, high },
    minutes: { low: shortest, usual: minutes, high: longest },
    cost, currency,
    ask: (askTokens != null && tokens >= askTokens) || (askCost != null && cost != null && cost >= askCost),
  };
}
