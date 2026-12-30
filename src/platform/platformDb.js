import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PLATFORM_DB_PATH, TEAM_OF } from '../config.js';
import { PLATFORM_STEPS, migrate } from '../migrations.js';
import { openDatabase } from '../sqlite.js';
import { closeDatabases } from './closeDatabases.js';
import { logPage } from './logPages.js';
import { applyPendingRestore } from './restore.js';
import { appendChained, patientWriter, verifyChain, sealChain, checkpointDDL } from './hashChain.js';

/**
 * The PLATFORM database — one, shared across every project.
 *
 * It holds the things that live *above* any single project: the project registry
 * (which code folders ISL manages), the user directory, and login sessions. Each
 * project's own working data (agents, iterations, proposals, context, …) lives in
 * a separate per-project SQLite file under .data/projects/<id>/ and is reached
 * through the swappable handle in db.js. Keeping the two apart is what lets you
 * switch the active project without dropping who is logged in.
 */

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.dirname(PLATFORM_DB_PATH), { recursive: true });

// A backup somebody asked to bring back takes the place of the databases now, before anything opens them.
// The team of one project never does it: the main server has them open.
export const restoredAtStart = TEAM_OF ? null : applyPendingRestore();
// The key of the databases can be new, and what came back from a backup can be older than it.
if (!TEAM_OF) closeDatabases();

export const pdb = openDatabase(PLATFORM_DB_PATH, { lasting: true });
migrate(pdb, PLATFORM_STEPS, 'The database of the platform');

pdb.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id           TEXT PRIMARY KEY,               -- slug, also the data-dir name
  name         TEXT NOT NULL,
  code_path    TEXT NOT NULL,                  -- absolute folder ISL analyses & improves
  base_branch  TEXT,                           -- override; NULL = detect from checkout
  description  TEXT NOT NULL DEFAULT '',
  color        TEXT NOT NULL DEFAULT 'brand',
  archived     INTEGER NOT NULL DEFAULT 0,
  context_ready INTEGER NOT NULL DEFAULT 0,    -- has the Context Manager onboarded it?
  closed       INTEGER NOT NULL DEFAULT 0,     -- only who was given a role in it sees it (rbac.js)
  kind         TEXT,                           -- new | existing; NULL: added before anybody asked (projectBrief.js)
  brief        TEXT,                           -- JSON: the answers given then, until the project is opened for the first time
  created_by   TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL DEFAULT '',
  role         TEXT NOT NULL DEFAULT 'user',   -- admin | user | viewer
  rights       TEXT,                           -- JSON: what they may do with ISL itself (rights.js); an admin needs none
  status       TEXT NOT NULL DEFAULT 'pending',-- pending (no password yet) | active | disabled
  pass_hash    TEXT,                           -- scrypt: salt:hash (hex)
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  last_login   INTEGER,
  invite_hash    TEXT,                         -- of the one-time code a pending account is claimed with
  invite_expires INTEGER,
  totp_secret    TEXT,                         -- sealed (secretBox.js); the key of the authenticator app
  totp_since     INTEGER,                      -- NULL while the key was given but not confirmed yet
  totp_step      INTEGER,                      -- the last code used, so that it is not used twice
  recovery_codes TEXT,                         -- JSON: hashes of the codes for a lost phone
  source         TEXT,                         -- who vouches for this account: NULL = a password chosen here, 'sso' | 'scim' = the company
  external_id    TEXT,                         -- what the directory of the company calls them
  pass_set_at    INTEGER,                      -- when the password was chosen
  pass_before    TEXT,                         -- JSON: fingerprints of the ones used before, when the company forbids using them again
  suspended_by   TEXT                          -- while it is suspended: 'here' | 'scim'. The directory gives back only what it took away
);

