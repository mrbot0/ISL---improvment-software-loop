---
title: Many customers in one system
about: Keeping the data of each customer apart: queries, row level security, caches, queues, files, search, exports, and the exceptions that open everything.
group: access
cwe: 566, 639, 668, 488, 863
owasp: A01:2025, API1:2023
checked: 2026-12
---
When customers share a database, separation is a condition to be repeated in every query, key, path and message. One is enough to break it.
The aim is that forgetting it gives nothing, instead of giving everything.

## What goes wrong
kind: danger
- One query without the condition shows the data of all customers. It is noticed late, because in development there is one customer only.
- The customer taken from where the caller can write it: a header `X-Tenant-Id`, a parameter, the subdomain, without checking that the person belongs to it.
- State left by the request before: a variable of the connection in a pool, a static field, a thread that is used again.
- Copies outside the database: a cache with a key without the customer, a search index, an export in a shared folder, a file with a name that can be guessed, a log.
- Rows that cross: a foreign key that points to the row of another customer, a unique constraint on the whole table that says “this email is already used”.
- Severity: critical in nearly all cases. For a company it is the incident that has to be told to its customers.

## How to recognise it in the code
kind: signs
when: tenant, tenant_id, tenantId, organization_id, orgId, workspace_id, account_id, X-Tenant, set_config, current_setting, ROW LEVEL SECURITY, BYPASSRLS, SECURITY DEFINER, unscoped, default_scope, IgnoreQueryFilters, HasQueryFilter, withoutGlobalScope, addGlobalScope, @TenantId, ThreadLocal, AsyncLocalStorage, cache.get, schema_name, search_path, subdomain
- Queries on tables with a customer column that do not name it. Raw queries, reports, `COUNT`, aggregations, updates in bulk are the first suspects: filters of the ORM do not touch raw text.
- The doors that switch the filter off: `IgnoreQueryFilters`, `unscoped`, `withoutGlobalScopes`, a manager `all_objects`. Each use needs a reason written beside it.
- `SET app.tenant = …` without a transaction, on a connection that goes back to the pool.
- Jobs, consumers and scheduled functions: the context of the web request is not there. What do they do when the customer is missing?
- Keys such as `cache.get("invoice:" + id)`, `memoize(fn)`, `unstable_cache` and responses kept by a CDN without the customer in the key.
- Identifiers of related rows accepted in the body (`projectId`) and saved without checking that they belong to the same customer.
- `if (tenantId) where.tenantId = tenantId`: when it is missing, everything comes out.

## The safe way
kind: safe
when: tenant, scope, repository, middleware, RLS, policy, partition, isolation, membership, session, pool
- The customer comes from the session or the verified token, and membership is checked at every request. If the subdomain says another one, refuse.
- One place that opens the database for a customer (repository, extension of the ORM, function `forTenant(id)`). Without a customer it raises; code elsewhere cannot reach the bare connection.
- The second wall in the database: row level security, or a schema, a database, a key for each customer when contract or law ask for it.
- `tenant_id` in every table, children too, not null, first in the indexes and in the unique constraints. Foreign keys on two columns, `(tenant_id, project_id)`, make crossing impossible.
- In every key outside the database: `t:{tenant}:invoice:{id}` in the cache, prefix of the storage, filter of the search index set by the server, name of the channel.
- Each message in a queue carries the customer; who consumes it sets the context before anything else, and refuses a message without one.
- Work across customers (statistics, support) goes through another entrance, with another account of the database, and leaves a trace.
- Limits for each customer on requests, jobs and space, so that one does not stop the others.

### for: sql, plsql, tsql
```sql
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY by_tenant ON invoices
  USING (tenant_id = nullif(current_setting('app.tenant', true), '')::uuid);
```
PostgreSQL: superusers and roles with `BYPASSRLS` skip the policies, and so does the owner without `FORCE`: the application uses another role. A view runs with the rights of its owner unless `security_invoker = true` (15+); a `SECURITY DEFINER` function does the same. Without a value the comparison gives null and no row comes out: it is what one wants. SQL Server: `CREATE SECURITY POLICY` with both filter and block predicates, and `SESSION_CONTEXT` set with `@read_only = 1`.

### for: javascript, typescript
```ts
export const forTenant = <T>(tenantId: string, work: (tx: Tx) => Promise<T>) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant', ${tenantId}, true)`;
    return work(tx);
  });
```
The third parameter `true` ties the value to the transaction: it is what makes it safe behind PgBouncer in transaction mode. Extensions of Prisma do not cover raw queries, nor nested writes by themselves. `AsyncLocalStorage` for the context of the request, never a variable of the module. In Next.js the key of a cached function must include the customer.

### for: python
SQLAlchemy: `with_loader_criteria` in the event `do_orm_execute`, and `SET LOCAL` through `set_config(…, true)` in `after_begin`. Django: a manager that filters protects only who uses it: `_base_manager`, the admin, `raw()` and related objects can pass by; row level security beside it. `contextvars` for the context, emptied at the end; Celery does not carry it: pass the customer among the arguments.

### for: java, kotlin, scala, groovy
Hibernate 6+: `@TenantId` on the field with a `CurrentTenantIdentifierResolver` that raises when there is none. `@Filter` must be switched on in every session and does not touch `find` by identifier. Native queries are out of both. A `ThreadLocal` is cleaned in a `finally`, and is not passed to `@Async` and to other pools.

### for: csharp, fsharp, vbnet
EF Core: `HasQueryFilter(x => x.TenantId == tenant.Id)`, with the field of the context and not a constant captured when the model is built. From EF Core 10 filters have a name: `IgnoreQueryFilters(["SoftDelete"])` switches off that one only, without the name it switches off the customer too. With `AddDbContextPool` set the customer again at each lease.

### for: ruby, php
Rails: start from `current_account.invoices`; `default_scope` is lost with `unscoped`; `ActsAsTenant` with `require_tenant = true`. Laravel: a global scope added by a trait in every model, and in the jobs the customer passed on purpose; `DB::table()` ignores the scopes.

### for: go
Have every function of the store take a `tenantID` type of its own, not a `string`, and open the transaction there, with `SELECT set_config('app.tenant', $1, true)` as its first statement when row level security is in use. With `sqlc`, a check in CI that every query on those tables names the column.

## How to prove it
kind: check
when: test, tenant, isolation, security, seed
- All the tests start with two customers with similar data: same names, same numbers of invoice. With one customer only no test can find this fault.
- For each entrance: with the session of A ask for list, detail, search, count, export, change, deletion on data of B. Nothing of B comes out, nothing changes.
- With no customer in the context: an error or zero rows, for the web, for the job, for the script.
- Connection from the pool: a request of A, then one of B on a pool of one connection; then one without context.
- Save a row of A with the `projectId` of B: refused by the database as well.
- A test on the catalogue: every table with `tenant_id` has row level security active and forced, and at least one policy (`pg_class.relrowsecurity`, `relforcerowsecurity`, `pg_policies`).
- Ask twice for the same thing with two customers to find caches without the customer in the key.

## What looks like it and is not
kind: not
- Tables common to all: countries, currencies, plans, catalogue. They should be in a list, so that the check on the catalogue knows them.
- A query without the column when row level security is active for the role in use. Check the role, then leave it.
- One installation for each customer, with its own database: here look at the settings and at the shared storage, not at the queries.
