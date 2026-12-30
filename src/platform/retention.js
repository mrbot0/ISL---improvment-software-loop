import fs from 'node:fs';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { db as activeDb } from '../db.js';
import { PROJECT_STEPS, versionOf } from '../migrations.js';
import { openDatabase } from '../sqlite.js';
import { sealToFile } from './archive.js';
import { listBackups } from './backups.js';
import { trimHistory } from './changeHistory.js';
import { audit, getPlatformSetting, pdb, sealEgressSegment, setPlatformSetting } from './platformDb.js';
import { listProjects } from './projects.js';
import { placeOf } from './restore.js';

/**
 * WHAT IS THROWN AWAY, AND WHEN.
 *
 * An ISL that works by itself writes all day. Three periods, set by an administrator, say how long to keep:
 *   runDays     the bulky part of a run that changed nothing (its diff, what each step answered). Its line in the
 *               history, the score and the reason stay. A change that landed keeps everything: it is evidence.
 *   recordDays  diaries nobody reads after a while: errors, warnings, messages between managers, notifications
 *               already read, how much each model was used.
 *   callDays    the list of the calls to the models. It is a chain: the old part goes to a compressed file next to
 *               the databases and is sealed, so it can still be proved.
 * 0 keeps forever. The record of who did what is never touched here.
 */

const DAY = 86_400_000;
const DEFAULTS = { runDays: 365, recordDays: 365, callDays: 90 };
export const retentionSettings = () => ({ ...DEFAULTS, ...getPlatformSetting('retention', {}) });

export function setRetentionSettings(patch = {}, actor = 'system') {
  const next = retentionSettings();
  for (const key of Object.keys(DEFAULTS)) {
    if (patch[key] === undefined) continue;
    const n = Number(patch[key]);
    // Less than a month would take away what the managers still learn from.
    if (!Number.isInteger(n) || n < 0 || n > 3650 || (n > 0 && n < 30)) throw Object.assign(new Error(`"${key}" must be 0 (keep forever) or a number of days from 30 to 3650`), { status: 400 });
    next[key] = n;
  }
  setPlatformSetting('retention', next);
  audit('retention.settings', { actor, detail: next });
  return next;
}

const LANDED = "('committed', 'promoted')";
/** Diaries: the condition under which a row may go, and the most rows kept whatever their age. */
const DIARIES = [
  ['notifications', 'read = 1', 5000], ['error_events', '1', 5000], ['anomalies', '1', 5000], ['flaky_events', '1', 2000],
  ['manager_messages', '1', 5000], ['model_attempts', '1', 20_000], ['manager_history', '1', 20_000], ['manager_decisions', '1', 20_000], ['boot_times', '1', 2000], ['looks', '1', 120],
];

const has = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const changes = (db, sql, ...args) => Number(db.prepare(sql).run(...args).changes);

/** @returns {number} how many rows were made smaller or removed */
export function cleanProjectDb(db, { runDays, recordDays }, now = Date.now()) {
  let n = 0;
  if (has(db, 'iterations')) {
    // Already in the repository: nobody will ever resume from it.
    n += changes(db, `UPDATE iterations SET pending_diff = NULL WHERE pending_diff IS NOT NULL AND status IN ${LANDED}`);
    if (runDays) {
      const old = `status NOT IN ${LANDED} AND status <> 'running' AND started_at < ${now - runDays * DAY}`;
      n += changes(db, `UPDATE phases SET result = NULL WHERE result IS NOT NULL AND iteration_id IN (SELECT id FROM iterations WHERE ${old})`);
      n += changes(db, `UPDATE tasks SET steps = NULL WHERE steps IS NOT NULL AND iteration_id IN (SELECT id FROM iterations WHERE ${old})`);
      n += changes(db, `UPDATE iterations SET diff = NULL, pending_diff = NULL, resumable = 0 WHERE (diff IS NOT NULL OR pending_diff IS NOT NULL) AND ${old}`);
    }
  }
  for (const [table, may, most] of DIARIES.filter(([t]) => has(db, t))) n += trim(db, table, may, most, recordDays, now);
  return n;
}

function trim(db, table, may, most, days, now) {
  const byAge = days ? changes(db, `DELETE FROM ${table} WHERE ts < ? AND ${may}`, now - days * DAY) : 0;
  return byAge + changes(db, `DELETE FROM ${table} WHERE id <= (SELECT MAX(id) FROM ${table}) - ? AND ${may}`, most);
}

/** Give the empty pages back to the disk, when it is worth the time it takes. */
export function shrink(db, { atLeast = 4 << 20 } = {}) {
  const one = (p) => Object.values(db.prepare(`PRAGMA ${p}`).get())[0];
  const [free, total, size] = [one('freelist_count'), one('page_count'), one('page_size')];
  if (free * size < atLeast || free < total / 10) return 0;
  db.exec('VACUUM');
  return free * size;
}

/**
 * Clean every database. `busy` says whether a run is going on: then nothing is compacted, because that stops
 * everything else for a moment.
 */
export function cleanUp({ now = Date.now(), by = 'system', busy = false } = {}) {
  const settings = retentionSettings();
  let rows = 0;
  let freed = 0;
  const problems = [];
  for (const p of listProjects({ includeArchived: true })) {
    let own = null;
    try {
      if (p.id !== ACTIVE_PROJECT_ID) {
        if (!fs.existsSync(placeOf(p.id))) continue;
        own = openDatabase(placeOf(p.id));
        if (versionOf(own) !== PROJECT_STEPS.length) continue; // brought up to date the first time somebody opens it
      }
      rows += cleanProjectDb(own || activeDb, settings, now);
      if (!busy) freed += shrink(own || activeDb);
    } catch (err) {
      problems.push(`${p.name}: ${err.message}`);
    } finally { own?.close(); }
  }
  try {
    rows += trimHistory();
    if (has(pdb, 'model_usage')) rows += trim(pdb, 'model_usage', '1', 200_000, settings.recordDays, now);
    const last = settings.callDays && pdb.prepare('SELECT MAX(id) AS id FROM egress_ledger WHERE ts < ?').get(now - settings.callDays * DAY).id;
    if (last) {
      const r = sealToFile('egress_ledger', sealEgressSegment, { upToId: last, actor: by, note: `older than ${settings.callDays} days`, packed: true });
      if (r.sealed) rows += r.archived; else problems.push(r.reason);
    }
    if (!busy) freed += shrink(pdb);
  } catch (err) { problems.push(`platform: ${err.message}`); }
  const done = { at: now, rows, freed, ...(problems.length ? { problems } : {}) };
  setPlatformSetting('retention.last', done);
  if (rows || freed) audit('retention.cleaned', { actor: by, detail: done });
  return done;
}

export const cleaningIsDue = (now = Date.now()) => now - (getPlatformSetting('retention.last', {})?.at || 0) >= DAY;

/** How much room everything takes. */
export function storage() {
  const size = (f) => ['', '-wal'].reduce((n, x) => n + (fs.existsSync(f + x) ? fs.statSync(f + x).size : 0), 0);
  const databases = [{ id: 'platform', name: 'platform' }, ...listProjects({ includeArchived: true })].map((p) => ({ id: p.id, name: p.name, bytes: size(placeOf(p.id)) }));
  return { databases, backups: listBackups().reduce((n, b) => n + b.bytes, 0), last: getPlatformSetting('retention.last', null) };
}
