import crypto from 'node:crypto';
import { createRequire } from 'node:module';

/**
 * A DATABASE CLOSED WITH THE KEY OF THE COMPANY.
 *
 * With ISL_DATABASE_KEY every page of every database is encrypted before it reaches the disk (AES-256, each page signed: the
 * format of SQLCipher 4), and so is what is still on its way there. The SQLite inside Node cannot do it: a package does, the
 * same SQLite with the encryption added, that is loaded only when there is something closed. Here it answers like the one of
 * Node, so that nobody else in ISL has to know which of the two is at work.
 */

const made = new Map();
/** Slow on purpose, and once for each start: whoever takes away a copy of the databases can try one key after the other. */
function keyFrom(name) {
  const given = (process.env[name] || '').trim();
  if (!given) return null;
  if (given.length < 16) throw new Error(`${name} is too short: use at least 16 characters`);
  if (!made.has(given)) made.set(given, crypto.scryptSync(given, 'the databases of ISL', 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 }));
  return made.get(given);
}
export const databaseKey = () => keyFrom('ISL_DATABASE_KEY');
/** The one of before opens what is still closed with it. What is written is closed with the one of now. */
export const databaseKeyBefore = () => keyFrom('ISL_DATABASE_KEY_BEFORE');
/** To tell one key from another without saying which it is. */
export const markOf = (key) => key && crypto.createHmac('sha256', key).update('the name of this key').digest('hex').slice(0, 32);

let Driver = null;
function driver() {
  try { return (Driver ??= createRequire(import.meta.url)('better-sqlite3-multiple-ciphers')); } catch (err) {
    throw new Error(`An encrypted database needs the package better-sqlite3-multiple-ciphers, and it does not start (${err.code ?? err.message}): run "npm install" in the folder of ISL`);
  }
}

/** @throws when the package is not there, or not for this machine */
export const canClose = () => { driver(); };

/** The numbers SQLite gives to what goes wrong: Node says the number, the package the name. */
const NUMBERS = { ERROR: 1, PERM: 3, ABORT: 4, BUSY: 5, LOCKED: 6, NOMEM: 7, READONLY: 8, INTERRUPT: 9, IOERR: 10, CORRUPT: 11, FULL: 13, CANTOPEN: 14, SCHEMA: 17, TOOBIG: 18, CONSTRAINT: 19, MISMATCH: 20, MISUSE: 21, AUTH: 23, RANGE: 25, NOTADB: 26 };
const NOT_A_DATABASE = NUMBERS.NOTADB;
function asNode(work) {
  try { return work(); } catch (err) {
    if (String(err.code).startsWith('SQLITE_')) err.errcode = NUMBERS[err.code.split('_')[1]] ?? 1;
    throw err;
  }
}

class Statement {
  #db; #s; #numbered;
  constructor(db, s, numbered) { this.#db = db; this.#s = s; this.#numbered = numbered; }
  /** `?1`, that can be there twice, is a place for Node and a name for the package. */
  #given(values) { return this.#numbered && values.length ? [Object.fromEntries(values.map((v, i) => [i + 1, v]))] : values; }
  get(...given) { const values = this.#given(given); return asNode(() => (this.#s.reader ? this.#s.get(...values) : void this.#s.run(...values))); }
  all(...given) { const values = this.#given(given); return asNode(() => (this.#s.reader ? this.#s.all(...values) : (this.#s.run(...values), []))); }
  run(...given) {
    const values = this.#given(given);
    return asNode(() => {
      if (!this.#s.reader) return this.#s.run(...values);
      this.#s.all(...values); // a write that gives something back
      return this.#db.prepare('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid').get();
    });
  }
  * iterate(...given) {
    const rows = asNode(() => this.#s.iterate(...this.#given(given)));
    try { for (;;) { const next = asNode(() => rows.next()); if (next.done) return; yield next.value; } } finally { rows.return(); }
  }
  columns() { return this.#s.reader ? this.#s.columns() : []; }
}

class ClosedDatabase {
  #db;
  constructor(db) { this.#db = db; }
  prepare(sql) { return new Statement(this.#db, asNode(() => this.#db.prepare(sql)), /\?\d/.test(sql)); }
  exec(sql) { asNode(() => { this.#db.exec(sql); }); }
  /** @param {Buffer|null} key  what it is closed with from now on; null: with nothing. Only for who has the file for himself */
  closeWith(key) { asNode(() => this.#db.pragma(key ? `rekey = "x'${key.toString('hex')}'"` : "rekey = ''")); }
  get isTransaction() { return this.#db.inTransaction; }
  close() { this.#db.close(); }
}

/** @param {Buffer|null} key  null: a database in clear text, that is about to be closed */
export function openClosed(file, key, { readOnly = false, waitMs = 0 } = {}) {
  const db = asNode(() => new (driver())(file, { readonly: readOnly, timeout: waitMs }));
  try {
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    if (key) db.pragma(`key = "x'${key.toString('hex')}'"`);
    db.pragma('temp_store = MEMORY'); // what SQLite puts aside while it works would reach the disk in clear text
    asNode(() => db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()); // a key is only tried when something is read
    return new ClosedDatabase(db);
  } catch (err) { db.close(); throw err; }
}

/** With the key of now, or with the one of before for a database that could not be closed again yet. */
export function openWithOurKeys(file, options) {
  const keys = [databaseKey(), databaseKeyBefore()].filter(Boolean);
  if (!keys.length) throw new Error(`${file} is encrypted, and ISL_DATABASE_KEY is not written`);
  for (const key of keys) try { return openClosed(file, key, options); } catch (err) { if (err.errcode !== NOT_A_DATABASE) throw err; }
  throw new Error(`${file} is encrypted with another key: ISL_DATABASE_KEY is not the one it was closed with`);
}
export function opensWith(file, key) {
  try { openClosed(file, key, { readOnly: true, waitMs: 1000 }).close(); return true; } catch (err) { if (err.errcode === NOT_A_DATABASE) return false; throw err; }
}
