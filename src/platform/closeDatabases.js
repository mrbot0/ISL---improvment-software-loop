import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { canClose, databaseKey, databaseKeyBefore, openClosed, opensWith } from '../closedDatabase.js';
import { DATA_DIR } from '../config.js';
import { environmentInVault } from '../core/vault.js';
import { isClosedFile, lookAgain } from '../sqlite.js';
import { sha256Of } from './restore.js';

/**
 * WHEN THE KEY OF THE DATABASES ARRIVES, CHANGES OR GOES AWAY.
 *
 * At the start, before anything opens them: what is in clear text is closed with ISL_DATABASE_KEY, what is closed with
 * ISL_DATABASE_KEY_BEFORE is closed again with the key of now, or opened for good when there is none. The backups too, and
 * what was put to one side: one copy left in clear text would be enough for whoever takes the disk.
 *
 * Each file is written again next to the old one, tried, and only then takes its place. One that another program has open is
 * left as it is until the next start: it would go on writing in a file that is not there any more.
 */
const OURS = /^(?:(?:aside\/[^/]+\/)?(?:platform\.db|projects\/[^/]+\/agents\.db|archive\/[^/]+\.db)|backups\/[^/]+\/[^/]+\.db)$/;
const LINES = /^(?:aside\/[^/]+\/)?archive\/[^/]+\.jsonl(?:\.gz)?$/;

function filesIn(dir, at = '', deep = 0) {
  if (deep > 4 || !fs.existsSync(path.join(dir, at))) return [];
  return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => {
    const name = at ? `${at}/${e.name}` : e.name;
    if (e.isFile()) return OURS.test(name) || LINES.test(name) ? [name] : [];
    // Only where ISL keeps databases: the folder of a project can hold those of its own program.
    return e.isDirectory() && /^(?:aside|backups|archive|projects)(?:\/|$)/.test(name) && (!name.startsWith('projects/') || deep === 1) ? filesIn(dir, name, deep + 1) : [];
  });
}

