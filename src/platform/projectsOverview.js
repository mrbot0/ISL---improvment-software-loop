import fs from 'node:fs';
import { projectDbPath } from '../config.js';
import { openDatabase } from '../sqlite.js';
import { listProjects } from './projects.js';
import { can } from './rbac.js';

/**
 * EVERY PROJECT AT A GLANCE: how healthy it is, what was done lately, what waits for a person.
 *
 * This server has one project open, so the others are read from their own database without opening them.
 * Only figures: whoever may see a project in the list may not be allowed to read what is in it.
 */
const DAY = 86_400_000;
const WEEK = 7 * DAY;

export function openReadOnly(projectId) {
  const file = projectDbPath(projectId);
  if (!fs.existsSync(file)) return null;
  try { return openDatabase(file, { readOnly: true }); } catch { return null; }
}

/** A project nobody has opened since the last update may miss a table: that figure is then unknown, not zero. */
const reader = (db) => (sql, ...args) => { try { return db.prepare(sql).get(...args) ?? {}; } catch { return {}; } };

export function figuresOf(db, now = Date.now()) {
  const one = reader(db);
  const runs = one(
    `SELECT COUNT(*) AS n, SUM(status IN ('committed', 'promoted') AND NOT rolled_back) AS landed, SUM(status IN ('rolled_back', 'rejected', 'error')) AS failed
       FROM iterations WHERE started_at >= ?`, now - WEEK);
  const last = one('SELECT id, status, started_at, finished_at FROM iterations ORDER BY id DESC LIMIT 1');
  const health = one('SELECT score, ts FROM health_snapshots ORDER BY id DESC LIMIT 1');
  const before = one('SELECT score FROM health_snapshots WHERE ts <= ? ORDER BY id DESC LIMIT 1', now - 30 * DAY);
  const count = (sql) => one(sql).n ?? null;
  return {
    health: health.score ?? null,
    healthBefore: before.score ?? null,
    runs: runs.n == null ? null : { total: runs.n, landed: runs.landed ?? 0, failed: runs.failed ?? 0 },
    last: last.id ? { id: last.id, status: last.status, at: last.finished_at ?? last.started_at } : null,
    backlog: count("SELECT (SELECT COUNT(*) FROM functions WHERE status IN ('pending', 'improving')) + (SELECT COUNT(*) FROM features WHERE status IN ('pending', 'in_progress')) AS n"),
    reviews: count("SELECT COUNT(*) AS n FROM review_queue WHERE status = 'pending'"),
    questions: count("SELECT COUNT(*) AS n FROM context_questions WHERE source = 'pending' OR TRIM(COALESCE(answer, '')) = ''"),
    warnings: count("SELECT COUNT(*) AS n FROM manager_briefs WHERE json_extract(brief, '$.status') = 'alert'"),
  };
}

/** @param {object} user  only the projects they may look at */
/** @param {{working?: string[]}} o the projects where a run is going on */
export function projectsOverview(user, { working = [] } = {}) {
  return listProjects().filter((p) => can(p.id, user, 'project.read')).map((p) => {
    const db = openReadOnly(p.id);
    if (!db) return { id: p.id, started: false };
    try {
      const f = figuresOf(db);
      // A run is still marked as running in a project that was closed half way through it: only the open one works.
      return { id: p.id, started: true, working: working.includes(p.id), ...f };
    } finally { db.close(); }
  });
}
