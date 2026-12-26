import { db, registerSchema } from '../db.js';
import { topicOf } from './advice.js';

/**
 * WHAT A MANAGER SAID BEFORE.
 *
 * Only its last word was kept, so "since when?" had no answer. A line is written when it changes its mind (another
 * state, or another sentence: not the same one with other numbers), and once an hour while it says the same, which is
 * what a curve needs.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS manager_history (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       INTEGER NOT NULL,
    manager  TEXT NOT NULL,
    status   TEXT NOT NULL,
    headline TEXT NOT NULL,
    figures  TEXT NOT NULL DEFAULT '{}'      -- the numbers it gave with it
  );
  CREATE INDEX IF NOT EXISTS idx_manager_history ON manager_history(manager, id DESC);
  `);
});

const HOUR = 3_600_000;
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

export function noteHistory(manager, { status, headline, stats }, now = Date.now()) {
  const last = db.prepare('SELECT ts, status, headline FROM manager_history WHERE manager = ? ORDER BY id DESC LIMIT 1').get(manager);
  const same = last && last.status === status && topicOf(last.headline) === topicOf(headline);
  if (same && now - last.ts < HOUR) return false;
  const figures = Object.fromEntries(Object.entries(stats || {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)));
  db.prepare('INSERT INTO manager_history (ts, manager, status, headline, figures) VALUES (?, ?, ?, ?, ?)').run(now, manager, status, headline, JSON.stringify(figures));
  return true;
}

export const historyOf = (manager, { limit = 200 } = {}) =>
  db.prepare('SELECT * FROM manager_history WHERE manager = ? ORDER BY id DESC LIMIT ?').all(manager, limit)
    .map((r) => ({ id: r.id, ts: r.ts, status: r.status, headline: r.headline, figures: parse(r.figures) }));

/** The changes only, newest first: the hourly lines that repeat the one before are for the curves. */
export function changesOf(manager, { limit = 30 } = {}) {
  const rows = historyOf(manager, { limit: 1000 });
  return rows.filter((r, i) => { const before = rows[i + 1]; return !before || before.status !== r.status || topicOf(before.headline) !== topicOf(r.headline); }).slice(0, limit);
}
