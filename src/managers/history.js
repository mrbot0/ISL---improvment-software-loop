import { db, registerSchema } from '../db.js';
import { topicOf } from './advice.js';
import { upToNow } from '../platform/limits.js';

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
  CREATE TABLE IF NOT EXISTS manager_decisions (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       INTEGER NOT NULL,               -- the last time
    manager  TEXT NOT NULL,
    what     TEXT NOT NULL,
    times    INTEGER NOT NULL DEFAULT 1      -- in a row
  );
  CREATE INDEX IF NOT EXISTS idx_manager_decisions ON manager_decisions(manager, id DESC);
  `);
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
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

/** Something a manager did. The same thing done again within a day is one decision, done more times. */
export function noteDecision(manager, what, now = Date.now()) {
  const last = db.prepare('SELECT id, ts, what FROM manager_decisions WHERE manager = ? ORDER BY id DESC LIMIT 1').get(manager);
  if (last?.what === what && now - last.ts < DAY) db.prepare('UPDATE manager_decisions SET ts = ?, times = times + 1 WHERE id = ?').run(now, last.id);
  else db.prepare('INSERT INTO manager_decisions (ts, manager, what) VALUES (?, ?, ?)').run(now, manager, what);
}

/** What it did and which models it chose, newest first. The models have a diary of their own, which also says why. */
export function decisionsOf(manager, { since = 0, until = Number.MAX_SAFE_INTEGER, limit = 60 } = {}) {
  const did = db.prepare('SELECT ts, what, times FROM manager_decisions WHERE manager = ? AND ts >= ? AND ts < ? ORDER BY ts DESC LIMIT ?').all(manager, since, until, limit).map((r) => ({ ...r }));
  const models = db.prepare('SELECT ts, agent, model, reason FROM model_assignment_log WHERE decided_by = ? AND ts >= ? AND ts < ? ORDER BY id DESC LIMIT ?').all(manager, since, until, limit).map((r) => ({ ...r }));
  return [...did, ...models].sort((a, b) => b.ts - a.ts).slice(0, limit);
}

/**
 * How each manager has been over a period: the spans of time in each state, and how much it did.
 * A state lasts until the manager says another one, so a time in which ISL was off counts as the last one.
 */
export function managersOverTime(names, { days = 30, until = upToNow(), since = until - days * DAY } = {}) {
  const before = db.prepare('SELECT ts, status FROM manager_history WHERE manager = ? AND ts < ? ORDER BY id DESC LIMIT 1');
  const during = db.prepare('SELECT ts, status FROM manager_history WHERE manager = ? AND ts >= ? AND ts < ? ORDER BY id');
  return names.map((manager) => {
    const rows = [before.get(manager, since), ...during.all(manager, since, until)].filter(Boolean);
    const spans = [];
    for (const r of rows) {
      const from = Math.max(since, r.ts);
      if (spans.at(-1)?.status === r.status) continue;
      if (spans.length) spans.at(-1).to = from;
      spans.push({ from, to: until, status: r.status });
    }
    const known = spans.length ? until - spans[0].from : 0;
    const alert = spans.filter((s) => s.status === 'alert').reduce((n, s) => n + s.to - s.from, 0);
    return { manager, spans, alertShare: known ? Math.round((alert / known) * 100) : null, decisions: decisionsOf(manager, { since, until, limit: 1000 }).length };
  });
}
