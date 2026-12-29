---
title: Hardening databases
about: What the account of the program may do, row level security that really holds, functions with the rights of the owner, network, logs, backups.
group: platform
cwe: 250, 269, 732, 306, 1188, 863
owasp: A01:2025, A02:2025
checked: 2026-12
---
Sooner or later a query goes wrong. What it can do then is decided here: whether the account can read all the tables, write
files on the server, drop the schema, or only touch the rows of its customer.

## What goes wrong
kind: danger
- The program uses the owner of the tables or the administrator: every hole in a query is a hole in everything, commands on the server included.
- A database reachable from the internet with a weak password, or none (Redis, MongoDB, Elasticsearch), is emptied within hours.
- Row level security is written and does not work: the owner of the table passes over it, or the connection taken from the pool still has the customer of the request before.
- A function that runs with the rights of its owner, and can be called by all, lends those rights.
- Backups and logs of the statements have the same data with fewer protections.
- Severity: critical for a database open to the internet and for the isolation between customers that does not hold; high for a program with the rights of administrator; medium for missing limits.

## How to recognise it in the code
kind: signs
when: GRANT ALL, SUPERUSER, BYPASSRLS, CREATE ROLE, CREATE USER, ALTER ROLE, IDENTIFIED BY, SECURITY DEFINER, search_path, ROW LEVEL SECURITY, CREATE POLICY, current_setting, set_config, TO PUBLIC, pg_hba, listen_addresses, xp_cmdshell, TRUSTWORTHY, EXECUTE AS, secure_file_priv, local_infile, bindIp, requirepass, protected-mode, log_statement, postgres://postgres
- Connection string with `postgres`, `root`, `sa`, `SYSTEM`; the same account for program, migrations, reports and persons.
- `GRANT ALL`, `GRANT … TO PUBLIC`, `'app'@'%'`, `db_owner`, `WITH GRANT OPTION`.
- `pg_hba.conf` with `trust`, `0.0.0.0/0`, `md5`, `host` without TLS; port published by a compose file.
- `ENABLE ROW LEVEL SECURITY` without `FORCE` when the program is the owner; a policy with `USING (true)`; a policy only for `SELECT`; a new table without policies.
- `SET app.tenant = …` without `LOCAL` with a pool of connections.
- `SECURITY DEFINER` without its own `search_path`, or with `EXECUTE` left to everybody, which is the default in PostgreSQL.
- Views over protected tables without `security_invoker`: they read with the rights of who created them.
- No limit on time and on connections; `log_statement = 'all'` with personal data inside.

## Accounts and network
kind: safe
when: role, grant, user, privilege, connection, migration, readonly, password, tls, network, timeout, audit, backup
- Four accounts: owner (never signs in), migrations (creates and changes, only from the pipeline), program (reads and writes rows), reading for reports. Persons with their own name and an end.
- The program has no `CREATE`, `DROP`, `TRUNCATE`, `FILE`; no `DELETE` on what must not disappear, no `UPDATE` on the register of operations.
- Default rights for future tables, otherwise the next migration breaks the program and somebody answers with `GRANT ALL`.
- A private network, no public address. TLS required by the server, `verify-full` in the client. Passwords with SCRAM: in PostgreSQL MD5 is deprecated since 18, and in 19 it warns.
- Passwords from the manager, changed by a job with two accounts that take turns; better the identity of the cloud with tokens of a few minutes.
- Limits for each account: time of a statement, of an open transaction, number of connections.
- Extensions and languages that reach the system (`plpython3u`, `file_fdw`, `dblink`, `xp_cmdshell`) off if they are not needed.
- Audit (`pgaudit` or that of the service) of permissions, of schema and of tables with personal data, sent where the administrator cannot erase it.
- Backups encrypted, in another account, restored for a trial every month.

