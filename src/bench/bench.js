import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID, PLATFORM_DB_PATH } from '../config.js';
import { budgetState, canStartIteration, getRates } from '../core/costMeter.js';
import { egressPolicy } from '../core/egress.js';
import { usableModels } from '../core/modelAssignments.js';
import { whoAsks } from '../core/whoAsks.js';
import { getDetected } from '../core/models.js';
import { getSetting } from '../db.js';
import { log } from '../logger.js';
import { appendEgress, pdb } from '../platform/platformDb.js';
import { openDatabase } from '../sqlite.js';
import { EDITION, TASKS } from './tasks.js';

/**
 * THE BENCH: the same exercises for every model, with a mark that nobody can argue with.
 *
 * How the changes of a model went in a project says how it did on the tasks it happened to get. Here every model gets the
 * same ones, so two of them can be compared before the work is given to one, and the same one before and after a change
 * of ISL or of the model server.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS bench_results (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  run     INTEGER NOT NULL,          -- when the run it belongs to began: also its name
  edition INTEGER NOT NULL,          -- which exercises: marks of two editions are not compared
  model   TEXT NOT NULL,
  task    TEXT NOT NULL,
  mark    INTEGER,                   -- 0-100; null = it could not be judged
  note    TEXT,
  ms      INTEGER NOT NULL DEFAULT 0,
  tokens  INTEGER NOT NULL DEFAULT 0,
  steps   INTEGER NOT NULL DEFAULT 0,
  ts      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bench_model ON bench_results(model, run);`);

const lg = log.for('bench');
const CHILD = fileURLToPath(new URL('./child.js', import.meta.url));
const MINUTES = 15; // for one exercise: a model on a slow computer is slow, not wrong
const AT_ONCE = 4;
let now = null; // { child, run, models, model, task, done, total, by }
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

export function startBench({ models, by = 'operator', minutes = MINUTES } = {}) {
  if (now) throw bad('The exercises are already being done.', 409);
  const known = new Set(usableModels().map((m) => m.id));
  const chosen = [...new Set([models].flat().map(String))].filter((m) => known.has(m));
  if (!chosen.length) throw bad('Choose at least one of the models that can be used now.');
  if (chosen.length > AT_ONCE) throw bad(`At most ${AT_ONCE} models at a time.`);
  const budget = canStartIteration();
  if (!budget.allowed) throw bad(`Not started: ${budget.reason}`, 409);

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-bench-'));
  const child = fork(CHILD, [], { env: { ...process.env, ISL_DATA_DIR: path.join(home, 'data') }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: process.execArgv.filter((a) => /^--(max-old-space-size|no-warnings)/.test(a)) });
  const mine = { child, run: Date.now(), models: chosen, model: null, task: null, done: 0, total: chosen.length * TASKS.length, by,
    projectId: ACTIVE_PROJECT_ID, askedBy: whoAsks(), records: path.join(home, 'data', path.basename(PLATFORM_DB_PATH)), copied: { egress_ledger: 0, model_usage: 0 } };
  now = mine;
  let said = '';
  let problem = null;
  child.stderr.on('data', (b) => { said = (said + b).slice(-2000); });
  child.on('message', (m) => {
    if (m.type === 'started') Object.assign(mine, { model: m.model, task: m.task });
    else if (m.type === 'error') problem = m.message;
    else if (m.type === 'done') { collect(mine); keep(mine, m); }
    emit('bench.progress', benchNow());
  });
  // A call is in the record of this installation within moments of being made, and not when the exercise is over.
  mine.watch = setInterval(() => { if (!collect(mine)) { problem = 'the limit on spending is reached'; child.kill(); } }, 2000);
  mine.watch.unref();
  child.on('error', (err) => { problem ??= err.message; });
  child.on('exit', (code) => {
    clearInterval(mine.watch);
    collect(mine); // also what it had asked when it was stopped
    if (now === mine) now = null;
    fs.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
    if (code && !mine.stopped) lg.warn(`the exercises stopped: ${problem || said || `code ${code}`}`);
    emit('bench.finished', { run: mine.run, models: mine.models, done: mine.done, total: mine.total, stopped: !!mine.stopped, error: mine.stopped || mine.done === mine.total ? null : problem || 'it ended before the last exercise' });
  });
  child.send({ models: chosen, exercises: TASKS.map((t) => t.id), home, policy: egressPolicy(), isolation: isolationSettings(), budget: leftToSpend(), rates: getRates(), minutes });
  lg.info(`${chosen.join(', ')}: ${mine.total} exercises`);
  emit('bench.progress', benchNow());
  return benchNow();
}

/** Where the code of an exercise may run is the choice made for this project. */
const isolationSettings = () => Object.fromEntries(['verification.requireIsolation', 'verification.image'].map((k) => [k, getSetting(k, null)]).filter(([, v]) => v !== null));

