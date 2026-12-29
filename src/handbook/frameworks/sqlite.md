---
title: SQLite
about: One writer at a time, settings that belong to the connection, loose types, changes to tables, copies, tests.
uses: sqlite, sqlite3, better-sqlite3, node:sqlite, bun:sqlite, sql.js, libsql, @libsql/client, aiosqlite, rusqlite, modernc.org/sqlite, github.com/mattn/go-sqlite3, Microsoft.Data.Sqlite, System.Data.SQLite, Microsoft.EntityFrameworkCore.Sqlite, org.xerial, sqflite, expo-sqlite, pdo_sqlite, GRDB, exqlite, cloudflare:d1, .sqlite, .db
checked: 2026-12
versions: 3.55 is the newest (December 2026). The version that counts is the one built into the driver or the system: SELECT sqlite_version(). Use 3.51.3 or newer with WAL, for a rare damage to the file that was corrected there.
---
SQLite is a library that writes a file, not a server: no users, no network, one writer at a time for the whole database.
Nearly every fault comes from settings that must be given again at each connection, and from types that are not enforced.

## Settings of each connection
kind: idiom
when: PRAGMA, journal_mode, WAL, foreign_keys, busy_timeout, synchronous, connect(, new Database, DatabaseSync, sqlite3.connect, optimize
- `PRAGMA foreign_keys = ON` is off by default and is valid only for this connection: without it `REFERENCES` checks nothing. It has no effect inside a transaction. Some drivers switch it on (better-sqlite3, node:sqlite); Python and most others do not. Ask with `PRAGMA foreign_keys`.
- `PRAGMA busy_timeout = 5000`: the default of the library is 0, and a second writer gets “database is locked” at once. Python and better-sqlite3 wait 5 seconds, node:sqlite 0.
- `PRAGMA journal_mode = WAL` stays in the file: readers do not stop the writer, nor the writer the readers. It makes `-wal` and `-shm` files that belong to the database.
- With WAL, `PRAGMA synchronous = NORMAL`: a power cut may lose the last transactions but does not damage the file. `FULL` where nothing may be lost.
- `PRAGMA optimize` before closing, or every few hours in a long process: it renews the statistics.
- Put them in one function that opens the connection, also for scripts and tests, not in each place that connects.
- No WAL and no shared database on a network disk (NFS, SMB, shared volumes of containers): locks do not work there and the file gets damaged.

## One writer: transactions and locks
kind: concurrency
when: BEGIN IMMEDIATE, SQLITE_BUSY, database is locked, transaction(, commit, isolation_level, autocommit, SQLITE_LOCKED, executemany, threading, check_same_thread
- `BEGIN` alone takes no lock: a transaction that reads and then writes can fail with `SQLITE_BUSY` at the first write, at once and whatever the timeout, if another wrote meanwhile. Whoever will write opens with `BEGIN IMMEDIATE`.
- On `SQLITE_BUSY` repeat the whole transaction, not the single statement.
- Many inserts outside a transaction are one write to disk each: a few hundred per second. In a single transaction, hundreds of thousands.
- Transactions that write must be short: no network calls and no waiting for a person inside.
- In WAL a reader that stays open for hours stops the `-wal` file from being emptied, and it grows. Close cursors and iterators that were not read to the end.
- A connection must not be used by several threads together, nor pass through `fork`. One for each thread, or one that writes and a pool that only reads.
- Several processes on one machine: fine. Several machines: a server such as PostgreSQL.
### for: javascript, typescript
- better-sqlite3 and node:sqlite are synchronous: a slow query stops the whole server. Keep queries on indexes, or move the heavy ones to a worker.
- `db.transaction(fn)` of better-sqlite3 does not accept an `async` function: it would commit at the first `await`. For writing use `db.transaction(fn).immediate()`.
### for: python
- `with conn:` commits or rolls back, it does not close. Close with `contextlib.closing`.
- By default `sqlite3` opens the transaction only before INSERT, UPDATE and DELETE, so the reads that come before are outside of it. With `autocommit=True` (3.12+) write `BEGIN IMMEDIATE` and `COMMIT` yourself.

## Types and comparisons
kind: types
when: STRICT, INTEGER, TEXT, REAL, BLOB, NUMERIC, DATETIME, BOOLEAN, AUTOINCREMENT, PRIMARY KEY, WITHOUT ROWID, strftime, datetime(, COLLATE NOCASE
- A column of type INTEGER accepts `'abc'`. `CREATE TABLE t (...) STRICT` (3.37+) refuses it. For new tables, always.
- There are no dates and no booleans: `DATETIME` is only a name. Choose one form: text in UTC `2026-12-29T10:00:00Z`, or whole seconds. Texts of different forms (`T` or space, with or without `Z`) are compared as texts, and the order is wrong.
- `datetime('now')` is in UTC and without a zone: a program that reads it as local time is wrong by hours.
- `INTEGER PRIMARY KEY` is the row number itself and needs no `AUTOINCREMENT`, which serves only never to use a number again and costs a write.
- A `PRIMARY KEY` that is not INTEGER accepts NULL, more than once, unless `STRICT` or `WITHOUT ROWID`: write `NOT NULL`.
- Money in whole cents: there is no exact decimal, `NUMERIC` ends up as REAL.
- `=` distinguishes capitals, `LIKE` does not, but only for the letters of ASCII: `É` and `é` differ. `COLLATE NOCASE` has the same limit.
- `5/2` is 2. Integers beyond 2^53 lose digits in JavaScript: `safeIntegers()` or `setReadBigInts(true)`.
- Text in single quotes. In double quotes it is the name of a column, and where that does not exist many builds take it as text and hide the mistake.

## Changing tables
kind: data
when: ALTER TABLE, DROP COLUMN, ADD COLUMN, RENAME, migration, user_version, foreign_key_check, CREATE TABLE new
- `ALTER TABLE` can rename, add a column, drop one (3.35+) and, from 3.53, add or remove `NOT NULL` and `CHECK`. The rest needs a new table.
- The order that is safe: `PRAGMA foreign_keys = OFF` (before the transaction), `BEGIN`, create `t_new`, copy, drop `t`, rename `t_new` to `t`, create indexes and triggers again, `PRAGMA foreign_key_check`, `COMMIT`, `ON`. Renaming the old table first makes the references of the others point to it.
- With foreign keys on, dropping the old table deletes the children that have `ON DELETE CASCADE`.
- `ADD COLUMN` with `NOT NULL` needs a constant default, and `CURRENT_TIMESTAMP` is not accepted.
- DDL is inside transactions: a migration that fails goes back whole, if one opened a transaction.
- `PRAGMA user_version` holds the number of the schema when there is no migration tool.

## Queries
kind: performance
when: CREATE INDEX, EXPLAIN QUERY PLAN, ON CONFLICT, INSERT OR REPLACE, RETURNING, json_extract, fts5, VACUUM, prepare(
- `EXPLAIN QUERY PLAN`: `SCAN t` reads everything, `SEARCH t USING INDEX` does not. `USE TEMP B-TREE FOR ORDER BY`: the index does not give the order.
- One index for each table in a query, mostly: a single index on `(user_id, created_at)` is worth more than two.
- Foreign keys do not make an index on the column that refers.
- `INSERT OR REPLACE` deletes the old row and writes a new one: the columns not mentioned are lost, the children go with `CASCADE`. Use `INSERT ... ON CONFLICT(id) DO UPDATE SET x = excluded.x`.
- `RETURNING` (3.35+) instead of a second query for the id.
- Free text: `fts5`, not `LIKE '%word%'`. Put the text of users in double quotes, with the quotes in it doubled, because it has a syntax of its own.
- An expression on JSON that is filtered often: an index on `json_extract(data, '$.state')`, written the same way in the query.
- `VACUUM` gives space back and needs twice the space on the disk; it stops writers.

## Copies, files, tests
kind: resources
when: backup, VACUUM INTO, copyFile, -wal, -shm, :memory:, docker, litestream, encryption, permissions, load_extension
- Copying the file while someone writes gives a damaged copy, or one without what is still in `-wal`. Use `VACUUM INTO 'copy.db'`, `.backup`, or the backup function of the driver. Then try to open it: `PRAGMA integrity_check`.
- Never delete `-wal` or `-shm` by hand: recent data are in there.
- In a container the file goes on a volume, the whole folder and not the single file. With two replicas each has its own data.
- Who reads the file reads everything: rights of the folder, never under the public root of the site, in `.gitignore`. Encryption needs SQLCipher or a similar build.
- `:memory:` is a new database for each connection: with a pool the tables “disappear”. In tests use one connection, or a temporary file.
- SQLite in the tests and PostgreSQL or MySQL in production hides differences of types, locks and SQL: test on the same engine.
- Values always as parameters (`?`, `:name`); names of tables and columns from a fixed list. `ATTACH` and `load_extension` never with text from outside.
