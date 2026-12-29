---
title: MySQL and MariaDB
about: InnoDB keys and locks, text and collations, changes to large tables, plans, and where MySQL and MariaDB differ.
uses: mysql, mysql2, mariadb, mysqlclient, MySQLdb, pymysql, PyMySQL, aiomysql, mysql-connector-python, mysql.connector, github.com/go-sql-driver/mysql, mysql-connector-j, com.mysql, org.mariadb.jdbc, MySqlConnector, MySql.Data, Pomelo.EntityFrameworkCore.MySql, pdo_mysql, mysqli, sqlx-mysql, percona, planetscale, @planetscale/database, vitess
checked: 2026-12
versions: MySQL 9.7 is the new LTS (April 2026), 8.4 the LTS before it, 8.0 is out of support since April 2026. MariaDB 12.3 and 11.8 are LTS. SELECT VERSION() says which of the two it is, and MariaDB is not a copy of MySQL any more.
---
InnoDB keeps the table inside its primary key and locks ranges of indexes, not only rows. Text is compared by rules of the
collation, and a change of schema closes the transaction by itself. These three things explain most surprises.

## Keys and indexes
kind: performance
when: CREATE INDEX, KEY, INDEX, PRIMARY KEY, uuid, AUTO_INCREMENT, ORDER BY, FULLTEXT, INVISIBLE, FOREIGN KEY, UUID_TO_BIN
- The table is ordered by its primary key, and each other index contains a copy of it. A short key that grows, `BIGINT UNSIGNED AUTO_INCREMENT`, or an ordered UUID (version 7) in `BINARY(16)`. A random UUID in `CHAR(36)` makes the table larger and the writes slow.
- Several columns: those compared with `=` first, then the range or the order. `(a, b)` also serves `a`, not `b`.
- A number compared with a text column (`WHERE code = 123`) uses no index and also matches `'123abc'`. Send a string.
- A function on the column switches off its index: `WHERE created_at >= ? AND created_at < ?`, not `DATE(created_at) = ?`. MySQL 8.0.13+ accepts an index on an expression, `((LOWER(email)))`; in MariaDB a generated column with an index.
- `LIKE '%x%'` reads everything: `FULLTEXT` with `MATCH ... AGAINST`.
- InnoDB makes an index on a foreign key by itself. From 8.4 the column referred to must have a unique key of its own.
- Before removing an index make it `INVISIBLE` (MariaDB: `IGNORED`) for some days.

