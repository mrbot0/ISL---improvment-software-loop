import fs from 'node:fs';
import { constants as SQL } from 'node:sqlite';
import { PLATFORM_DB_PATH, projectDbPath } from '../config.js';
import { databaseKey } from '../closedDatabase.js';
import { openDatabase } from '../sqlite.js';
import { listProjects } from './projects.js';

/**
 * Read-only DATABASE EXPLORER for administrators. It lets an admin inspect every
 * SQLite database ISL keeps — the shared platform DB and each project's own DB —
 * without touching the live handles the app runs on. We open a SEPARATE read-only
 * connection per request (WAL makes concurrent readers safe), list tables, page
 * through rows, and run guarded SELECT-only queries. Nothing here can mutate data.
 *
 * CREDENTIALS NEVER LEAVE. An administrator needs to see that a session exists, not to be able to use it.
 * They are recognised by table and column while SQLite compiles the query, because the name in a result
 * is whatever the query chose to call it.
 */

const MAX_LIMIT = 500;

const CREDENTIALS = new Set(['users.pass_hash', 'users.invite_hash', 'users.totp_secret', 'users.recovery_codes', 'users.pass_before', 'sessions.token', 'webhooks.secret', 'sqlite_stat4.sample']);
/** So that a credential column added tomorrow is hidden before somebody remembers this file. */
const NAMED_LIKE_ONE = /^(\w+_)?(password|passwd|passphrase|pass_hash|password_hash|secret|token|api_?key|private_key|credentials?)$/i;
const isCredential = (table, column) => CREDENTIALS.has(`${table}.${column}`.toLowerCase()) || NAMED_LIKE_ONE.test(column);
const HIDDEN = '(hidden)';
export const quoted = (name) => `"${String(name).replaceAll('"', '""')}"`;

