import { ACTIVE_PROJECT_ID } from '../config.js';
import { upToNow } from '../platform/limits.js';
import { pdb } from '../platform/platformDb.js';
import { costOf, getRates } from './costMeter.js';
import { modelOutcomeLedger } from './modelOutcomes.js';

/**
 * THE MODELS SIDE BY SIDE, for the same kind of work in this project: how often what they wrote was kept,
 * how long they take, what they cost.
 *
 * How well a model works is known only where the work is judged afterwards: the changes to the code. For the
 * other kinds of work there are times and costs, and `quality` is null: it is not a zero.
 */
const DAY = 86_400_000;
const NOT_WORK = "'embed', 'test', 'bench'";

const share = (list) => {
  const landed = list.reduce((n, s) => n + s.landed, 0);
  const decided = list.reduce((n, s) => n + s.decided, 0);
  return { landed, decided, rate: decided ? Math.round((landed / decided) * 100) : null };
};

export function compareModels({ days = 30, until = upToNow(), since = until - days * DAY } = {}) {
  const rates = getRates();
  const rows = pdb.prepare(
    `SELECT purpose, model, COUNT(*) AS calls, SUM(failed) AS failed, SUM(prompt_tokens) AS prompt_tokens, SUM(eval_tokens) AS eval_tokens,
            SUM(CASE WHEN failed THEN 0 ELSE ms END) AS ms, SUM(CASE WHEN failed THEN 0 ELSE eval_tokens END) AS written
       FROM model_usage WHERE ts >= ? AND ts < ? AND project_id IS ? AND model IS NOT NULL AND purpose NOT IN (${NOT_WORK}) GROUP BY purpose, model`,
  ).all(since, until, ACTIVE_PROJECT_ID ?? null);

  const tasks = new Map();
  const place = (purpose, model) => {
    if (!tasks.has(purpose)) tasks.set(purpose, new Map());
    const models = tasks.get(purpose);
    if (!models.has(model)) models.set(model, { model, calls: 0, failed: 0, tokens: 0, msPerCall: null, tokensPerSecond: null, costPerCall: null, quality: null, genres: [] });
    return models.get(model);
  };
  for (const r of rows) {
    const good = r.calls - r.failed;
    const cost = costOf(r, rates);
    Object.assign(place(r.purpose, r.model), {
      calls: r.calls, failed: r.failed, tokens: r.prompt_tokens + r.eval_tokens,
      msPerCall: good ? Math.round(r.ms / good) : null,
      tokensPerSecond: r.ms ? Math.round((r.written / r.ms) * 10_000) / 10 : null,
      costPerCall: cost == null ? null : cost / r.calls,
    });
  }
  const judged = Map.groupBy(modelOutcomeLedger({ since, until, limit: 1000 }), (s) => `${s.role}\n${s.model}`);
  for (const [key, list] of judged) {
    const [role, model] = key.split('\n');
    Object.assign(place(role, model), { quality: share(list), genres: list.map((s) => ({ genre: s.genre, ...share([s]) })).filter((g) => g.decided) });
  }
  return {
    since, until, currency: rates.currency,
    tasks: [...tasks].map(([purpose, models]) => ({ purpose, calls: [...models.values()].reduce((n, m) => n + m.calls, 0), models: [...models.values()].sort((a, b) => b.calls - a.calls) }))
      .sort((a, b) => b.calls - a.calls),
  };
}
