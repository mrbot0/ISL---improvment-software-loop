---
title: Prisma
about: Schema, migrations and queries of Prisma ORM: indexes that must be asked for, undefined that removes a filter, transactions that stay short.
language: prisma
checked: 2026-12
versions: 8.0 (December 2026) is final for PostgreSQL only, and has another client and other commands. 7 gets repairs for 18 months more; 6 is common. Look at prisma and @prisma/client in package.json before writing anything.
---
The schema describes the database, the client is generated from it, and the SQL is out of sight. Faults hide in what is not seen:
missing indexes, a query for each row, a filter that silently is not there. The client calls below are those of Prisma 5, 6 and 7.

## Writing the schema
kind: idiom
- Names in the code as the language wants, names in the database mapped: `model OrderItem { … @@map("order_items") }`, `createdAt DateTime @map("created_at")`.
- Money in `Decimal @db.Decimal(12, 2)` or in cents as `Int`/`BigInt`; never `Float`.
- On PostgreSQL `DateTime` is a `timestamp(3)` without zone: `@db.Timestamptz(3)`.
- `String` on MySQL is `varchar(191)`: say the length with `@db.VarChar(…)` or `@db.Text`.
- `@updatedAt` is written by the client, not by the database: raw queries and other programs do not touch it.
- `onDelete` is a decision to be written: `Cascade` for parts of a whole, `Restrict` for what has a value of its own. Without it, an optional relation becomes `SetNull`, a required one `Restrict`.

## Relations and indexes
kind: data
when: @relation, @@index, @@unique, @unique, @id, @@id, references, relationMode, cuid, uuid, autoincrement
- PostgreSQL does not index foreign keys, and Prisma does not say it: `@@index([customerId])` for each one used to search or to delete.
- The index follows the query: `where: { tenantId, state }, orderBy: { createdAt: 'desc' }` needs `@@index([tenantId, state, createdAt(sort: Desc)])`.
- Rules of uniqueness belong to the database: `@@unique([tenantId, email])`. A `findFirst` before `create` lets two requests pass together.
- Many to many with data of its own (role, date) is a model with `@@id([userId, teamId])`; the implicit form cannot hold fields.

## Queries
kind: performance
when: findMany, findUnique, findFirst, include, select, omit, _count, take, skip, cursor, createMany, updateMany, for await, relationLoadStrategy
- A query inside a loop or a `map` is the N+1 problem: `include`, or one `findMany({ where: { id: { in: ids } } })`.
- `select` only what is used: `include: true` brings all the columns, also the hash of the password and the large texts. `omit` (6.2+) for the ones to leave out always.
- Every list has `take` and an `orderBy` that ends with a unique field. Beyond the first pages use `cursor` with `skip: 1`: a large `skip` reads all the rows it skips.
- Count relations with `_count: { select: { items: true } }`, not by loading them.
- Many rows: `createMany`, `updateMany`, `createManyAndReturn` (5.14+), not a `Promise.all` of a thousand `create`, which fill the pool.
- `contains` with `mode: 'insensitive'` becomes `ILIKE '%…%'` and uses no ordinary index: trigram index, or full-text search.
- One `PrismaClient` for the process. In development keep it on `globalThis`, or each reload opens another pool.

## Transactions and simultaneous changes
kind: concurrency
when: $transaction, isolationLevel, timeout, maxWait, increment, version, P2034, upsert, FOR UPDATE, stock, balance
- `$transaction(async (tx) => …)`: inside use only `tx`. A call to `prisma` there is outside, and may wait for ever for a row that the transaction holds.
- No calls to other services inside: it holds a connection, and stops after 5 seconds by default. Keep it short rather than raising `timeout`.
- Read, compute and write loses changes: `data: { stock: { decrement: n } }`, with the condition in the filter.

```ts
const { count } = await tx.product.updateMany({ where: { id, stock: { gte: n } }, data: { stock: { decrement: n } } });
if (count === 0) throw new OutOfStock(id);
```

- `isolationLevel: 'Serializable'` where a rule covers several rows, and repeat the whole on `P2034` a few times.

## Errors
kind: errors
when: PrismaClientKnownRequestError, P2002, P2025, P2003, P2024, P2028, error.code, findUniqueOrThrow, catch, meta
- Recognise by code: `P2002` duplicate (409), `P2025` nothing to change or not found (404), `P2003` foreign key, `P2024` no free connection, `P2034` conflict, repeat.
- `e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'`: a single place in the service turns it into an error of yours. The message contains tables and paths: it does not go to the client.

## Security
kind: security
when: $queryRaw, $queryRawUnsafe, $executeRawUnsafe, Prisma.raw, Prisma.sql, where, undefined, req.body, deleteMany, data:
- `undefined` in a filter means “no filter”: `deleteMany({ where: { id: undefined } })` empties the table, `findFirst({ where: { token } })` without a token finds somebody. Check the value first; preview feature `strictUndefinedChecks` in 5.20 to 7. In 8 it is refused.
- An object in place of a text is an operator: with `where: { token: req.body.token }`, the body `{"token": {"not": ""}}` matches everybody. Check the type with a schema.
- `data: req.body` writes every field that is sent, nested relations too. List the fields.
- The filter for the owner goes in every query: `where: { id, tenantId }`. `findUnique` by `id` alone, with the check forgotten, is the commonest hole.
- `$queryRaw` as a tagged template makes parameters. `$queryRawUnsafe(text)`, `Prisma.raw(v)` and `$queryRaw(Prisma.raw(…))` do not. Lists: `Prisma.join(ids)`.

## Migrations
kind: tooling
when: migrate, migrate dev, migrate deploy, db push, migration.sql, --create-only, generate, prisma.config.ts, seed, shadow
- `migrate dev` on the machine of who develops, `migrate deploy` in CI and in production. `db push` is for a sketch: it leaves no history and can drop columns.
- Read the SQL. A renamed field is written as drop and add, and loses the data: `--create-only`, then change it to `RENAME COLUMN`.
- Never change a migration already applied: write another. Commit the whole folder, `migration_lock.toml` too.
- On a table with traffic: first a column that may be null, then fill it by groups, then the constraint, in three releases. An index with `CREATE INDEX CONCURRENTLY` alone in its file.
- `prisma generate` after each change of the schema and in the build; from 7 `migrate dev` does not run it, nor the seed.

## Where people go wrong, and versions
kind: pitfalls
- 7: generator `prisma-client` with `output` obligatory, a driver adapter (`new PrismaClient({ adapter })`), the address in `prisma.config.ts`, `.env` no longer read by itself, `$use` gone (`$extends`), no MongoDB.
- With the adapter of 7 limits and times of the pool are those of the driver: `pg` waits without end unless `connectionTimeoutMillis` is set.
- 8: `contract emit`, `migration plan`, `db migrate` in place of `generate` and `migrate`; queries as chains, `db.orm.public.Order.where(…).all()`. MySQL, SQLite and MongoDB are in early access: stay on 7.
- `npm install prisma@latest` brings 8 while `@prisma/client` stops at 7: write the version, the same for both.
