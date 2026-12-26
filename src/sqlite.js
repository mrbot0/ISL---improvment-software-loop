import { DatabaseSync } from 'node:sqlite';

/**
 * How ISL opens a database, everywhere.
 *
 * Two copies of ISL may work on the same data (a second one waits for the first to stop, or runs a command),
 * and SQLite lets one of them write at a time. Without a waiting time the other gets "database is locked" at
 * once, in the middle of whatever it was doing.
 */
const BUSY_MS = 5000;

/**
 * `lasting`: every write is on the disk before the next line runs. Without it the last moments before a power cut can
 * be missing, never a damaged database, and a write costs a hundredth. The record of who did what is worth the wait.
 */
export function openDatabase(file, { readOnly = false, lasting = false } = {}) {
  const db = readOnly ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`); // first: the next line already needs the database
  if (!readOnly) {
    db.exec('PRAGMA journal_mode = WAL');
    if (!lasting) db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}