### for: sql
```sql
CREATE ROLE app LOGIN; REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA app TO app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA app TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA app GRANT SELECT, INSERT, UPDATE ON TABLES TO app;
ALTER ROLE app SET statement_timeout = '15s'; ALTER ROLE app SET idle_in_transaction_session_timeout = '30s';
```
PostgreSQL; before 15 everybody could create in the schema `public`, and databases upgraded from there still have it. MySQL: `REQUIRE SSL`, `local_infile=OFF`, `secure_file_priv` set, no `FILE`, `caching_sha2_password`.

### for: tsql
Role made for the program with `EXECUTE` on the schema of the procedures, not `db_owner`; `sa` disabled; `xp_cmdshell` off; `TRUSTWORTHY OFF`; `Encrypt=Strict` or `True` with a good certificate. `EXECUTE AS OWNER` only in signed or very small procedures.

### for: plsql
`AUTHID CURRENT_USER` unless the rights of the owner are wanted; no `… ANY …` privileges to the program; `REVOKE EXECUTE ON UTL_FILE, UTL_HTTP FROM PUBLIC`, one package at a time, after having looked at who uses them.

## Rows of each customer
kind: safe
when: tenant, tenant_id, policy, rls, row level security, current_setting, SECURITY DEFINER, search_path, view, security_invoker, pool
- Row level security is the second wall: the filter in the query stays. Three conditions: the program is not the owner and has no `BYPASSRLS`, or there is `FORCE`; the customer is set for the transaction only; reading and writing are both covered (`USING` and `WITH CHECK`).
- When the customer is not set, no row: `current_setting('app.tenant', true)` gives null or an empty text. Never a default customer.
- With a pool that shares connections by transaction (PgBouncer) use `set_config(…, true)` inside the transaction, at the beginning of each one.
- An index on the column of the customer, first in the composed ones; the policy must not call slow functions for each row.
- Functions with the rights of the owner: small, `search_path` fixed, names with their schema, no dynamic SQL, `EXECUTE` taken from all and given to one. They check by themselves who calls.
- Unique constraints include the customer: otherwise the error of a duplicate tells what another has.

### for: sql
```sql
ALTER TABLE app.orders ENABLE ROW LEVEL SECURITY; ALTER TABLE app.orders FORCE ROW LEVEL SECURITY;
CREATE POLICY own ON app.orders USING (tenant_id = nullif(current_setting('app.tenant', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant', true), '')::uuid);
-- in each transaction: SELECT set_config('app.tenant', $1, true);
CREATE FUNCTION app.close_order(o uuid) RETURNS void LANGUAGE sql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$ UPDATE app.orders SET state = 'closed' WHERE id = o $$;
REVOKE EXECUTE ON FUNCTION app.close_order(uuid) FROM PUBLIC; -- with FORCE the policy holds inside it too
CREATE VIEW app.open_orders WITH (security_invoker = true) AS SELECT * FROM app.orders WHERE state = 'open'; -- 15+
```

## How to prove it
kind: check
when: test, rls, tenant, permission, grant
- The tests connect with the account of the program, not with the owner: with the owner row level security seems to work, or seems not to exist, for the wrong reasons.
- Two customers: as A read, change, delete, insert with the number of B: zero rows or error. Without setting the customer: zero rows.
- On the same connection a transaction of A, then one that sets nothing: zero rows. This finds the `SET` without `LOCAL`.
- A query on the catalogue in the pipeline: tables with `tenant_id` and with `relrowsecurity` or `relforcerowsecurity` false; functions with `prosecdef` and without `search_path` in `proconfig`. The list must be empty.
- With the account of the program: `CREATE TABLE`, `DROP TABLE`, `COPY … TO PROGRAM`, `SELECT` on the table of another schema: all refused.
- From a machine outside the network: the port does not answer. Without TLS: refused.

## What looks like it and is not
kind: not
- `trust` or `postgres/postgres` in the container of the tests, not published outside of it.
- `SECURITY DEFINER` with a fixed `search_path` and `EXECUTE` for one role only: it is the way to give one small right.
- `TO PUBLIC` in a policy: it says to which roles the policy applies, and it is the condition that counts.
- An application with one single customer without row level security.