/** What was in it is written over: a file that is only taken away can still be found on the disk. */
function wipe(file) {
  const fd = fs.openSync(file, 'r+');
  try {
    const nothing = Buffer.alloc(1 << 20);
    for (let at = 0, { size } = fs.fstatSync(fd); at < size; at += nothing.length) fs.writeSync(fd, nothing, 0, Math.min(nothing.length, size - at), at);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.rmSync(file, { force: true });
}

const isSame = (a, b) => { const [x, y] = [a, b].map((f) => fs.statSync(f, { bigint: true, throwIfNoEntry: false })); return !!x && !!y && x.ino === y.ino && x.dev === y.dev; };
/** What a start that was cut short left next to a file: it can be in clear text. The second name of a file that is still in its place is only a name. */
function cleanAround(file) {
  for (const x of ['.wipe', '.part-journal', '.part-wal', '.part-shm', '.part']) {
    const left = file + x;
    if (!fs.existsSync(left)) continue;
    if (isSame(left, file)) fs.rmSync(left); else wipe(left);
  }
}

/** @param {(part: string) => void} ready  the new file is there, and in a moment takes the place of the old one */
function closeAgain(file, from, to, ready) {
  const part = `${file}.part`; const old = `${file}.wipe`;
  const windows = process.platform === 'win32';
  const now = from ? openClosed(file, from, { waitMs: 1000 }) : new DatabaseSync(file);
  let open = true;
  try {
    now.exec('PRAGMA busy_timeout = 1000');
    // SQLite allows this only to who has the database for himself, and from the next line on nobody else gets in.
    if (now.prepare('PRAGMA journal_mode = DELETE').get().journal_mode !== 'delete') throw Object.assign(new Error('it is in use'), { errcode: 5 });
    now.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT');
    now.prepare('VACUUM INTO ?').run(part);
    const next = openClosed(part, from);
    try {
      next.exec('PRAGMA journal_mode = MEMORY'); // the pages of before would go through the disk once more
      next.closeWith(to);
      if (next.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') throw new Error('it was not written well');
    } finally { next.close(); }
    const fd = fs.openSync(part, 'r+');
    try { if (isClosedFile(fd) !== !!to) throw new Error('it was not written well'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    ready(part);
    // A second name for the old file, to find it when the new one has taken its place. Some disks do not have second names.
    try { fs.linkSync(file, old); } catch { /* it is taken away without being written over */ }
    // Windows does not replace a file that is open; and one that somebody opened in this moment is not replaced either.
    if (windows) { now.close(); open = false; }
    try { fs.renameSync(part, file); } catch (err) { fs.rmSync(old, { force: true }); throw err; }
    lookAgain(file);
    // Whoever was waiting to get in finds nothing in the old one, and says so, instead of writing where nobody looks any more.
    if (fs.existsSync(old)) wipe(old);
  } finally {
    if (open) now.close();
    cleanAround(file);
  }
}

/** @param {Iterable<string>} lines  records taken out of a database: they go in one of their own, that can be closed */
export function writeRecords(file, lines) {
  const part = `${file}.part`;
  try {
    const db = openClosed(part, databaseKey());
    try {
      db.exec('BEGIN; CREATE TABLE records (n INTEGER PRIMARY KEY, record TEXT NOT NULL)');
      const add = db.prepare('INSERT INTO records (record) VALUES (?)');
      for (const line of lines) add.run(line);
      db.exec('COMMIT');
    } finally { db.close(); }
    fs.renameSync(part, file);
  } catch (err) { fs.rmSync(part, { force: true }); throw err; }
}
function* linesOf(file) {
  const all = file.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(file)) : fs.readFileSync(file);
  for (let at = 0, end; at < all.length; at = end + 1) {
    end = all.indexOf(10, at);
    if (end < 0) end = all.length;
    if (end > at) yield all.toString('utf8', at, end);
  }
}

/** The list of a backup says what its files look like. It says it of the new one before that takes its place, and of the old one still: ISL can stop in between. */
function tellTheBackup(file, part) {
  const list = path.join(path.dirname(file), 'backup.json');
  if (!fs.existsSync(list)) return;
  const all = JSON.parse(fs.readFileSync(list, 'utf8'));
  const one = all.files?.find((f) => f.file === path.basename(file));
  if (!one) return;
  Object.assign(one, { before: sha256Of(file), sha256: sha256Of(part), bytes: fs.statSync(part).size });
  fs.writeFileSync(`${list}.part`, JSON.stringify(all, null, 1), { mode: 0o600, flush: true });
  fs.renameSync(`${list}.part`, list);
}

/** What opens it now, when it has to be written again: null for clear text. Undefined: it is as it has to be, or closed with a key nobody wrote, and who opens it says so. */
function wrongKeyOf(file, key, before) {
  const fd = fs.openSync(file, 'r');
  let closed;
  try { closed = isClosedFile(fd); } finally { fs.closeSync(fd); }
  if (closed === false) return key ? null : undefined;
  return closed && before && !(key && opensWith(file, key)) && opensWith(file, before) ? before : undefined;
}

let last = { key: null, before: false, changed: 0, missed: [] };

/** @returns {{key: 'vault'|'environment'|null, before: boolean, changed: number, missed: Array<{file: string, error: string}>}} */
export function closeDatabases({ dir = DATA_DIR, say = (text) => console.log(`[databases] ${text}`) } = {}) {
  const key = databaseKey(); const before = databaseKeyBefore();
  last = { key: !key ? null : environmentInVault().some((x) => x.name === 'ISL_DATABASE_KEY') ? 'vault' : 'environment', before: !!before, changed: 0, missed: [] };
  if (!key && !before) return last;
  canClose(); // the company asked for it: ISL does not start as if it had been done
  let told = false;
  const tell = () => { if (!told) say(key ? 'the databases are being encrypted with ISL_DATABASE_KEY. It happens once, and takes a few seconds for each hundred megabytes' : 'the databases are being written in clear text again'); told = true; };
  for (const name of filesIn(dir)) {
    const file = path.join(dir, name);
    try {
      cleanAround(LINES.test(name) ? `${file}.db` : file);
      if (LINES.test(name)) {
        if (!key) continue;
        tell();
        if (!fs.existsSync(`${file}.db`)) writeRecords(`${file}.db`, linesOf(file));
        wipe(file);
      } else {
        const from = wrongKeyOf(file, key, before);
        if (from === undefined) continue;
        tell();
        closeAgain(file, from, key, (part) => { if (name.startsWith('backups/')) tellTheBackup(file, part); });
      }
      last.changed++;
    } catch (err) {
      last.missed.push({ file: name, error: err.errcode === 5 ? 'another program has it open' : err.message });
      say(`${name} stays as it is until the next start: ${last.missed.at(-1).error}`);
    }
  }
  if (last.changed) say(`${last.changed} files ${key ? 'are encrypted now' : 'are in clear text now'}`);
  return last;
}
/** For the page, and for the report to who checks. What ISL makes after the start is closed as well, when there is a key. */
export const databasesNow = () => ({ key: last.key, before: last.before, missed: last.missed.map((m) => m.file) });
