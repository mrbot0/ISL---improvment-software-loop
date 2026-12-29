import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as breathe } from 'node:timers/promises';
import { PLATFORM_STEPS, PROJECT_STEPS, versionOf } from '../migrations.js';
import { openDatabase } from '../sqlite.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { listProjects } from './projects.js';
import { BACKUPS_DIR, askRestore, placeOf, restoreIsPending, sha256Of } from './restore.js';

/**
 * COPIES OF EVERYTHING ISL REMEMBERS.
 *
 * One folder for each backup, with one file for each database and a list with their fingerprints. SQLite writes
 * the copy (`VACUUM INTO`): it is whole even while ISL is working, which a copied file would not be. The sessions
 * are left out, so nobody comes back signed in; the key that opens the encrypted secrets is not in here either
 * (secretBox.js), and has to be kept by itself.
 */

const fail = (status, message) => Object.assign(new Error(message), { status });
const NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:-\d+)?-(auto|manual|restore)$/;
const LIST = 'backup.json';
/** Copies made by ISL itself before a restore: a few are enough, and nobody chose to keep them. */
const KEEP_BEFORE_RESTORE = 3;

/* --------------------------------- settings -------------------------------- */

const DEFAULTS = { everyHours: 24, keep: 7 };
export const backupSettings = () => ({ ...DEFAULTS, ...getPlatformSetting('backups', {}) });
export function setBackupSettings(patch = {}, actor = 'system') {
  const next = backupSettings();
  for (const [key, min, max] of [['everyHours', 0, 24 * 30], ['keep', 1, 100]]) {
    if (patch[key] === undefined) continue;
    const n = Number(patch[key]);
    if (!Number.isInteger(n) || n < min || n > max) throw fail(400, `"${key}" must be a whole number between ${min} and ${max}`);
    next[key] = n;
  }
  setPlatformSetting('backups', next);
  audit('backup.settings', { actor, detail: next });
  return next;
}

/* ---------------------------------- making --------------------------------- */

const stamp = (at) => new Date(at).toISOString().slice(0, 19).replaceAll(':', '-');
let making = null;

/** Only one at a time: who asks while one is being made gets that one. */
export const createBackup = (options) => (making ??= make(options).finally(() => { making = null; }));

async function make({ kind = 'manual', by = 'system', now = Date.now() } = {}) {
  let name = `${stamp(now)}-${kind}`;
  for (let n = 2; fs.existsSync(path.join(BACKUPS_DIR, name)); n++) name = `${stamp(now)}-${n}-${kind}`;
  const part = path.join(BACKUPS_DIR, `.${name}.part`);
  fs.rmSync(part, { recursive: true, force: true });
  fs.mkdirSync(part, { recursive: true, mode: 0o700 });
  try {
    const files = [];
    const all = [{ id: 'platform', name: 'platform' }, ...listProjects({ includeArchived: true }).map((p) => ({ id: p.id, name: p.name }))];
    for (const { id, name: label } of all) {
      const from = placeOf(id);
      if (!fs.existsSync(from)) continue; // a project nobody opened yet
      const file = `${id === 'platform' ? '' : 'project-'}${id}.db`;
      const to = path.join(part, file);
      const db = openDatabase(from, { readOnly: true });
      let schema;
      try { schema = versionOf(db); db.prepare('VACUUM INTO ?').run(to); } finally { db.close(); }
      if (id === 'platform') withoutSessions(to);
      files.push({ id, name: label, file, bytes: fs.statSync(to).size, sha256: sha256Of(to), schema });
      await breathe(); // one database at a time: the others can ask their questions in between
    }
    fs.writeFileSync(path.join(part, LIST), JSON.stringify({ at: now, by, kind, files }, null, 1), { mode: 0o600 });
    fs.renameSync(part, path.join(BACKUPS_DIR, name));
  } catch (err) {
    fs.rmSync(part, { recursive: true, force: true });
    throw err;
  }
  audit('backup.created', { actor: by, target: name });
  dropOldOnes();
  return readBackup(name);
}