export const tableNames = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
export const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${quoted(table)})`).all().map((c) => ({ name: c.name, type: c.type, pk: !!c.pk, ...(isCredential(table, c.name) ? { hidden: true } : {}) }));

/** Every database the admin can browse: the platform DB + one per project. */
export function listDatabases() {
  const size = (p) => {
    try {
      return fs.statSync(p).size;
    } catch {
      return 0;
    }
  };
  const dbs = [{ id: 'platform', label: 'Platform (users, projects, sessions, audit)', path: PLATFORM_DB_PATH, exists: fs.existsSync(PLATFORM_DB_PATH), sizeBytes: size(PLATFORM_DB_PATH) }];
  for (const p of listProjects({ includeArchived: true })) {
    const path = projectDbPath(p.id);
    dbs.push({ id: `project:${p.id}`, label: `${p.name} — project data`, project: p.id, path, exists: fs.existsSync(path), sizeBytes: size(path) });
  }
  return dbs;
}

/** Resolve a database id ('platform' | 'project:<id>') to a file path we allow. */
function pathFor(dbId) {
  if (dbId === 'platform') return PLATFORM_DB_PATH;
  if (typeof dbId === 'string' && dbId.startsWith('project:')) {
    const id = dbId.slice('project:'.length);
    if (!listProjects({ includeArchived: true }).some((p) => p.id === id)) throw httpError(404, `Unknown project database: ${id}`);
    return projectDbPath(id);
  }
  throw httpError(400, `Unknown database: ${dbId}`);
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** Open a read-only connection, run fn, always close. */
function withDb(dbId, fn) {
  const p = pathFor(dbId);
  if (!fs.existsSync(p)) throw httpError(404, 'That database file does not exist yet.');
  const db = openDatabase(p, { readOnly: true });
  try {
    return fn(db);
  } finally {
    try {
      db.close();
    } catch {
      /* ignore */
    }
  }
}

/** The tables in a database, each with its row count. */
export function listTables(dbId) {
  return withDb(dbId, (db) => tableNames(db).map((name) => {
    let rows = 0;
    try {
      rows = db.prepare(`SELECT COUNT(*) n FROM ${quoted(name)}`).get().n;
    } catch {
      /* view or virtual table */
    }
    return { name, rows };
  }));
}

const isValidTable = (db, table) =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?").get(table);

/** A page of rows from one table, with its column definitions. Newest first when an id exists. */
export function readTable(dbId, table, { limit = 50, offset = 0 } = {}) {
  const lim = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || 50));
  const off = Math.max(0, Number(offset) || 0);
  return withDb(dbId, (db) => {
    if (!isValidTable(db, table)) throw httpError(404, `Unknown table: ${table}`);
    const columns = columnsOf(db, table);
    const hasId = columns.some((c) => c.name === 'id');
    const total = db.prepare(`SELECT COUNT(*) n FROM ${quoted(table)}`).get().n;
    const wanted = columns.map((c) => (c.hidden ? `CASE WHEN ${quoted(c.name)} IS NULL THEN NULL ELSE '${HIDDEN}' END AS ${quoted(c.name)}` : quoted(c.name))).join(', ');
    const rows = db.prepare(`SELECT ${wanted} FROM ${quoted(table)} ORDER BY ${hasId ? '"id" DESC' : 'ROWID DESC'} LIMIT ? OFFSET ?`).all(lim, off);
    return { table, columns, rows: rows.map(clampRow), total, limit: lim, offset: off };
  });
}

// Big blobs (a 200KB diff, a full document body) would swamp the UI — clamp long
// text values for the grid; the admin can still page/scope to see specifics.
function clampRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === 'string' && v.length > 2000 ? `${v.slice(0, 2000)}… (${v.length} chars)` : v instanceof Uint8Array ? `(${v.length} bytes)` : v;
  }
  return out;
}

/** Quoted text, quoted names and comments, cut the way SQLite cuts them: words in there are not commands. */
const NOT_COMMANDS = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;
/** What a read needs to ask SQLite about itself. Full-text search looks at `data_version`. */
const READ_PRAGMAS = new Set(['table_info', 'table_xinfo', 'table_list', 'index_list', 'index_info', 'foreign_key_list', 'data_version']);

/**
 * Let a connection read, and nothing else. SQLite asks about every column while it compiles a query,
 * through any alias, view, subquery or expression, and a credential is answered with NULL: it cannot be
 * shown, compared or sorted by.
 * @returns {Set<string>} the credentials the queries asked for, filled as they are compiled
 */
function onlyReads(db) {
  const hidden = new Set();
  db.setAuthorizer((action, a, b) => {
    if (action === SQL.SQLITE_READ) {
      if (!b || !isCredential(a, b)) return SQL.SQLITE_OK;
      hidden.add(`${a}.${b}`);
      return SQL.SQLITE_IGNORE;
    }
    if (action === SQL.SQLITE_PRAGMA) return READ_PRAGMAS.has(String(a).toLowerCase()) ? SQL.SQLITE_OK : SQL.SQLITE_DENY;
    // A query that calls itself can have no end, and the whole server waits for it.
    return [SQL.SQLITE_SELECT, SQL.SQLITE_FUNCTION].includes(action) ? SQL.SQLITE_OK : SQL.SQLITE_DENY;
  });
  return hidden;
}

/** The same question where there is no authorizer (Node 22): the plan of the query says whether a step feeds itself. */
const callsItself = (db, q, words) => /^(select|with)\b/i.test(words) && db.prepare(`EXPLAIN QUERY PLAN ${q}`).all().some((s) => s.detail === 'RECURSIVE STEP');

/** Run an admin-supplied query — SELECT only, single statement, capped. */
export function runQuery(dbId, sql) {
  const q = String(sql || '').trim();
  const words = q.replace(NOT_COMMANDS, ' ').trim().replace(/[;\s]+$/, '');
  if (!words) throw httpError(400, 'Empty query.');
  // Nobody can give a parameter its value here, and `$a(')` is one to SQLite: the quote in it would hide what follows from the checks below.
  if (/[$@#:?]/.test(words)) throw httpError(400, 'A query here cannot have a parameter ($name, :name, ?): write the value in its place.');
  if (words.includes(';')) throw httpError(400, 'Only a single statement is allowed.');
  if (!/^(select|with|pragma\s+table_info|explain)\b/i.test(words)) throw httpError(400, 'Only read-only SELECT / WITH / PRAGMA table_info / EXPLAIN queries are allowed.');
  if (/\b(attach|detach|insert|update|delete|drop|alter|create|replace|reindex|vacuum)\b/i.test(words)) throw httpError(400, 'That query contains a write/DDL keyword and was blocked.');
  return withDb(dbId, (db) => {
    if (tableNames(db).some((t) => columnsOf(db, t).some((c) => c.hidden))) {
      if (typeof db.setAuthorizer !== 'function') throw httpError(400, databaseKey() ? 'This database holds passwords or keys, and in an encrypted one they cannot be hidden in a free query. The tables can still be opened.' : 'This database holds passwords or keys, and hiding them in a free query needs Node 24.10 or later. The tables can still be opened.');
      // SQLite joins these columns without asking the guard: FULL JOIN ... USING (token) brought tokens out.
      if (/\b(natural|using)\b/i.test(words)) throw httpError(400, 'Write the join with ON: NATURAL and USING are not allowed in a database that holds passwords or keys.');
    }
    const guard = typeof db.setAuthorizer === 'function';
    const hidden = guard ? onlyReads(db) : new Set();
    const rows = [];
    let capped = false;
    try {
      if (!guard && callsItself(db, q, words)) throw httpError(400, 'That query does more than read, or calls itself, so it was refused.');
      const statement = db.prepare(q);
      for (const row of statement.iterate ? statement.iterate() : statement.all()) {
        if (rows.length === MAX_LIMIT) { capped = true; break; }
        rows.push(clampRow(row));
      }
      const columns = rows.length ? Object.keys(rows[0]) : (statement.columns?.() ?? []).map((c) => c.name);
      return { rows, columns, count: rows.length, capped, hidden: [...hidden].sort() };
    } catch (err) {
      throw httpError(400, err.message === 'not authorized' ? 'That query does more than read, or calls itself, so it was refused.' : err.message);
    }
  });
}