/** What the limits still allow, for the process that asks: it refuses a call by itself, before it is made. */
function leftToSpend() {
  const { budget, tokens, cost } = budgetState();
  const left = (limit, spent) => (limit == null ? null : Math.max(1e-9, limit - (spent || 0)));
  return { period: 'month', hardTokens: left(budget.hardTokens, tokens), hardCost: left(budget.hardCost, cost) };
}

function keep(mine, m) {
  mine.done++;
  pdb.prepare('INSERT INTO bench_results (run, edition, model, task, mark, note, ms, tokens, steps, ts) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(mine.run, EDITION, m.model, m.task, m.mark, m.note ?? null, m.ms, m.tokens ?? 0, m.steps ?? 0, Date.now());
}

/**
 * The calls are made for this installation: its record has them all, and its limits count them. They are read where the
 * other process writes them, so one that is stopped in the middle leaves nothing out.
 * @returns {boolean} whether there is still something to spend
 */
function collect(mine) {
  if (!fs.existsSync(mine.records)) return true;
  let theirs;
  try {
    theirs = openDatabase(mine.records, { readOnly: true });
    const fresh = (table) => {
      if (!theirs.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(table)) return [];
      const rows = theirs.prepare(`SELECT * FROM ${table} WHERE id > ? ORDER BY id`).all(mine.copied[table]);
      if (rows.length) mine.copied[table] = rows.at(-1).id;
      return rows;
    };
    copy(mine, fresh('egress_ledger'), fresh('model_usage'));
  } catch (err) { lg.warn(`could not read the calls of the exercises: ${err.message}`); } finally { theirs?.close(); }
  return canStartIteration().allowed;
}

function copy(mine, calls, usage) {
  for (const c of calls) appendEgress({ projectId: mine.projectId, purpose: 'bench', provider: c.provider, model: c.model, host: c.host, destination: c.destination, decision: c.decision, reason: c.reason, bytes: c.bytes, parts: c.parts, redactions: c.redactions, masked: c.masked, tripwires: JSON.parse(c.tripwires || '[]'), payloadSha: c.payload_sha, payload: c.payload });
  const use = pdb.prepare('INSERT INTO model_usage (ts, project_id, purpose, provider, model, prompt_tokens, eval_tokens, ms, failed, person) VALUES (?,?,?,?,?,?,?,?,?,?)');
  for (const u of usage) use.run(u.ts, mine.projectId, 'bench', u.provider, u.model, u.prompt_tokens, u.eval_tokens, u.ms, u.failed, mine.askedBy);
}

export function stopBench() {
  if (!now) return { stopped: false };
  now.stopped = true;
  now.child.kill();
  return { stopped: true, models: now.models };
}
export const benchNow = () => now && { run: now.run, models: now.models, model: now.model, task: now.task, done: now.done, total: now.total };

const average = (rows) => { const judged = rows.filter((r) => r.mark !== null); return judged.length ? Math.round(judged.reduce((n, r) => n + r.mark, 0) / judged.length) : null; };

/** The last run of every model, with how it did the time before. */
export function benchBoard() {
  const byModel = Map.groupBy(pdb.prepare('SELECT * FROM bench_results WHERE edition = ? ORDER BY run DESC, id').all(EDITION), (r) => r.model);
  const installed = new Set((getDetected()?.models ?? []).map((m) => m.id));
  return {
    exercises: TASKS.map(({ id, title, task }) => ({ id, title, agent: task.agent })),
    models: usableModels().map((m) => m.id),
    running: benchNow(),
    board: [...byModel].map(([model, rows]) => {
      const runs = [...Map.groupBy(rows, (r) => r.run).values()];
      // One that was stopped half way is shown only when there is nothing better: its average is of other exercises.
      const whole = runs.filter((r) => r.length === TASKS.length);
      const [last, before] = whole.length ? whole : runs;
      return {
        model, installed: installed.has(model), at: last[0].run, average: average(last), before: before && last.length === before.length ? average(before) : null, runs: runs.length,
        ms: last.reduce((n, r) => n + r.ms, 0), tokens: last.reduce((n, r) => n + r.tokens, 0),
        marks: last.map((r) => ({ task: r.task, mark: r.mark, note: r.note, ms: r.ms })),
      };
    }).sort((a, b) => (b.average ?? -1) - (a.average ?? -1) || a.ms - b.ms),
  };
}
