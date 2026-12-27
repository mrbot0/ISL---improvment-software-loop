import { db, registerSchema, getSetting, setSetting } from '../db.js';
import { createSandbox, removeWorktree } from '../sandbox/worktree.js';
import { runSuite } from '../sandbox/runSuite.js';
import { testCommandFor, toolMissing, whyNotRun } from './langRunners.js';
import { failingTests, fileOfTest } from './failingTests.js';
import { addFeature } from '../db_iteration.js';
import { isTestPath } from '../core/projectRoots.js';
import { log } from '../logger.js';

/**
 * FLAKY-TEST DETECTION & QUARANTINE (ISL_IMPROVE "New high-value functions", P1).
 *
 * A flaky test — one that passes and fails without any code change — is worse than useless: it
 * makes the fleet reject GOOD changes at random, poisoning the land rate and the trust signal.
 * This module gives ISL two defences:
 *
 *   1. Re-run confirmation (in the test grader): when a suite fails, re-run it a bounded number of
 *      times; if it then passes, the failure was non-deterministic — the change is NOT rejected for
 *      it, and the flake is recorded. Genuine failures re-run and stay failed, so nothing real slips
 *      through. Controlled by the `flakyRetries` setting (default 1; 0 disables).
 *   2. On-demand detection: run a suite N times at the current commit and report whether its outcome
 *      is inconsistent — the deterministic way to confirm a suite is flaky before acting on it.
 *
 *   3. Quarantine of the single test: one that was seen to change its mind twice no longer decides about
 *      a change, until somebody releases it or repairs its file. The rest of the suite still decides. It is
 *      always named in the result, and repairing it goes on the list of things to do.
 */

