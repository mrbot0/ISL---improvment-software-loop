---
title: Databases
about: Modelling, indexes, reading a plan, queries that deceive, migrations without stopping, transactions and connections in relational databases.
checked: 2026-12
versions: PostgreSQL 19 is the newest (November 2026). Check the version of the server before using anything marked with one.
---
Data outlive the program that writes them, and more than one program writes them. What the database itself does not enforce is
false in some row. Most of its slowness is a missing index or a question asked once for each element.

## Modelling
kind: data
when: CREATE TABLE, PRIMARY KEY, FOREIGN KEY, NOT NULL, UNIQUE, CHECK, column, entity, model, varchar, jsonb, @Entity, belongs_to, soft delete, deleted_at
- Rules go in the database: `NOT NULL` by default, `UNIQUE` for what is unique to the business, `FOREIGN KEY`, `CHECK (amount > 0)`. A check only in the application is bypassed by the import, the script and the second application.
- Key: a growing `bigint`, or a UUID ordered by time (version 7; `uuidv7()` in PostgreSQL 18+). Random UUIDs scatter the writes over the whole index. A 32-bit key ends at 2,147,483,647, and gaps count.
- Do not use as a key what people can change: mail, tax code, name.
- Money in `numeric` or in whole cents, instants in `timestamptz` (in PostgreSQL it stores UTC, not the zone), days in `date`.
- JSON columns for what you only store and give back. What you filter, join or sum becomes a column.
- Marking rows as deleted costs a condition in every query for ever, and breaks uniqueness: `CREATE UNIQUE INDEX … WHERE deleted_at IS NULL`. Often a table of archived rows is simpler.
- A link to “any kind of object” (`owner_type`, `owner_id`) cannot have a foreign key: use one nullable column for each kind, with a check that exactly one is filled.
- A list inside a text column (“3,7,12”) is a table nobody made.

