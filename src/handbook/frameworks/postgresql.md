---
title: PostgreSQL
about: Indexes and plans, locks taken by migrations, isolation, jsonb, pools, vacuum, row-level security, partitions, version 19.
uses: pg, postgres, postgresql, psycopg, psycopg2, psycopg2-binary, asyncpg, pgx, github.com/jackc/pgx, github.com/lib/pq, npgsql, Npgsql, Npgsql.EntityFrameworkCore.PostgreSQL, org.postgresql, tokio-postgres, postgrex, pg-promise, pdo_pgsql, pgbouncer, postgis, pgvector, @neondatabase/serverless, supabase
checked: 2026-12
versions: 19 is the newest (November 2026); 15 to 19 are supported, 14 ended in November 2026. SELECT version() says which one is there; managed services are often one or two behind.
---
Every change writes a new version of the row, every ALTER TABLE waits in one queue with the reads, and the planner decides on
statistics. Slow queries, blocked releases and tables that swell all come from one of these three.

## Which index
kind: performance
when: CREATE INDEX, ORDER BY, ILIKE, gin, btree, brin, lower(, UNIQUE, REFERENCES, index_together, @@index, pg_trgm
- A foreign key makes no index on the column that refers: without one every join, and every delete of the parent row, reads the whole table.
- Several columns: first those compared with `=`, then the one with a range or the order. `(customer_id, created_at DESC)` serves `WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20`, and `(created_at)` alone does not.
- An index on `(a, b)` makes one on `(a)` useless. For `b` alone it helps little; from 18 it may be used by skipping, when `a` has few values.
- A function on the column switches off its index: `lower(email) = $1` wants an index on `lower(email)`; `created_at::date = $1` is written as a range `>= $1 AND < $1 + 1`.
- Partial: `CREATE INDEX ON jobs (run_at) WHERE state = 'waiting'`, small and right for queues. The query must contain the same condition.
- `LIKE 'abc%'` needs `text_pattern_ops` unless the collation is C; `ILIKE '%abc%'` needs `pg_trgm` with GIN.
- `UNIQUE` allows many NULL: `UNIQUE NULLS NOT DISTINCT` (15+).
- Each index slows down writes. Unused ones are in `pg_stat_user_indexes` with `idx_scan = 0`; look on the replicas too.

## Reading a plan
kind: performance
when: EXPLAIN, ANALYZE, Seq Scan, Nested Loop, Hash Join, slow query, pg_stat_statements, OFFSET, DISTINCT, NOT IN, work_mem, jit
- `EXPLAIN (ANALYZE, BUFFERS)` with real values and on real quantities: on a hundred rows every plan is a sequential scan, and that is right. ANALYZE executes the statement: writes go between `BEGIN` and `ROLLBACK`.
- Compare estimated and actual rows. If they differ by ten times or more, that is the cause: `ANALYZE table`, a higher `SET STATISTICS`, or `CREATE STATISTICS` for columns that depend on each other.
- Times and rows are for one loop: multiply by `loops`. A Nested Loop with 50 000 loops is the usual culprit.
- “Rows Removed by Filter” high: an index is missing. “Sort Method: external merge”: not enough `work_mem`, to be raised for that session and not for all.
- `OFFSET 100000` reads and throws away. Page by key: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 50`.
- `NOT IN (SELECT x ...)` returns nothing if one x is NULL, and is slow: `NOT EXISTS`.

## Migrations and their locks
kind: data
when: ALTER TABLE, ADD COLUMN, DROP COLUMN, SET NOT NULL, ADD CONSTRAINT, FOREIGN KEY, CREATE INDEX, CONCURRENTLY, NOT VALID, migration, migrate, lock_timeout, RENAME COLUMN
- Nearly every `ALTER TABLE` takes ACCESS EXCLUSIVE, which stops reads too. If it has to wait for one long query, all those that come after wait behind it. Always `SET lock_timeout = '3s'`, and try again.
- `CREATE INDEX CONCURRENTLY`, outside a transaction. If it fails an INVALID index remains: drop it and repeat. `DROP INDEX` and `REINDEX` have `CONCURRENTLY` as well.
- A new column with a constant default is immediate (11+). With a default that changes (`gen_random_uuid()`, `clock_timestamp()`) the table is written again: add it empty, fill it in blocks, then set the default.
- NOT NULL on a table in use: `ADD CONSTRAINT c CHECK (x IS NOT NULL) NOT VALID`, `VALIDATE CONSTRAINT c`, `SET NOT NULL` (which then reads nothing), drop the check. From 18: `ADD CONSTRAINT c NOT NULL x NOT VALID` and `VALIDATE`.
- Foreign key: `NOT VALID` first, `VALIDATE CONSTRAINT` in a second transaction, which lets writes go on.
- UNIQUE: create the unique index CONCURRENTLY, then `ADD CONSTRAINT ... UNIQUE USING INDEX`.
- Changing the type writes the table again, except to widen `varchar` or to pass to `text`. `int` to `bigint`: new column, trigger, filling, exchange.
- Filling: blocks of some thousand rows, each with its own commit. One `UPDATE` of everything doubles the table and holds the locks.

## Transactions, isolation, queues
kind: concurrency
when: BEGIN, COMMIT, FOR UPDATE, SKIP LOCKED, SERIALIZABLE, REPEATABLE READ, ON CONFLICT, deadlock, 40001, 40P01, advisory_lock, transaction, isolation, upsert, nextval, LISTEN
- READ COMMITTED is the default: two statements in one transaction may see different data. “Read, decide, write” needs `SELECT ... FOR UPDATE`, or all in one statement: `UPDATE t SET n = n - 1 WHERE id = $1 AND n > 0 RETURNING n`.
- `FOR UPDATE` locks the rows found, not those that are missing: for “insert if absent” a unique constraint and `INSERT ... ON CONFLICT`.
- `ON CONFLICT DO NOTHING RETURNING id` returns no row when there is a conflict. From 19 `DO SELECT ... RETURNING` gives back the existing one.
- With REPEATABLE READ and SERIALIZABLE error 40001 is normal: the whole transaction is repeated, reads included. The same for 40P01 (deadlock); against deadlocks touch rows always in the same order.
- Queue in a table: `SELECT ... WHERE state = 'waiting' ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED`, with a partial index.
- No call to other services inside a transaction. Set `idle_in_transaction_session_timeout` and `statement_timeout`; `transaction_timeout` from 17.
- Sequences have holes, and a smaller number may be committed later: “id greater than the last one read” loses rows.

## Types and NULL
kind: types
when: timestamp, timestamptz, numeric, serial, IDENTITY, varchar, uuid, uuidv7, enum, now(), BETWEEN, IS DISTINCT FROM, money, boolean, char(
- `timestamptz`, not `timestamp`: it stores the instant, and shows it in the zone of the session. `BETWEEN` on days loses the last one: `>= start AND < end + 1`.
- `now()` is the start of the transaction; `clock_timestamp()` is the moment.
- Keys: `bigint GENERATED ALWAYS AS IDENTITY`, not `serial` and not `int`. Random UUID scatter the writes in the index: `uuidv7()` (18+), or made by the application.
- Money in `numeric(12,2)` or in cents, not in `money` or `float`. `text` with a `CHECK` on the length instead of `varchar(255)` by habit; never `char(n)`.
- `a <> b` is not true when one is NULL: `IS DISTINCT FROM`. `count(x)` skips NULL, `sum` of no rows is NULL.
- An enum cannot lose a value, and a new one cannot be used in the transaction that adds it. A table or a `CHECK` changes more easily.

## jsonb
kind: data
when: jsonb, ->>, @>, jsonb_set, jsonb_path_query, JSON_TABLE, jsonb_path_ops, jsonb_agg
- For data of variable shape. What is filtered, joined or always present is a column: jsonb has no types, no foreign keys and poor statistics.
- `->` gives jsonb, `->>` gives text: `(data->>'total')::numeric`. A key that is missing gives NULL and no error.
- GIN index: `USING gin (data jsonb_path_ops)` serves `data @> '{"state":"paid"}'`, not `data->>'state' = 'paid'`. For this one, an index on the expression `((data->>'state'))`.
- `jsonb_set(data, '{x}', NULL)` returns NULL and empties the whole column: `jsonb_set_lax`, or `to_jsonb` of a value that is not NULL.
- Changing one key writes the whole document again, and two writers of different keys wait for each other. A counter does not belong there.

## Connections and pools
kind: resources
when: pool, max_connections, pgbouncer, prepared, SET LOCAL, search_path, create_engine, HikariCP, lambda, serverless, too many clients
- Each connection is a process of the server. Tens, not thousands: number of instances × size of the pool must stay below `max_connections`. A pool of 5 to 20 for each process is usually enough; a larger one makes things slower.
- PgBouncer in transaction mode: from one transaction to the next the connection changes. `SET`, session advisory locks, `LISTEN` and temporary tables do not work: use `SET LOCAL` and `pg_advisory_xact_lock`. Prepared statements work from 1.21 with `max_prepared_statements`; otherwise switch them off in the driver.
- A transaction with a pool needs one single connection: with node-postgres `pool.connect()` and that client, not `pool.query('BEGIN')`.
- Do not take a second connection while holding one: with the pool full everybody waits for ever.

## Vacuum and tables that swell
kind: performance
when: VACUUM, autovacuum, bloat, dead tuples, REPACK, pg_repack, CLUSTER, fillfactor, xmin, replication slot, wraparound, n_dead_tup
- UPDATE and DELETE leave dead rows, that autovacuum makes usable again. It does not work if an old transaction is open: look at `pg_stat_activity` for `idle in transaction`, and at abandoned replication slots.
- On large tables the default (20% of dead rows) comes too late: `ALTER TABLE t SET (autovacuum_vacuum_scale_factor = 0.02)`. Never switch autovacuum off.
- An UPDATE that touches no indexed column costs much less: do not index columns that change all the time.
- VACUUM does not give space back to the disk; `VACUUM FULL` does, and blocks everything. In 19 `REPACK (CONCURRENTLY) t` does it while the table is in use; before, the `pg_repack` extension.

## Rights and row-level security
kind: security
when: ROW LEVEL SECURITY, CREATE POLICY, WITH CHECK, current_setting, set_config, SECURITY DEFINER, GRANT, tenant_id, auth.uid, BYPASSRLS, security_invoker, supabase, superuser
- The application does not connect as the owner of the tables: the owner and superusers skip the policies. Two roles, one for migrations and one for the program; or `FORCE ROW LEVEL SECURITY`.
- `USING` filters what is read, `WITH CHECK` what is written. A policy for INSERT needs `WITH CHECK`, otherwise one writes rows for others.
- Several policies are joined with OR: a wide one makes the narrow one useless. `AS RESTRICTIVE` for those that must always hold.
- The tenant: `SET LOCAL app.tenant = ...` (or `set_config('app.tenant', $1, true)`) in each transaction, read with `current_setting('app.tenant', true)`. Without LOCAL, with a pool, it remains for the next user.
- Speed: index on `tenant_id`, and functions as `(SELECT auth.uid())`, so that they run once and not for each row.
- Views run with the rights of their owner and go around the policies: `WITH (security_invoker = true)` (15+).
- A `SECURITY DEFINER` function needs `SET search_path = ''` with full names inside, and `REVOKE EXECUTE ... FROM PUBLIC`.
- Test with the role of the application, two tenants, and a transaction in which the tenant was not set: it must find nothing.

## Partitions
kind: data
when: PARTITION BY, ATTACH PARTITION, DETACH, partition, pg_partman, retention
- They are for throwing away old data in an instant and for tables of hundreds of millions of rows. On small ones they only cost.
- The key must be in every primary key and unique constraint, and in the `WHERE` of the queries: without it all the partitions are read.
- Create the next ones in advance, with a job and an alarm. A DEFAULT partition with rows in it makes adding others slow.
- `ATTACH PARTITION` reads the whole table under lock, unless a valid `CHECK` with the same limits is already there. `DETACH PARTITION ... CONCURRENTLY` (14+).
- An index CONCURRENTLY cannot be made on the parent: `CREATE INDEX ... ON ONLY parent`, one CONCURRENTLY on each partition, then `ALTER INDEX ... ATTACH PARTITION`.

## What each version brings
kind: versions
when: PostgreSQL 14, PostgreSQL 15, PostgreSQL 16, PostgreSQL 17, PostgreSQL 18, PostgreSQL 19, pg_upgrade, postgres:, MERGE, md5, WAIT FOR, RETURNING OLD
- 15: `MERGE`; in new databases nobody but the owner creates in the schema `public`. 17: `MERGE ... RETURNING`, `JSON_TABLE`, `transaction_timeout`. 18: `uuidv7()`, generated columns are virtual unless `STORED`, `RETURNING old.x, new.x`, EXPLAIN ANALYZE shows the buffers by itself, `pg_upgrade` keeps the statistics.
- 19: `REPACK`; `WAIT FOR LSN` on a replica to read what one has just written; `ON CONFLICT DO SELECT`; `IGNORE NULLS` in window functions; `COPY ... TO` in JSON.
- 19 changes defaults: JIT is off (switch it on for heavy analysis), TOAST compresses with lz4, `log_lock_waits` is on. md5 passwords give a warning: pass to `scram-sha-256`. `standard_conforming_strings` cannot be switched off. GiST indexes on `inet` made with `btree_gist` must be dropped before the upgrade.
- After an upgrade: `ANALYZE`, new versions of the extensions, and REINDEX of the indexes on text if the system library changed its order.
