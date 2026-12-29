---
title: SQL
about: Queries and tables that give the right rows, keep them right when many write at once, and can be changed while the service runs.
language: sql
checked: 2026-12
versions: PostgreSQL 19 (14 has left support); MySQL 9.7 and 8.4 LTS (8.0 has left support); SQL Server 2025; Oracle 26ai and 19c. SQLite comes with the driver: ask sqlite_version().
---
A wrong query rarely fails: it answers with too many rows, or too few. The faults come from NULL, from joins that repeat rows, from two
sessions that write together, and from habits of one engine carried to another. Find out the engine and its version first.

## How a query is written today
kind: idiom
when: SELECT, WITH, FROM, JOIN, GROUP BY, ORDER BY, SELECT *, DISTINCT, HAVING, EXISTS
- Name the columns: `SELECT *` in a view or an `INSERT … SELECT` shifts values when a column is added. `INSERT INTO t (a, b)`, always with the list.
- `EXISTS (SELECT 1 …)` to ask whether there is one: it stops at the first row, `COUNT(*) > 0` counts them all.
- `DISTINCT` added to remove repeated rows usually hides a wrong join. Find out where they come from.
- Without `ORDER BY` there is no order, not even the one of the key. Add a unique column at the end, so that ties do not move.
- Prefix every column with the alias of its table: `WHERE id IN (SELECT id FROM t)` is valid also when `t` has no `id`: it takes the outer one, and is always true.
- Work on sets: one `UPDATE … FROM` or `INSERT … SELECT`, not a loop with a query for each row.

## NULL and the third answer
kind: types
when: IS NULL, IS NOT NULL, NOT IN, COALESCE, NULLIF, <>, IS DISTINCT FROM, UNIQUE, CHECK, NVL, IFNULL, ISNULL
- A comparison with NULL is neither true nor false, and `WHERE` keeps only what is true: `state <> 'closed'` loses the rows without a state. `state IS DISTINCT FROM 'closed'` (PostgreSQL, SQLite 3.39+, SQL Server 2022+), `NOT (state <=> 'closed')` in MySQL, or `OR state IS NULL`.
- `x NOT IN (SELECT y …)` gives no row at all if one `y` is NULL. Write `NOT EXISTS (SELECT 1 … WHERE y = x)`.
- `CHECK (price > 0)` accepts NULL: add `NOT NULL`.
- `COUNT(col)` skips NULL, `COUNT(*)` does not. `SUM` over no rows gives NULL, not 0: `COALESCE(SUM(x), 0)`.
- `a || NULL` is NULL, except in Oracle, which holds `''` to be NULL: there `name = ''` finds nothing.
- `UNIQUE` lets many NULL in; SQL Server only one (use a filtered index). PostgreSQL 15+: `UNIQUE NULLS NOT DISTINCT`.
- Sorted ascending, NULL comes last in PostgreSQL and Oracle, first in MySQL, SQL Server and SQLite.

