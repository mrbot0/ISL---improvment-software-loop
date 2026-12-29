import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { databaseKey, openWithOurKeys } from './closedDatabase.js';

/**
 * How ISL opens a database, everywhere.
 *
 * Two copies of ISL may work on the same data (a second one waits for the first to stop, or runs a command),
 * and SQLite lets one of them write at a time. Without a waiting time the other gets "database is locked" at
 * once, in the middle of whatever it was doing.
 */
const BUSY_MS = 5000;

const CLEAR = Buffer.from('SQLite format 3\0');
/** @param {number} fd @returns {boolean|null} null: there is nothing in it yet */
export function isClosedFile(fd) {
  const head = Buffer.alloc(CLEAR.length);
  return fs.readSync(fd, head, 0, head.length, 0) ? !head.equals(CLEAR) : null;
}
/**
 * Which files are encrypted. Each is looked at once, before it is opened and never while it is: on Linux and on a Mac, who
 * closes a file loses every lock his program has on it, and another program would take the database for free. For the same
 * reason a database is opened by one SQLite only, never by the one of Node and the other together.
 */
const known = new Map();
function isClosed(file) {
  if (file === ':memory:') return false;
  const at = path.resolve(file);
  if (!fs.existsSync(at)) known.set(at, !!databaseKey());
  else if (!known.has(at)) {
    const fd = fs.openSync(at, 'r');
    try { known.set(at, isClosedFile(fd) ?? !!databaseKey()); } finally { fs.closeSync(fd); }
  }
  return known.get(at);
}
/** Somebody put another file in its place, and nobody has it open here. */
export const lookAgain = (file) => known.delete(path.resolve(file));

/**
 * `lasting`: every write is on the disk before the next line runs. Without it the last moments before a power cut can
 * be missing, never a damaged database, and a write costs a hundredth. The record of who did what is worth the wait.
 * @param {boolean} [o.closed]  whether it is encrypted, for who has looked already
 */
export function openDatabase(file, { readOnly = false, lasting = false, closed = isClosed(file) } = {}) {
  const db = closed ? openWithOurKeys(file, { readOnly, waitMs: BUSY_MS }) : readOnly ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(file);
  try {
    db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`); // first: the next line already needs the database
    if (!readOnly) {
      db.exec('PRAGMA journal_mode = WAL');
      db.exec(`PRAGMA synchronous = ${lasting ? 'FULL' : 'NORMAL'}`); // said in both cases: the two SQLite do not start from the same
      db.exec('PRAGMA foreign_keys = ON');
    }
    return db;
  } catch (err) { db.close(); throw err; }
}