/** Seen unstable this many times, a test is set aside. Once can be the machine. */
const TIMES = 2;
/** When this many fail together the machine or the database was down, and none of them is to blame. */
const TOGETHER = 6;

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS flaky_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    project      TEXT,
    suite        TEXT,
    iteration_id INTEGER,
    attempts     INTEGER NOT NULL DEFAULT 0,
    detail       TEXT,
    ts           INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_flaky_ts ON flaky_events(id DESC);

  -- One row for each test seen to pass and fail on the same code.
  CREATE TABLE IF NOT EXISTS flaky_tests (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    project        TEXT NOT NULL,
    suite          TEXT NOT NULL,
    name           TEXT NOT NULL,
    times          INTEGER NOT NULL DEFAULT 0,  -- seen unstable since it was last released
    quarantined_at INTEGER,                     -- NULL: it still decides about a change
    excused        INTEGER NOT NULL DEFAULT 0,  -- changes it would have refused since it was set aside
    last_seen      INTEGER NOT NULL,
    UNIQUE (project, suite, name)
  );
  `);
});

const lg = log.for('flaky');

/** How many times a failed suite is re-run to see if it's flaky (0 = feature off). */
export function getFlakyRetries() {
  const v = Number(getSetting('flakyRetries', 1));
  return Number.isFinite(v) ? Math.max(0, Math.min(3, v)) : 1;
}
export function setFlakyRetries(n) {
  const v = Math.max(0, Math.min(3, Number(n) || 0));
  setSetting('flakyRetries', v);
  return v;
}

export function recordFlakyEvent({ project, suite, iterationId = null, attempts = 0, detail = '' }) {
  db.prepare('INSERT INTO flaky_events (project, suite, iteration_id, attempts, detail, ts) VALUES (?,?,?,?,?,?)')
    .run(project ?? null, suite ?? null, iterationId, attempts, String(detail).slice(0, 300), Date.now());
  lg.warn(`flaky suite confirmed: ${project}/${suite} (passed on retry after ${attempts} attempt(s))`);
}

/* ------------------------------- quarantine ------------------------------- */

export const quarantineOn = () => getSetting('flakyQuarantine', true) !== false;
export function setQuarantine(on) { setSetting('flakyQuarantine', !!on); return quarantineOn(); }

/** These tests failed and then passed on the same code. The ones seen twice are set aside. */
export function noteFlakyTests({ project, suite, names = [] }) {
  if (!names.length || names.length >= TOGETHER) return [];
  const setAside = [];
  for (const name of names) {
    db.prepare(`INSERT INTO flaky_tests (project, suite, name, times, last_seen) VALUES (?, ?, ?, 1, ?)
      ON CONFLICT (project, suite, name) DO UPDATE SET times = times + 1, last_seen = excluded.last_seen`).run(project, suite, name, Date.now());
    const row = db.prepare('SELECT * FROM flaky_tests WHERE project = ? AND suite = ? AND name = ?').get(project, suite, name);
    if (row.quarantined_at || row.times < TIMES || !quarantineOn()) continue;
    db.prepare('UPDATE flaky_tests SET quarantined_at = ?, excused = 0 WHERE id = ?').run(Date.now(), row.id);
    setAside.push(name);
    lg.warn(`test set aside: "${name}" (${project}/${suite}) passed and failed on the same code ${row.times} times`);
    try {
      addFeature({
        title: `Stabilise the unstable test: ${name}`.slice(0, 200),
        description: `This test passes and fails on the same code (seen ${row.times} times, suite ${suite} in ${project}). Find what it depends on that changes from run to run: time, order, shared state, a real network or a fixed sleep. Make it deterministic; do not delete it, skip it or add retries.`,
        area: project === '.' ? null : project,
        source: 'flaky',
        priority: 65,
      });
    } catch (e) { lg.warn(`the repair of "${name}" could not be put on the list: ${e.message}`); }
  }
  return setAside;
}

/**
 * May this failed run be read as good? Only when every single failure is a test set aside, and the change
 * did not touch its file: whoever edits a test has to make it pass.
 * @returns {string[]|null}  the tests excused, or null when something else failed
 */
export function excusedFailures({ project, suite, output, changedPaths = [] }) {
  if (!quarantineOn()) return null;
  const { names, complete } = failingTests(suite, output);
  if (!complete) return null;
  const aside = new Map(db.prepare('SELECT id, name FROM flaky_tests WHERE project = ? AND suite = ? AND quarantined_at IS NOT NULL').all(project, suite).map((r) => [r.name, r.id]));
  if (!names.every((n) => aside.has(n) && !touches(n, suite, project, changedPaths))) return null;
  for (const n of names) db.prepare('UPDATE flaky_tests SET excused = excused + 1, last_seen = ? WHERE id = ?').run(Date.now(), aside.get(n));
  return names;
}

/**
 * Did a change edit the file of this test? Not every runner says which file a test is in: then any test file
 * of the same project may be the one. The same when what looks like a file has no folder and no name of a test.
 */
const touches = (name, suite, project, paths) => {
  const file = fileOfTest(name, suite);
  if (file && paths.some((p) => p === file || p.endsWith(`/${file}`))) return true;
  if (file && (file.includes('/') || isTestPath(file))) return false;
  return paths.some((p) => isTestPath(p) && (project === '.' || p.startsWith(`${project}/`)));
};

export const listFlakyTests = () => db.prepare('SELECT * FROM flaky_tests WHERE times > 0 ORDER BY quarantined_at IS NULL, last_seen DESC LIMIT 100').all()
  .map((r) => ({ id: r.id, project: r.project, suite: r.suite, name: r.name, times: r.times, quarantinedAt: r.quarantined_at, excused: r.excused, lastSeen: r.last_seen }));

/** Let a test decide again. What was seen before no longer counts: it starts from nothing. */
export const releaseFlakyTest = (id) => db.prepare('UPDATE flaky_tests SET quarantined_at = NULL, times = 0, excused = 0 WHERE id = ?').run(Number(id)).changes > 0;

/** A landed change edited these files: the tests in them are judged again as if new. */
export function releaseRepaired(paths = []) {
  const back = db.prepare('SELECT id, project, suite, name FROM flaky_tests WHERE quarantined_at IS NOT NULL').all().filter((r) => touches(r.name, r.suite, r.project, paths));
  back.forEach((r) => releaseFlakyTest(r.id));
  return back.map((r) => r.name);
}

export function listFlakyEvents(limit = 60) {
  return db.prepare('SELECT * FROM flaky_events ORDER BY id DESC LIMIT ?').all(limit)
    .map((r) => ({ id: r.id, project: r.project, suite: r.suite, iterationId: r.iteration_id, attempts: r.attempts, detail: r.detail, ts: r.ts }));
}

export function flakyStats() {
  const total = db.prepare('SELECT COUNT(*) n FROM flaky_events').get().n;
  const since = Date.now() - 7 * 24 * 3600_000;
  const week = db.prepare('SELECT COUNT(*) n FROM flaky_events WHERE ts >= ?').get(since).n;
  const bySuite = db.prepare('SELECT project, suite, COUNT(*) n FROM flaky_events GROUP BY project, suite ORDER BY n DESC LIMIT 5').all();
  return { total, week, topOffenders: bySuite.map((r) => ({ project: r.project, suite: r.suite, count: r.n })) };
}

/**
 * Re-run a suite that just failed, up to `retries` times, to see if it passes non-deterministically.
 *
 * It does not have to pass whole: two unstable tests rarely agree. When no single test failed every time,
 * each of them passed at least once on this same code. `names` are the ones that changed their mind.
 * @returns {Promise<{flaky:boolean, attempts:number, names:string[]}>}
 */
export async function confirmFlaky(worktree, suite, retries = getFlakyRetries(), firstOutput = '') {
  const first = failingTests(suite.id, firstOutput);
  let always = first.complete ? first.names : null; // null: the names are not all known, only a clean pass will do
  const seen = new Set(first.names);
  for (let i = 1; i <= retries; i++) {
    const { exitCode, output } = await runSuite(worktree, suite);
    if (exitCode === 0) return { flaky: true, attempts: i, names: [...seen] };
    const now = failingTests(suite.id, output);
    now.names.forEach((n) => seen.add(n));
    always = always && now.complete ? always.filter((n) => now.names.includes(n)) : null;
    if (always && !always.length) return { flaky: true, attempts: i, names: [...seen] };
  }
  return { flaky: false, attempts: retries, names: [] };
}

// On-demand detection runs a command several times at HEAD and reports inconsistency. Cached +
// background, like the other scanners.
let _lastScan = null;
let _scanning = false;
export const getLastFlakyScan = () => _lastScan;
export const isFlakyScanRunning = () => _scanning;

/**
 * Run a project's suite `runs` times in an isolated worktree at HEAD; a mix of pass and fail means
 * it's flaky.
 */
export async function detectFlaky({ projectDir = '.', runs = 4, commit = 'HEAD' } = {}) {
  const dir = await createSandbox([], commit);
  try {
    const suite = testCommandFor(dir, projectDir);
    if (!suite) return { ran: 0, flaky: false, reason: 'no test suite detected' };
    const codes = [];
    for (let i = 0; i < runs; i++) {
      const res = await runSuite(dir, suite);
      if (toolMissing(res)) return { ran: 0, flaky: false, reason: whyNotRun(res, suite.id) };
      codes.push(res.exitCode);
    }
    const passes = codes.filter((c) => c === 0).length;
    const flaky = passes > 0 && passes < codes.length;
    return { ran: codes.length, passes, fails: codes.length - passes, flaky, codes };
  } finally {
    await removeWorktree(dir);
  }
}

export function startFlakyScan(opts = {}) {
  if (_scanning) return false;
  _scanning = true;
  _lastScan = { running: true, startedAt: Date.now() };
  detectFlaky(opts)
    .then((r) => { _lastScan = { running: false, finishedAt: Date.now(), ...r }; })
    .catch((e) => { _lastScan = { running: false, finishedAt: Date.now(), error: e.message }; })
    .finally(() => { _scanning = false; });
  return true;
}
