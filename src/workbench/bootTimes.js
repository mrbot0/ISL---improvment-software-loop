import { db, registerSchema } from '../db.js';

/** How long the application takes to answer after it is started, run by run: slower and slower is a defect no test sees. */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS boot_times (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           INTEGER NOT NULL,
    iteration_id INTEGER,
    ms           INTEGER NOT NULL
  );
  `);
});

export const noteBoot = (iterationId, ms, now = Date.now()) =>
  db.prepare('INSERT INTO boot_times (ts, iteration_id, ms) VALUES (?, ?, ?)').run(now, iterationId ?? null, Math.round(ms));
export const bootTimes = ({ limit = 60 } = {}) =>
  db.prepare('SELECT ts, iteration_id, ms FROM boot_times ORDER BY id DESC LIMIT ?').all(limit).reverse().map((r) => ({ t: r.ts, run: r.iteration_id, ms: r.ms }));

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** The last three starts against the ones before them. One slow start is a busy computer; three are the program. */
export function bootTrend(times = bootTimes()) {
  if (times.length < 8) return { last: times.at(-1)?.ms ?? null, usual: null, factor: null };
  const last = median(times.slice(-3).map((t) => t.ms));
  const usual = median(times.slice(0, -3).map((t) => t.ms));
  // Under two seconds the difference is the computer, whatever the factor.
  return { last, usual, factor: usual && last > 2000 ? Math.round((last / usual) * 10) / 10 : null };
}
