import { DatabaseSync } from 'node:sqlite';

/**
 * How ISL opens a database, everywhere.
 *
 * Two copies of ISL may work on the same data (a second one waits for the first to stop, or runs a command),
 * and SQLite lets one of them write at a time. Without a waiting time the other gets "database is locked" at
 * once, in the middle of whatever it was doing.
 */
const BUSY_MS = 5000;

export function openDatabase(file, { readOnly = false } = {}) {
  const db = readOnly ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`); // first: the next line already needs the database
  if (!readOnly) {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}