function withoutSessions(file) {
  const db = openDatabase(file);
  try {
    db.exec('PRAGMA secure_delete = ON; DELETE FROM sessions; PRAGMA journal_mode = DELETE');
  } finally { db.close(); }
}

/** The automatic ones past the number to keep, the oldest first. One that somebody asked for stays until deleted. */
function dropOldOnes() {
  const { keep } = backupSettings();
  const list = listBackups();
  for (const [kind, most] of [['auto', keep], ['restore', KEEP_BEFORE_RESTORE]]) {
    for (const b of list.filter((x) => x.kind === kind).slice(most)) fs.rmSync(path.join(BACKUPS_DIR, b.name), { recursive: true, force: true });
  }
}

/* ---------------------------------- reading -------------------------------- */

function readBackup(name) {
  const at = path.join(BACKUPS_DIR, name);
  try {
    const { files, ...rest } = JSON.parse(fs.readFileSync(path.join(at, LIST), 'utf8'));
    return { name, ...rest, bytes: files.reduce((n, f) => n + f.bytes, 0), files };
  } catch {
    return { name, at: fs.statSync(at).mtimeMs, kind: NAME.exec(name)[1], bytes: 0, files: [], broken: true };
  }
}

/** The newest first. */
export function listBackups() {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  return fs.readdirSync(BACKUPS_DIR).filter((n) => NAME.test(n)).map(readBackup).sort((a, b) => b.at - a.at);
}

function find(name) {
  const found = listBackups().find((b) => b.name === name);
  if (!found) throw fail(404, 'That backup is not there');
  return found;
}

export function deleteBackup(name, actor) {
  find(name);
  fs.rmSync(path.join(BACKUPS_DIR, name), { recursive: true, force: true });
  audit('backup.deleted', { actor, target: name });
}

/* --------------------------------- going back ------------------------------- */

/**
 * Ask for a backup to be put back at the next start. What there is now is saved first.
 * @param {string[]|null} ids  the databases to bring back; null for all of them
 */
export async function requestRestore(name, { ids = null, by = 'system' } = {}) {
  if (restoreIsPending()) throw fail(409, 'Another backup is already waiting for the restart');
  const backup = find(name);
  if (backup.broken) throw fail(409, 'This backup is not complete and cannot be used');
  const files = backup.files.filter((f) => !ids || ids.includes(f.id));
  if (!files.length || (ids && files.length < ids.length)) throw fail(400, 'That backup does not hold what you asked for');
  for (const f of files) {
    const at = path.join(BACKUPS_DIR, name, path.basename(f.file));
    if (f.schema > (f.id === 'platform' ? PLATFORM_STEPS : PROJECT_STEPS).length) throw fail(409, 'This backup was made by a newer version of ISL. Update ISL first.');
    const sha256 = fs.existsSync(at) && sha256Of(at);
    if (!sha256 || ![f.sha256, f.before].includes(sha256) || !isSound(at)) throw fail(409, `This backup is damaged: ${f.file}`);
    f.sha256 = sha256;
    await breathe();
  }
  const before = await createBackup({ kind: 'restore', by });
  askRestore({ backup: name, by, files: files.map(({ id, file, sha256 }) => ({ id, file, sha256 })) });
  audit('backup.restore_asked', { actor: by, target: name, detail: { ids: files.map((f) => f.id), before: before.name } });
  return { restoring: files.map((f) => f.id), before: before.name };
}

function isSound(file) {
  try {
    const db = openDatabase(file, { readOnly: true });
    try { return db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok'; } finally { db.close(); }
  } catch { return false; }
}

/** Is it time for the automatic one? */
export function backupIsDue(now = Date.now()) {
  const { everyHours } = backupSettings();
  if (!everyHours) return false;
  const last = listBackups().find((b) => b.kind === 'auto' && !b.broken);
  return !last || now - last.at >= everyHours * 3600_000;
}