## Reading a plan
kind: performance
when: EXPLAIN, ANALYZE, filesort, slow query, type: ALL, OFFSET, LIMIT, COUNT(, GROUP BY, slow_query_log, buffer_pool, LIMIT ?
- `EXPLAIN ANALYZE` (MySQL 8.0.18+) or `ANALYZE SELECT` (MariaDB) execute the query and show real rows and times. In MySQL 9.7 `EXPLAIN` answers as a tree: `EXPLAIN FORMAT=TRADITIONAL` for the table.
- `type: ALL` is the whole table, `index` the whole index, `range`, `ref`, `eq_ref` are good. “Using filesort” and “Using temporary” on many rows ask for an index in the right order. “Using index”: the table is not touched.
- `LIMIT 20 OFFSET 100000` reads 100 020 rows: page by key, `WHERE id < ? ORDER BY id DESC LIMIT 20`.
- Statistics out of date after a large load: `ANALYZE TABLE t`.
- `ORDER BY` without a unique column at the end gives pages with repeated or missing rows.
- `innodb_buffer_pool_size` is 128 MB by default: on a server of its own, more than half of the memory.
- `GROUP_CONCAT` cuts at 1024 bytes in MySQL with only a warning: `group_concat_max_len`.

## Transactions and locks
kind: concurrency
when: START TRANSACTION, BEGIN, COMMIT, FOR UPDATE, deadlock, 1213, 1205, 40001, SKIP LOCKED, REPEATABLE READ, ON DUPLICATE KEY, INSERT IGNORE, REPLACE INTO, GET_LOCK, affectedRows
- The default is REPEATABLE READ: `SELECT` sees the data as at the first read, but `UPDATE` and `SELECT ... FOR UPDATE` work on the newest. “Read, compute, write” without `FOR UPDATE` loses changes. Better in one statement: `UPDATE t SET n = n - 1 WHERE id = ? AND n > 0`, then look at the number of rows.
- MariaDB from 11.6 raises error 1020 when a transaction changes a row that others changed after its first read: repeat the transaction, as for a deadlock.
- Locks are taken on every row and gap that was read, not only on those that were found. An `UPDATE` without an index locks the whole table; `FOR UPDATE` on a missing row locks the gap, and two that then insert there stop each other.
- Deadlocks (1213) are normal: the whole transaction is undone, repeat it. A lock wait that runs out (1205, after 50 seconds) undoes only the statement: do ROLLBACK yourself.
- READ COMMITTED locks less and is a good choice for programs with many writes.
- `CREATE`, `ALTER`, `DROP`, `TRUNCATE` commit what is open: a migration does not go back.
- `INSERT ... ON DUPLICATE KEY UPDATE` acts on whichever unique key is hit. MySQL: `VALUES (...) AS new ON DUPLICATE KEY UPDATE n = new.n`; MariaDB: `n = VALUES(n)`.
- `REPLACE INTO` deletes and inserts again: columns not mentioned go back to the default, children go with `CASCADE`. `INSERT IGNORE` hides also wrong values and missing foreign keys.
- `affectedRows` may count the rows found or only those changed: it depends on the driver (PDO counts those changed). Do not conclude “not found” from 0.

## Text, dates, numbers
kind: types
when: VARCHAR, utf8, utf8mb4, COLLATE, collation, CHARSET, TIMESTAMP, DATETIME, DECIMAL, TINYINT, ENUM, JSON, sql_mode, ONLY_FULL_GROUP_BY, UNSIGNED, time_zone
- `utf8` is the old one with three bytes, and refuses emoji: `utf8mb4` for tables and for the connection.
- The usual collations ignore capitals and, with `_ai_` or `_general_ci`, accents too: `'resume' = 'résumé'`, also for a `UNIQUE`. For tokens, codes and keys `utf8mb4_bin` or `VARBINARY`.
- Joining columns of different collations does not use the index, or gives the error “Illegal mix of collations”.
- `DATETIME` has no zone, `TIMESTAMP` converts by the zone of the session and in MySQL ends in January 2038. Choose `DATETIME(6)` in UTC with the session at `+00:00`. Without `(6)` the fractions are rounded, even to the next second.
- Money in `DECIMAL(12,2)`. In `INT(11)` the 11 limits nothing. Subtracting `UNSIGNED` numbers below zero is an error.
- Without strict mode long texts are cut and wrong dates become `0000-00-00`. Keep `STRICT_TRANS_TABLES` and `ONLY_FULL_GROUP_BY`; a program that empties `sql_mode` is a finding.
- JSON: in MySQL a type of its own; in MariaDB a text with a check. `JSON_VALUE` and `JSON_EXTRACT` work in both. To search, a generated column with an index.

## Changing large tables
kind: data
when: ALTER TABLE, ADD COLUMN, ALGORITHM, INSTANT, INPLACE, LOCK=NONE, gh-ost, pt-online-schema-change, MODIFY, CHANGE COLUMN, migration, metadata lock, lock_wait_timeout, OPTIMIZE TABLE
- Write what you expect: `ALTER TABLE t ADD COLUMN x INT, ALGORITHM=INSTANT` fails if it cannot, instead of copying the table without saying so. For indexes `ALGORITHM=INPLACE, LOCK=NONE`.
- INSTANT: adding and dropping columns, renaming, new values at the end of an `ENUM`. Changing the type or the character set copies the table and stops writes: `gh-ost` or `pt-online-schema-change`.
- Every `ALTER` waits for the open transactions that touched the table, and all the queries that follow wait for it. `SET lock_wait_timeout = 5` before (the default is a year in MySQL), and try again.
- `MODIFY` and `CHANGE` repeat the whole definition: what is not written (`NOT NULL`, `DEFAULT`, `COMMENT`) is lost.
- An `ALTER` that runs for an hour delays the replicas by an hour.
- One change for each migration: if the second fails, the first remains.
- Deleting many rows: `DELETE ... WHERE ... LIMIT 1000` repeated, or partitions to be dropped.

## Connections, replicas, security
kind: resources
when: createPool, createConnection, pool, wait_timeout, max_connections, gone away, multipleStatements, query(, execute(, LOAD DATA, caching_sha2_password, allowPublicKeyRetrieval, replica, max_allowed_packet, sslmode
- A connection left idle is closed after 8 hours (`wait_timeout`), less behind a proxy: the pool must renew them before that. “MySQL server has gone away” is this, or a packet above `max_allowed_packet`.
- A replica is behind: what must be read just after writing is read from the primary.
- `caching_sha2_password` is the way to sign in; `mysql_native_password` is off in 8.4 and gone from 9.0. Use TLS that checks the certificate; `allowPublicKeyRetrieval=true` without TLS gives the password to whoever stands in the middle.
- `multipleStatements` off, `local_infile` off, and a user for the program without `FILE`, `SUPER`, `ALTER` and `DROP`.
### for: javascript, typescript
- In mysql2 `execute()` sends the values apart from the text; `query()` joins them on the client. In mysql2 before 3.17 and in the old `mysql` package an object given as a value, such as `{ password: 1 }`, changes the condition: check that values from JSON are strings or numbers.
- `BIGINT` beyond 2^53 loses digits: `supportBigNumbers: true, bigNumberStrings: true`. `DECIMAL` arrives as a string: leave it so.
- A transaction on `pool.query` is spread over several connections: take one with `getConnection()` and `release()` it in a `finally`.
### for: php
- `PDO::ATTR_EMULATE_PREPARES => false`, `charset=utf8mb4` in the DSN and errors as exceptions.

## Upgrades, and the two families
kind: versions
when: mysql:, mariadb:, RETURNING, SEQUENCE, SHOW MASTER STATUS, CHANGE MASTER, mysql_upgrade, foreign_key_checks, CHECK (
- MySQL: go from one LTS to the next without jumping (8.0, 8.4, 9.7). 8.4 removed `SHOW MASTER STATUS` and `CHANGE MASTER TO`: now `SHOW BINARY LOG STATUS` and `CHANGE REPLICATION SOURCE TO`.
- 9.6 and later: cascades of foreign keys are written in the binary log, so readers of the log (CDC) see changes that they did not see before.
- `CHECK` is applied only from MySQL 8.0.16: rows written before may break it.
- Only in MariaDB: `INSERT ... RETURNING`, sequences, the `UUID` type, system-versioned tables. Only in MySQL: indexes on expressions and the alias `AS new`.
- One cannot pass from MySQL 8 to MariaDB, or back, by changing the program on the same files: export and import. Test on the family of production.