## Indexes
kind: performance
when: INDEX, CREATE INDEX, WHERE, ORDER BY, LIKE, JOIN, lower(, slow query, composite, covering, INCLUDE, partial, add_index
- Order of the columns: first those compared with `=`, then those of the sort, then those of a range. `(customer_id, created_at)` serves “the last ones of this customer” and also `customer_id` alone, not `created_at` alone.
- A function or a conversion on the column switches the index off: `lower(email) = …` needs an index on `lower(email)`; `date(created_at) = …` becomes a range; a text compared with a number converts each row.
- PostgreSQL does not make an index for a foreign key; InnoDB does. Without it, joins and each deletion of a parent read the whole child table.
- `LIKE 'abc%'` can use an index (in PostgreSQL with `text_pattern_ops` or collation C), `LIKE '%abc%'` cannot: trigrams or full text.
- Partial indexes for the few interesting rows: `WHERE state = 'pending'` over millions of closed ones.
- A column with three values alone helps only for the rare one.
- Every index slows each write and takes room. `(a)` is superfluous beside `(a, b)`. Unused ones: `idx_scan = 0` in `pg_stat_user_indexes`, after a full month and on the replicas too.

## Reading a plan
kind: performance
when: EXPLAIN, ANALYZE, Seq Scan, Nested Loop, Hash Join, pg_stat_statements, filesort, slow, query plan, statistics, work_mem
- `EXPLAIN (ANALYZE, BUFFERS)` in PostgreSQL, `EXPLAIN ANALYZE` in MySQL 8.0.18+. They run the query: wrap a write in a transaction and roll it back.
- With the data and the parameters of production: a small table is always read whole, and rightly so.
- Compare expected and real rows. A difference of ten times or more is the cause of the bad plan: run `ANALYZE`, or make extended statistics for columns that depend on each other.
- Time and rows of a node are for one turn: multiply by `loops`. A nested loop with 50,000 turns of 0.05 ms is the 2.5 seconds you are looking for.
- `Rows Removed by Filter` large: the index does not cover the condition. `external merge Disk`: the sort did not fit in `work_mem`. In MySQL `type: ALL` and `Using filesort`.
- Which queries to look at: `pg_stat_statements` ordered by total time. A query of 3 ms called a million times matters more than one of 5 seconds a day.

## Queries that deceive
kind: pitfalls
when: NOT IN, LEFT JOIN, OFFSET, DISTINCT, BETWEEN, NULL, COUNT(, GROUP BY, SELECT *, LIMIT, HAVING, UNION
- `NOT IN (SELECT x …)` finds nothing at all if one x is null: use `NOT EXISTS`.
- A condition on the right table of a `LEFT JOIN`, placed in the `WHERE`, throws away the rows without a match: it belongs in the `ON`.
- Two joins to many (orders and payments) multiply the rows and double the sums. `DISTINCT` hides it and does not repair it: sum each apart, then join.
- `BETWEEN '2026-03-01' AND '2026-03-31'` on an instant loses the last day: `>= '2026-03-01' AND < '2026-04-01'`.
- Without `ORDER BY` there is no order, also if today it looks sorted. `LIMIT` without it takes any rows.
- `OFFSET 100000` reads and discards them: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 50`.
- `count(column)` does not count the nulls; `NULL = NULL` is not true: `IS NOT DISTINCT FROM`.
- One query for each element of a list is the commonest slowness of applications: load the relation with a join or with one `IN`.
- `UNION` looks for duplicates in the whole result, which costs a sort or a hash; if there cannot be any, `UNION ALL`.

## Migrations without stopping
kind: versions
when: ALTER TABLE, migration, ADD COLUMN, DROP COLUMN, RENAME, CONCURRENTLY, backfill, NOT VALID, alembic, flyway, liquibase, prisma migrate, knex
- During a release old and new code run together. Every migration must work with both: first add, then move the code, last remove, in different releases. A rename in one step is an outage.
- Also a quick `ALTER` waits for the longest open query, and while it waits all the others queue behind it. `SET lock_timeout = '3s'` and try again.
- PostgreSQL: a new nullable column, or one with a constant default (11+), is immediate. A default that differs for each row, or a change of type, rewrites the whole table under a lock.
- `CREATE INDEX CONCURRENTLY`, outside a transaction. If it fails it leaves an `INVALID` index: drop it and begin again.
- `NOT NULL` on a large table: `ADD CONSTRAINT … CHECK (c IS NOT NULL) NOT VALID`, then `VALIDATE CONSTRAINT`, then `SET NOT NULL`, which uses it (12+). Foreign keys the same way: `NOT VALID`, then validate.
- MySQL: ask for `ALGORITHM=INSTANT` or `ALGORITHM=INPLACE, LOCK=NONE`, so that it fails and does not lock; for the rest `gh-ost` or `pt-online-schema-change`.
- Fill old rows in portions of 1000 to 10,000, each with its own commit, with a pause and the possibility to go on from where it stopped. Never one `UPDATE` over millions of rows inside the migration.
- Remove a column only when no running code names it: ORMs list all the columns in each query, also those nobody uses.
- Going back must be possible with the data written in between. If it is not, say so before.

## Transactions
kind: concurrency
when: BEGIN, COMMIT, ROLLBACK, transaction, @Transactional, isolation, FOR UPDATE, deadlock, savepoint, atomic, serializable
- As short as possible, and never with a call to the network, a wait for a person or a mail inside: the locks stay for all that time, and in PostgreSQL an old transaction prevents the cleaning of all the tables.
- The usual level is read committed (PostgreSQL, Oracle, SQL Server) or repeatable read (InnoDB). At the first, two reads in the same transaction can give different answers.
- Two transactions that read, compute and write lose one of the changes: do it in one statement, with `FOR UPDATE`, or with a column of version.
- Deadlocks and refusals of serialisation are normal: 40P01 and 40001 in PostgreSQL, 1213 in MySQL, 1205 in SQL Server. Repeat the whole transaction, not the last statement.
- Update rows always in the same order (by key) to have fewer of them.
- What must happen outside (mail, message) is written in a table in the same transaction and sent afterwards.
- Set `idle_in_transaction_session_timeout`: a program that dies half way must not hold locks until tomorrow.

## Connections
kind: resources
when: pool, max_connections, connection, pgbouncer, HikariCP, maximumPoolSize, too many clients, replica, serverless, create_engine
- Small pools are quicker: begin from two for each core of the database, not from 100. Copies of the application x pool must stay under `max_connections` (100 by default in PostgreSQL), with room for migrations and people.
- Give back in a `finally`. A pool that empties after hours is a path of error that does not give back.
- A limit on the wait for a connection, on the life of each (30 minutes), and on each query.
- PgBouncer in transaction mode gives each transaction another session: no `SET` that lasts, no session locks, no `LISTEN`. Prepared statements work from 1.21 with `max_prepared_statements`.
- Functions that start by the hundred need a pooler in between.
- A replica is behind by milliseconds or by minutes: do not read there what was just written, and watch the delay.

## Not a finding
kind: pitfalls
- A sequential scan on a table of a few thousand rows, or for a report that reads most of it.
- `SELECT *` in a script or a subquery of `EXISTS`; a table that is not in third normal form where the copy is wanted and kept up to date.
- Raw SQL beside an ORM, when the values are parameters.
- Worth saying always: a backup nobody has ever restored, a table that grows without a limit or a plan, a query without a limit on it.