-- Who somebody is for the sign-in of the company. The email can change hands, this pair does not.
CREATE TABLE IF NOT EXISTS company_identities (
  issuer    TEXT NOT NULL,
  subject   TEXT NOT NULL,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  linked_at INTEGER NOT NULL,
  PRIMARY KEY (issuer, subject)
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,                 -- opaque random id (hex)
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip         TEXT,
  agent      TEXT,
  proved_at  INTEGER,                          -- when the password was last typed in it; NULL = when it was opened
  via        TEXT                              -- 'sso' when the company said who it is; NULL = a password
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Who holds which role in which project. What somebody is on the platform (admin/user/viewer) is in the users table.
CREATE TABLE IF NOT EXISTS project_roles (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  granted_by TEXT,
  expires_at INTEGER,                 -- after this it counts no more; NULL = until somebody takes it away
  UNIQUE(project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_roles_user ON project_roles(user_id);

-- The roles a company made for itself. They are the same in every project.
CREATE TABLE IF NOT EXISTS custom_roles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  description  TEXT NOT NULL DEFAULT '',
  capabilities TEXT NOT NULL,         -- JSON: the ones ticked
  created_at   INTEGER NOT NULL,
  created_by   TEXT,
  updated_at   INTEGER NOT NULL
);

-- Groups of people, and the roles given to a whole group (groups.js).
CREATE TABLE IF NOT EXISTS people_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'here',    -- who decides who is in it: here | sso | scim
  external_id TEXT,                            -- what the directory of the company calls it
  created_at  INTEGER NOT NULL,
  created_by  TEXT,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  added_by TEXT,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
CREATE TABLE IF NOT EXISTS group_roles (
  group_id   TEXT NOT NULL,
  project_id TEXT NOT NULL,                    -- '*' = every project that is not closed
  role       TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  granted_by TEXT,
  PRIMARY KEY (group_id, project_id)
);

-- Keys for scripts (keys.js): each one acts as the person who made it, with less than they may do.
CREATE TABLE IF NOT EXISTS api_keys (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  hash       TEXT NOT NULL UNIQUE,             -- SHA-256: the key itself is shown once and never kept
  ends_with  TEXT NOT NULL,
  scope      TEXT NOT NULL,                    -- read | work | release
  project_id TEXT,                             -- good only while this project is open; NULL = any
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  used_from  TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

-- The browsers and phones a person wants to be told things on, with the page closed (src/connect/push.js).
CREATE TABLE IF NOT EXISTS push_devices (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mark        TEXT NOT NULL UNIQUE,       -- SHA-256 of the address: the browser recognises itself by it
  address     TEXT NOT NULL,              -- sealed: whoever has it can write to that browser
  name        TEXT NOT NULL,
  everything  INTEGER NOT NULL DEFAULT 0, -- 0 = only warnings and errors
  time_zone   TEXT,
  created_at  INTEGER NOT NULL,
  last_at     INTEGER,
  last_answer TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);

-- Cross-project audit trail (logins, project switches, admin actions). The
-- per-project logs stay per project; this is the platform-level record.
CREATE TABLE IF NOT EXISTS audit (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       INTEGER NOT NULL,
  actor    TEXT,                               -- user id / email / 'system'
  action   TEXT NOT NULL,
  target   TEXT,
  detail   TEXT,
  prev_hash TEXT,                              -- the chain; NULL on the rows written before there was one
  row_hash  TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(id DESC);

-- Platform-wide settings (not per user).
CREATE TABLE IF NOT EXISTS platform_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- PER-USER PREFERENCES. Theme, density, locale and landing view lived in localStorage, which means
-- they were per BROWSER: a second machine, a private window or a cleared cache lost them, and an
-- administrator could not set a sensible default for anyone. One JSON document per user rather than
-- a key/value row each — preferences are always read as a set, and a partial read is never useful.
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prefs      TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

-- EGRESS LEDGER — one row per model call ISL makes, anywhere, for any purpose.
--
-- This is the answer to the question a security review always asks: "what of our code left the
-- building, and to whom?". It is hash-CHAINED (row_hash covers prev_hash) so an operator with
-- database access cannot quietly delete or rewrite a call after the fact without the chain failing
-- verification. The payload itself is NOT stored by default — only its SHA-256, which proves what
-- was sent without becoming a second copy of the source code to protect.
CREATE TABLE IF NOT EXISTS egress_ledger (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          INTEGER NOT NULL,
  project_id  TEXT,
  purpose     TEXT NOT NULL,                  -- implement | review | chat | embed | research | …
  provider    TEXT NOT NULL,                  -- ollama | openai-compatible
  model       TEXT,
  host        TEXT NOT NULL,
  destination TEXT NOT NULL,                  -- local | remote
  decision    TEXT NOT NULL,                  -- allow | deny
  reason      TEXT,
  bytes       INTEGER NOT NULL DEFAULT 0,
  parts       INTEGER NOT NULL DEFAULT 0,     -- messages / inputs in the payload
  redactions  INTEGER NOT NULL DEFAULT 0,
  masked      INTEGER NOT NULL DEFAULT 0,     -- people, cards and customer codes replaced by a name
  tripwires   TEXT NOT NULL DEFAULT '[]',     -- excluded files whose content was found in the payload
  payload_sha TEXT NOT NULL,
  payload     TEXT,                           -- only when the operator opts into full capture
  prev_hash   TEXT NOT NULL,
  row_hash    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_egress_ts ON egress_ledger(id DESC);

`);

// Sealed checkpoints for each chain — see hashChain.js for why a chain that cannot be truncated is
// not operable. Same shape for every chain, so one verifier handles them all.
pdb.exec(checkpointDDL('egress_checkpoints'));
pdb.exec(checkpointDDL('audit_checkpoints'));

const now = () => Date.now();
const J = (v) => JSON.stringify(v ?? null);
const P = (v, dflt = null) => {
  if (v == null) return dflt;
  try {
    return JSON.parse(v);
  } catch {
    return dflt;
  }
};

/* -------------------------------- settings -------------------------------- */

export function getPlatformSetting(key, dflt = null) {
  const row = pdb.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key);
  return row ? P(row.value, dflt) : dflt;
}
export function setPlatformSetting(key, value) {
  pdb.prepare(
    'INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, J(value));
  return value;
}

/* ---------------------------- user preferences ---------------------------- */

/**
 * What a user may store, and what the value must look like.
 *
 * An allow-list rather than a free-form blob: preferences are written by the client and read back
 * into the DOM (`data-theme`, `data-density`), so accepting arbitrary keys and values would let one
 * user's stored string become another surface's input. Anything unrecognised is dropped silently —
 * a rejected preference is not worth failing a request over, but it must not be persisted either.
 */
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(x)))].slice(0, 60) : []);
const day = (v) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : null);
const hour = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
const knownZone = (v) => { try { return typeof v === 'string' && v.length < 60 && !!new Intl.DateTimeFormat('en', { timeZone: v }); } catch { return false; } };
const COLUMN = /^[a-z][\w.-]{0,40}$/i;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const columnsIn = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && COLUMN.test(x)))].slice(0, 60) : undefined);
/** Only what is there and has the right shape: what is left out means "as the page has it". */
const tableOf = (t) => Object.fromEntries(Object.entries({
  sort: COLUMN.test(t.sort?.key ?? '') && ['asc', 'desc'].includes(t.sort.dir) ? { key: t.sort.key, dir: t.sort.dir } : undefined,
  group: typeof t.group === 'string' && COLUMN.test(t.group) ? t.group : undefined,
  order: columnsIn(t.order), hidden: columnsIn(t.hidden), pinned: columnsIn(t.pinned),
  widths: t.widths && typeof t.widths === 'object' ? Object.fromEntries(Object.entries(t.widths).filter(([k, w]) => COLUMN.test(k) && Number.isFinite(w) && w >= 40 && w <= 2000).slice(0, 60)) : undefined,
}).filter(([, x]) => x !== undefined));
const PREF_SCHEMA = {
  theme: (v) => (['dark', 'light', 'system'].includes(v) ? v : null),
  contrast: (v) => (['normal', 'high'].includes(v) ? v : null),
  palette: (v) => (['default', 'colourblind'].includes(v) ? v : null),
  density: (v) => (['comfortable', 'compact'].includes(v) ? v : null),
  locale: (v) => (typeof v === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(v) ? v : null),
  zone: (v) => (v === '' || knownZone(v) ? v : null), // of the hours this person reads; empty is the one of the computer in front of them
  defaultView: (v) => (typeof v === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(v) ? v : null),
  // Dismissing the first-run tour is a preference like any other: per user, and it must not come
  // back on another machine. Only `true` is storable — "un-dismiss" is not a thing the UI offers,
  // and accepting `false` would let a stale client resurrect it.
  tourDismissed: (v) => (v === true ? true : null),
  toured: ids, // the steps of the first tour that are done by having had a look
  news: (v) => (DATE.test(v) ? v : null), // the last thing that is new this person was told of
  // Pages with their filters, under the names the person gave them. They become links, so the shape is strict.
  views: (v) => (Array.isArray(v) ? v
    .filter((x) => typeof x?.name === 'string' && x.name.trim() && typeof x.to === 'string' && /^[a-z][a-z0-9-]*(\/[a-z0-9-]+)*(\?[\w.~%+*=&:-]*)?$/i.test(x.to) && x.to.length <= 600)
    .slice(0, 30).map((x) => ({ name: x.name.trim().slice(0, 60), to: x.to })) : null),
  // Which panels the first page shows, and in which order.
  home: (v) => (v && typeof v === 'object' ? { order: ids(v.order), hidden: ids(v.hidden) } : null),
  // The groups of the menu that are closed, and whether a letter alone does something.
  menu: (v) => (v && typeof v === 'object' ? { closed: ids(v.closed) } : null),
  keys: (v) => (typeof v === 'boolean' ? v : null),
  // The messages of the company this person has read and put away.
  noticesClosed: (v) => (Array.isArray(v) ? v.filter((id) => typeof id === 'string' && /^[0-9a-f]{12}$/.test(id)).slice(-60) : null),
  fleetAs: (v) => (['cards', 'rows'].includes(v) ? v : null), // how the agents are shown
  // How each table is arranged: order of the rows, columns hidden, moved, widened or kept in sight, groups.
  tables: (v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).filter(([k, t]) => COLUMN.test(k) && t && typeof t === 'object').slice(-80).map(([k, t]) => [k, tableOf(t)])) : null),
  // The last so many days, or two dates that somebody chose.
  period: (v) => ([7, 30, 90].includes(v) ? v : DATE.test(v?.from) && DATE.test(v?.to) && v.from <= v.to ? { from: v.from, to: v.to } : null),
  foldLines: (v) => (typeof v === 'boolean' ? v : null), // in the editor
  // When this person last looked at each project, to tell them what has changed since.
  seen: (v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).filter(([k, ts]) => /^[\w-]{1,80}$/.test(k) && Number.isFinite(ts)).sort((a, b) => b[1] - a[1]).slice(0, 50)) : null),
  // The notifications this person does not want to be told about, and the hours when they want silence.
  quiet: (v) => (v && typeof v === 'object' ? { kinds: ids(v.kinds), from: hour(v.from), to: hour(v.to) } : null),
  // When this person is not there, and who decides on the reviews in their place (also when they are late).
  away: (v) => (v && typeof v === 'object' ? { from: day(v.from), until: day(v.until), substitute: typeof v.substitute === 'string' && /^[\w-]{1,80}$/.test(v.substitute) ? v.substitute : null } : null),
};

export const PREF_KEYS = Object.keys(PREF_SCHEMA);

export function getUserPrefs(userId) {
  if (!userId) return {};
  const row = pdb.prepare('SELECT prefs FROM user_prefs WHERE user_id = ?').get(userId);
  return P(row?.prefs, {}) || {};
}

/**
 * Merge a patch into a user's preferences. Merge, not replace: a client that knows about three
 * preferences must not wipe a fourth that a newer build added.
 */
export function setUserPrefs(userId, patch = {}) {
  if (!userId) return {};
  const current = getUserPrefs(userId);
  const next = { ...current };
  for (const [k, raw] of Object.entries(patch)) {
    const validate = PREF_SCHEMA[k];
    if (!validate) continue;
    const v = validate(raw);
    if (v != null) next[k] = v;
  }
  pdb.prepare(
    `INSERT INTO user_prefs (user_id, prefs, updated_at) VALUES (?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at`,
  ).run(userId, J(next), now());
  return next;
}

/* --------------------------------- audit ---------------------------------- */

/** The fields the audit chain commits to, in a fixed order. */
const auditCanonical = (r) =>
  [r.ts, r.actor ?? '', r.action, r.target ?? '', r.detail ?? ''].join(' ');

const lost = (err, row) => console.error(`[record] a row could not be written: ${row.action ?? row.purpose}: ${err.message}`);
const addAudit = (row) => appendChained(pdb, 'audit', row, { canonical: auditCanonical, seals: 'audit_checkpoints' });
const addEgress = (row) => appendChained(pdb, 'egress_ledger', row, { canonical: egressCanonical, seals: 'egress_checkpoints' });
const auditRows = patientWriter(addAudit, { report: lost });
const egressRows = patientWriter(addEgress, { report: lost });

/**
 * Before leaving, what is still waiting. The database has one more chance, and a short one: whoever asked this process to
 * leave does not wait long. What does not go in is left in a file, and the next process that opens the database writes it.
 */
const LEFT = /^record-late-[\w-]+\.json$/;
process.on('exit', () => {
  if (auditRows.rest().length + egressRows.rest().length && pdb.isOpen !== false) {
    try { pdb.exec('PRAGMA busy_timeout = 1000'); auditRows.flush(); egressRows.flush(); } catch { /* it goes in the file */ }
  }
  const rows = { audit: auditRows.rest(), egress: egressRows.rest() };
  if (!rows.audit.length && !rows.egress.length) return;
  const file = path.join(DATA_DIR, `record-late-${now()}-${process.pid}.json`);
  try {
    fs.writeFileSync(`${file}.part`, JSON.stringify(rows), { mode: 0o600, flush: true });
    fs.renameSync(`${file}.part`, file);
  } catch (err) { for (const row of [...rows.audit, ...rows.egress]) lost(err, row); }
});

/** The rows of a process that left before the database had time for them. Nobody else can write meanwhile, so they go in once. */
export function takeLateRows() {
  for (const name of fs.readdirSync(DATA_DIR).filter((n) => LEFT.test(n)).sort()) {
    const file = path.join(DATA_DIR, name);
    const taken = `${file}.taken`;
    try { pdb.exec('BEGIN IMMEDIATE'); } catch { return; } // no time now either: they stay where they are
    try {
      if (fs.existsSync(file)) { // or another process has just written them
        const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
        rows.audit.forEach(addAudit);
        rows.egress.forEach(addEgress);
        fs.renameSync(file, taken);
      }
      pdb.exec('COMMIT');
    } catch (err) {
      try { pdb.exec('ROLLBACK'); } catch { /* it was undone already */ }
      if (fs.existsSync(taken)) fs.renameSync(taken, file);
      console.error(`[record] the rows left in ${name} could not be written: ${err.message}`);
      continue;
    }
    fs.rmSync(taken, { force: true });
  }
}

/**
 * Record a platform action. Hash-chained, so an operator with database access can still APPEND but
 * cannot rewrite what an approver did last week without verification failing at that row — which is
 * the whole point of a change-control record.
 */
export function audit(action, { actor = 'system', target = null, detail = null } = {}) {
  try {
    const row = {
      ts: now(),
      actor,
      action,
      target,
      detail: detail == null ? null : typeof detail === 'string' ? detail : J(detail),
    };
    auditRows.add(row);
  } catch {
    /* audit must never throw — a failed record must not break the action it was recording */
  }
}

export function listAudit(limit = 100) {
  return pdb.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(limit);
}
/** A page of the same, with the filters of whoever is looking for something. */
export const auditPage = (asked) => logPage({ ...asked, db: pdb, table: 'audit', filters: { when: ['ts', 'time'], who: ['actor', 'text'], what: ['action', 'text'], target: ['target', 'text'] } });

/**
 * Is the platform audit trail intact? The rows written before there was a chain are reported apart
 * (`unchainedLegacy`), not counted as verified: "proven from this date" is honest, "all of it" would not be.
 */
export function verifyAuditChain() {
  return verifyChain({ db: pdb, table: 'audit', canonical: auditCanonical, seals: 'audit_checkpoints' });
}

export function sealAuditSegment({ upToId = null, actor = 'system', note = null } = {}) {
  const r = sealChain({ db: pdb, table: 'audit', seals: 'audit_checkpoints', canonical: auditCanonical, upToId, actor, note, now: now() });
  if (r.sealed) audit('audit.sealed', { actor, target: String(r.upToId), detail: { archived: r.archived, headHash: r.headHash, note } });
  return r;
}

/* ----------------------------- egress ledger ------------------------------ */

/** The fields the egress chain commits to, in a fixed order — the canonical form hashed. */
const egressCanonical = (r) => [
  r.ts, r.project_id ?? '', r.purpose, r.provider, r.model ?? '', r.host, r.destination,
  r.decision, r.reason ?? '', r.bytes, r.parts, r.redactions, r.tripwires, r.payload_sha,
  ...(r.masked ? [`masked:${r.masked}`] : []), // the rows from before it was counted keep their hash
].join(' ');

/**
 * Append one call to the ledger. Never throws: an accounting failure must not break the call it is
 * accounting for — but it is reported, because a ledger with silent holes is worse than none.
 * @returns {{id:number, row_hash:string}|{late:number}|{error:string}} `late`: the database had no time, and it goes in as soon as it has
 */
export function appendEgress(row) {
  try {
    const r = {
      ts: now(),
      project_id: row.projectId ?? null,
      purpose: row.purpose || 'unknown',
      provider: row.provider || 'unknown',
      model: row.model ?? null,
      host: row.host || '',
      destination: row.destination || 'unknown',
      decision: row.decision || 'allow',
      reason: row.reason ?? null,
      bytes: row.bytes | 0,
      parts: row.parts | 0,
      redactions: row.redactions | 0,
      masked: row.masked | 0,
      tripwires: J(row.tripwires || []),
      payload_sha: row.payloadSha || '',
      payload: row.payload ?? null,
    };
    return egressRows.add(r);
  } catch (err) {
    return { error: err.message };
  }
}

/** Is the egress ledger intact? Delegates to the shared chain verifier. */
export function verifyEgressChain() {
  return verifyChain({ db: pdb, table: 'egress_ledger', canonical: egressCanonical, seals: 'egress_checkpoints' });
}

export function listEgressCheckpoints(limit = 20) {
  return pdb.prepare('SELECT * FROM egress_checkpoints ORDER BY id DESC LIMIT ?').all(limit);
}

/** Seal the ledger up to a given row and archive it. See hashChain.js for why this exists. */
export function sealEgressSegment({ upToId = null, actor = 'system', note = null } = {}) {
  const r = sealChain({ db: pdb, table: 'egress_ledger', seals: 'egress_checkpoints', canonical: egressCanonical, upToId, actor, note, now: now() });
  if (r.sealed) audit('egress.sealed', { actor, target: String(r.upToId), detail: { archived: r.archived, headHash: r.headHash, note } });
  return r;
}

/** What went, or tried to go, out of this machine: how many times, and to whom. */
export function leftThisMachine({ days = 14, projectId = null } = {}) {
  const rows = pdb.prepare(
    `SELECT host, decision, COUNT(*) n, MAX(ts) last, SUM(redactions) hidden FROM egress_ledger
     WHERE destination = 'remote' AND ts >= ? AND (project_id IS ? OR ? IS NULL) GROUP BY host, decision ORDER BY n DESC`,
  ).all(now() - days * 86_400_000, projectId, projectId);
  const went = rows.filter((r) => r.decision === 'allow');
  const count = (list) => list.reduce((a, r) => a + r.n, 0);
  return {
    calls: count(went), refused: count(rows) - count(went), hosts: went.map((r) => r.host),
    byHost: rows.map((r) => ({ host: r.host, allowed: r.decision === 'allow', times: r.n, last: r.last, hidden: r.hidden || 0 })),
  };
}

const EGRESS_ROW = 'id, ts, project_id, purpose, provider, model, host, destination, decision, reason, bytes, parts, redactions, masked, tripwires, payload_sha';
const EGRESS_FILTERS = { when: ['ts', 'time'], decision: ['decision', 'choice'], destination: ['destination', 'choice'], purpose: ['purpose', 'text'], host: ['host', 'text'], model: ['model', 'text'] };
export function egressPage(asked) {
  const page = logPage({ ...asked, db: pdb, table: 'egress_ledger', select: EGRESS_ROW, filters: EGRESS_FILTERS });
  return { ...page, rows: page.rows.map((r) => ({ ...r, tripwires: P(r.tripwires, []) })) };
}
export const listEgress = ({ limit = 100, ...query } = {}) => egressPage({ limit, query }).rows;

/** Aggregate view for the dashboard: volume and denials, split by destination. */
export function egressSummary() {
  const row = pdb.prepare(
    `SELECT COUNT(*) AS calls,
            SUM(CASE WHEN destination = 'remote' THEN 1 ELSE 0 END) AS remoteCalls,
            SUM(CASE WHEN decision = 'deny' THEN 1 ELSE 0 END) AS denied,
            SUM(CASE WHEN destination = 'remote' THEN bytes ELSE 0 END) AS remoteBytes,
            SUM(redactions) AS redactions,
            SUM(masked) AS masked,
            MIN(ts) AS since
     FROM egress_ledger`,
  ).get();
  return {
    calls: row?.calls || 0,
    remoteCalls: row?.remoteCalls || 0,
    denied: row?.denied || 0,
    remoteBytes: row?.remoteBytes || 0,
    redactions: row?.redactions || 0,
    masked: row?.masked || 0,
    since: row?.since || null,
  };
}

takeLateRows(); // last: it needs everything above