## Joins that multiply rows
kind: data
when: JOIN, LEFT JOIN, OUTER JOIN, SUM(, COUNT(, GROUP BY, LATERAL, CROSS APPLY
- An order joined to its lines and also to its payments gives lines × payments: every `SUM` is too big. Add up each side by itself, then join on the key:
```sql
SELECT o.id, COALESCE(l.total, 0) AS lines, COALESCE(p.paid, 0) AS paid
FROM orders o
LEFT JOIN (SELECT order_id, SUM(qty * price) AS total FROM lines GROUP BY order_id) l ON l.order_id = o.id
LEFT JOIN (SELECT order_id, SUM(amount) AS paid FROM payments GROUP BY order_id) p ON p.order_id = o.id;
```
- `SUM(DISTINCT …)` does not repair it: two equal amounts become one.
- A condition on the right table of a `LEFT JOIN` goes in `ON`. In `WHERE` it throws away the rows without a partner. Only `WHERE r.id IS NULL` (those without) belongs there.
- For each join ask: is the other side unique on these columns, by a constraint? Check with numbers: the rows before and after it.
- The last row of each group: `ROW_NUMBER()` and keep 1; `DISTINCT ON (customer_id) … ORDER BY customer_id, created_at DESC` in PostgreSQL.

## Window functions and groups
kind: idiom
when: OVER, PARTITION BY, ROW_NUMBER, RANK, LAG, LEAD, LAST_VALUE, FIRST_VALUE, GROUP BY, FILTER, ROWS BETWEEN, QUALIFY
- With `ORDER BY` in `OVER` and no frame, rows equal on the order all get the running total of the last of them. For a true one: `ROWS UNBOUNDED PRECEDING`, and a unique order.
- For the same reason `LAST_VALUE` gives the current row: use `FIRST_VALUE` with the opposite order.
- `ROW_NUMBER` with ties picks at random. `RANK` repeats and leaves holes, `DENSE_RANK` leaves none.
- A window is computed after `WHERE` and `GROUP BY`: to filter on it, wrap the query. `QUALIFY` is of Snowflake, BigQuery, DuckDB.
- Several counts in one pass: `COUNT(*) FILTER (WHERE state = 'open')` (PostgreSQL, SQLite 3.30+), elsewhere `SUM(CASE WHEN state = 'open' THEN 1 ELSE 0 END)`.
- A column neither grouped nor aggregated is an error, except in SQLite, and in MySQL without `ONLY_FULL_GROUP_BY`: there the value is of any row.
- Days without rows do not appear in a `GROUP BY day`: join to a series (`generate_series`, a calendar table).

## Indexes and plans
kind: performance
when: CREATE INDEX, EXPLAIN, LIKE, LOWER(, INCLUDE, Seq Scan, full scan, slow, ORDER BY, LIMIT, FOREIGN KEY
- In an index first the columns compared with `=`, then the one of the range or the sort. `(a, b)` serves `a` and `a, b`, and does little for `b` alone.
- A function on the column switches the index off: `DATE(created_at) = :day` becomes `created_at >= :day AND created_at < :next_day`; `LOWER(email)` needs an index on that expression. The same for a text column compared to a number.
- `LIKE '%x'` cannot use a normal index: `pg_trgm`, or full text.
- Only MySQL makes the index of a foreign key by itself. Elsewhere, without it, every delete of a parent reads the whole child table.
- Smaller or complete ones: `WHERE state = 'open'` (PostgreSQL, SQLite, SQL Server), `INCLUDE (…)` (PostgreSQL, SQL Server).
- Read the real plan with the volume of production: `EXPLAIN (ANALYZE, BUFFERS)` in PostgreSQL, `EXPLAIN ANALYZE` in MySQL 8.0.18+, the actual plan in SQL Server, `DBMS_XPLAN.DISPLAY_CURSOR` in Oracle, `EXPLAIN QUERY PLAN` in SQLite. `ANALYZE` runs the statement: an `UPDATE` goes in a transaction that is rolled back.
- Look for rows expected far from rows found (old statistics), scans that throw away nearly everything, sorts on disk.

## Transactions and two sessions at once
kind: concurrency
when: BEGIN, COMMIT, ROLLBACK, FOR UPDATE, SKIP LOCKED, ISOLATION LEVEL, SERIALIZABLE, READ COMMITTED, deadlock, LOCK, balance, stock
- The usual level is READ COMMITTED (PostgreSQL, Oracle, SQL Server): two queries of one transaction may see different data. MySQL starts at REPEATABLE READ; SQLite lets one write at a time.
- Read, compute in the program, write: the second one wipes out the first. One statement, and look at the rows touched: `UPDATE stock SET qty = qty - 1 WHERE id = :id AND qty >= 1`. Otherwise `SELECT … FOR UPDATE`, or a `version` column in the `WHERE`.
- “None exists, so I insert” is protected only by a `UNIQUE` constraint or by SERIALIZABLE.
- REPEATABLE READ in PostgreSQL and SERIALIZABLE in Oracle are snapshots: two transactions may each check a rule and break it together.
- Run the whole transaction again, a few times, on 40001 and 40P01 (PostgreSQL), 1213 (MySQL), 1205 (SQL Server). Take locks in the same order everywhere, by id.
- Queue in a table: `FOR UPDATE SKIP LOCKED` with `LIMIT` (PostgreSQL, MySQL 8+); `WITH (UPDLOCK, READPAST)` in SQL Server.
- No call to another service inside a transaction: it holds locks, and in PostgreSQL stops the cleaning of dead rows.
- SQLite: `PRAGMA journal_mode = WAL`, a `busy_timeout`, `BEGIN IMMEDIATE` for what will write.

## Insert or update
kind: concurrency
when: ON CONFLICT, ON DUPLICATE KEY, MERGE, INSERT IGNORE, REPLACE INTO, upsert, excluded, RETURNING
- Never `SELECT` and then `INSERT` or `UPDATE`: in between somebody else inserts. One statement, on a `UNIQUE` constraint (PostgreSQL, SQLite 3.24+):
```sql
INSERT INTO visits (page, day, n) VALUES (:page, :day, 1)
ON CONFLICT (page, day) DO UPDATE SET n = visits.n + excluded.n;
```
- MySQL: `INSERT … VALUES (…) AS new ON DUPLICATE KEY UPDATE n = visits.n + new.n` (8.0.19+; `VALUES(n)` before). There a clash on any unique key starts the update.
- `DO NOTHING RETURNING id` returns no row for the one already there: read it afterwards.
- `REPLACE INTO` deletes and inserts: new id, unnamed columns lost, children deleted by cascade. `INSERT IGNORE` hides wrong values too, not only duplicates.
- `MERGE` is not free from races: in SQL Server `MERGE INTO t WITH (HOLDLOCK)`; in Oracle and PostgreSQL (15+) be ready for the duplicate key error.

## Errors and constraints
kind: errors
when: CONSTRAINT, FOREIGN KEY, UNIQUE, CHECK, ON DELETE, CASCADE, SAVEPOINT, SQLSTATE, ON_ERROR_STOP, RAISE, exception
- What must always be true goes into the table: `NOT NULL`, `UNIQUE`, `CHECK`, `FOREIGN KEY`. A check in the program does not hold for the import and for the next program.
- Name the constraints: the program recognises an error by SQLSTATE (23505 duplicate, 23503 missing parent) and by that name, not by the text.
- In PostgreSQL an error closes the transaction until `ROLLBACK`: put a `SAVEPOINT` before the risky statement. In MySQL a lock wait timeout undoes only the last statement: roll back yourself.
- Scripts: `psql -v ON_ERROR_STOP=1 -1 -f x.sql`; without it psql goes on after an error and ends with 0. SQL Server: `SET XACT_ABORT ON`.
- SQLite ignores foreign keys unless each connection says `PRAGMA foreign_keys = ON`. MySQL before 8.0.16 reads `CHECK` and ignores it.

## Changing tables while the service runs
kind: tooling
when: ALTER TABLE, ADD COLUMN, DROP COLUMN, RENAME, CONCURRENTLY, NOT VALID, migration, flyway, liquibase, alembic, backfill, lock_timeout
- Old and new program run together during a release: add, write to both, copy, read the new, remove in a later release. A rename is these steps, not a `RENAME`.
- PostgreSQL: `SET lock_timeout = '3s'` before each `ALTER`: one that waits behind a long query makes everybody wait. `CREATE INDEX CONCURRENTLY`, outside a transaction (if it fails, drop the invalid index). `ADD CONSTRAINT … NOT VALID`, then `VALIDATE CONSTRAINT` apart. Changing a type usually rewrites the table.
- MySQL: write `ALGORITHM=INSTANT`, or `ALGORITHM=INPLACE, LOCK=NONE`, so that it refuses in place of blocking; for the rest `gh-ost`. SQL Server: `WITH (ONLINE = ON)` in the editions that have it.
- In MySQL and Oracle each `ALTER` commits by itself: one change for each migration file.
- Fill a new column in blocks of some thousands of rows by key, each with its commit.
- A migration already run somewhere is never edited: write another one.

## Pages of results
kind: web
when: LIMIT, OFFSET, FETCH NEXT, FETCH FIRST, TOP, pagination, cursor, keyset
- `OFFSET 100000` reads and throws away 100000 rows, and repeats or skips some if others insert meanwhile. Start from the last key seen:
```sql
SELECT id, created_at, title FROM posts
WHERE (created_at, id) < (:last_created_at, :last_id)
ORDER BY created_at DESC, id DESC LIMIT 50;
```
- The order ends with a unique column, none of them can be NULL, and the index has the same columns.
- The comparison of pairs works in PostgreSQL and SQLite. MySQL accepts it but may not use the index; SQL Server and Oracle do not have it: `created_at <= :d AND (created_at < :d OR id < :id)`.
- Ask for one row more than the page to know whether there is another: the exact total costs a full count.

## Money, dates and text
kind: data
when: FLOAT, REAL, DOUBLE, DECIMAL, NUMERIC, MONEY, TIMESTAMP, TIMESTAMPTZ, DATETIME, DATE, BETWEEN, VARCHAR, COLLATE, utf8, NOW()
- Money: `NUMERIC(19, 4)` or whole cents, and a column for the currency. Never `FLOAT`, nor the types `money` of PostgreSQL and SQL Server.
- `1 / 2` is 0 in PostgreSQL, SQL Server and SQLite, 0.5 in MySQL and Oracle: `1.0 * a / NULLIF(b, 0)`.
- An instant: `timestamptz` in PostgreSQL (it keeps the instant, not the zone), `datetime2` in UTC or `datetimeoffset` in SQL Server. MySQL: `TIMESTAMP` converts with the zone of the session and ends in 2038, `DATETIME` converts nothing: keep UTC in it.
- Periods are half open: `d >= '2026-01-01' AND d < '2026-02-01'`. `BETWEEN` with a date as its end loses that day after midnight.
- MySQL: `utf8mb4`, because `utf8` has three bytes and refuses emoji. SQL Server: `NVARCHAR` and `N'…'`. Oracle: `VARCHAR2(50 CHAR)`, otherwise 50 are bytes.
- MySQL and SQL Server ignore capital letters in comparisons with the usual collation; PostgreSQL, Oracle and SQLite do not.
- SQLite takes text in an `INTEGER` column: `STRICT` at the end of `CREATE TABLE` (3.37+). Dates there are ISO 8601 text in UTC, always in one form.

## Permissions and dynamic queries
kind: security
when: GRANT, REVOKE, EXECUTE, SECURITY DEFINER, ROW LEVEL SECURITY, POLICY, CREATE USER, PASSWORD, search_path, PUBLIC, quote_ident, format(
- Values travel as parameters, in procedures too: `EXECUTE format('SELECT … FROM %I WHERE id = $1', t) USING v` in PostgreSQL, `sp_executesql` in SQL Server, `EXECUTE IMMEDIATE … USING` in Oracle. Names of tables and columns come from a fixed list.
- The account of the application owns no table and creates nothing; migrations have another one. No `GRANT ALL`, no grant to `PUBLIC`.
- PostgreSQL `SECURITY DEFINER` runs with the rights of the owner: always with `SET search_path = pg_catalog, app` on the function, and `REVOKE EXECUTE … FROM PUBLIC`.
- Row level security in PostgreSQL does not hold for the owner of the table without `FORCE ROW LEVEL SECURITY`, and a view passes over it without `security_invoker = true` (15+). With a pool, set the customer with `SET LOCAL`, inside the transaction.
- In tables shared by several customers, `customer_id` is part of the unique and foreign keys, not only of the `WHERE`.

## Tests of queries
kind: testing
when: fixture, seed, pgTAP, tSQLt, utPLSQL, testcontainers
- On the engine and version of production, in a container: SQLite in place of PostgreSQL lets pass what the other refuses.
- Rows that find faults: a NULL wherever it is allowed, a parent without children, one with two children of two kinds, two equal values in the order, the last instant of a month.
- For what several write, a test with two connections: both read, both write, both commit. With one the fault cannot appear.
- Run each migration on an empty database and on one with data, with the previous version of the program still working on it.
- Compare a rewritten query to the old one on real volume: `old EXCEPT new` and `new EXCEPT old` are both empty, and the counts are equal.

## Where people go wrong
kind: pitfalls
- `UPDATE` or `DELETE` by hand: first the same `WHERE` in a `SELECT`, then `BEGIN`, the change, the number of rows, `COMMIT`.
- `a = 1 OR b = 2 AND c = 3`: `AND` comes first. Put the parentheses.
- A list of ids in a text column, separated by commas: no key, no index. It is a table.
- Random UUIDs (v4) as the primary key of a big table in InnoDB or SQL Server scatter the writes: version 7 (`uuidv7()` in PostgreSQL 18+) or a growing number.
- The id just created: `RETURNING`, `LAST_INSERT_ID()`, `OUTPUT inserted.id`; never `MAX(id)`.
