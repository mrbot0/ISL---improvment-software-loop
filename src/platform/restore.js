import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PLATFORM_DB_PATH, projectDbPath } from '../config.js';

/**
 * PUTTING A BACKUP BACK, the part that happens while no database is open.
 *
 * A database in use cannot be replaced. So a restore is asked for and written down here, ISL starts again, and
 * the first thing it does is this. Either every file takes the place of the old one or none does.
 */

export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const MARKER = path.join(DATA_DIR, 'restore-pending.json');
const FAILED = path.join(DATA_DIR, 'restore-failed.json');

/** Where the copy of a database goes back to. The name comes from a file, so it is not trusted to be one. */
export function placeOf(id) {
  if (id === 'platform') return PLATFORM_DB_PATH;
  if (!/^[\w][\w-]*$/.test(String(id))) throw new Error(`"${id}" is not the name of a project`);
  return projectDbPath(id);
}

export function sha256Of(file) {
  const hash = crypto.createHash('sha256');
  const part = Buffer.alloc(1 << 20);
  const fd = fs.openSync(file, 'r');
  try { for (let n; (n = fs.readSync(fd, part)) > 0;) hash.update(part.subarray(0, n)); } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

/** @param {{backup:string, by:string, files:Array<{id:string, file:string, sha256:string}>}} what */
export function askRestore(what) {
  fs.rmSync(FAILED, { force: true });
  fs.writeFileSync(`${MARKER}.part`, JSON.stringify(what), { mode: 0o600 });
  fs.renameSync(`${MARKER}.part`, MARKER);
}
export const restoreIsPending = () => fs.existsSync(MARKER);

const AROUND = ['', '-wal', '-shm'];

/** @returns {null | {ok:boolean, backup:string, by:string, ids:string[], error?:string}} */
export function applyPendingRestore() {
  if (!fs.existsSync(MARKER)) return null;
  let what = {};
  const moved = [];
  try {
    what = JSON.parse(fs.readFileSync(MARKER, 'utf8'));
    const jobs = what.files.map((f) => ({ ...f, from: path.join(BACKUPS_DIR, path.basename(what.backup), path.basename(f.file)), to: placeOf(f.id) }));
    for (const j of jobs) {
      if (sha256Of(j.from) !== j.sha256) throw new Error(`${path.basename(j.file)} is not the file that was saved`);
      fs.mkdirSync(path.dirname(j.to), { recursive: true });
      fs.copyFileSync(j.from, `${j.to}.restoring`);
    }
    for (const { to } of jobs) {
      for (const x of AROUND) if (fs.existsSync(to + x)) { fs.renameSync(to + x, `${to}${x}.old`); moved.push(to + x); }
    }
    for (const { to } of jobs) { fs.renameSync(`${to}.restoring`, to); }
    fs.rmSync(MARKER, { force: true });
    for (const { to } of jobs) for (const x of AROUND) fs.rmSync(`${to}${x}.old`, { force: true });
    return { ok: true, backup: what.backup, by: what.by, ids: jobs.map((j) => j.id) };
  } catch (err) {
    // As it was. The request is kept aside: asking again at every start would never end.
    for (const at of moved) try { fs.renameSync(`${at}.old`, at); } catch { /* the message below says what to look at */ }
    try { fs.renameSync(MARKER, FAILED); } catch { fs.rmSync(MARKER, { force: true }); }
    return { ok: false, backup: what.backup, by: what.by, ids: (what.files || []).map((f) => f.id), error: err.message };
  }
}
