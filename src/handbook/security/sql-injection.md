---
title: SQL injection
about: Values from outside that become part of a query: how to see it, the safe way in each language, and how to prove it.
group: injection
cwe: 89, 564, 943
owasp: A05:2025
checked: 2026-12
---
The database receives one text. If a value from outside was joined into it, the database cannot tell what the programmer wrote
from what somebody sent. The cure is to send the two separately; cleaning the value is not the cure.

## What goes wrong
kind: danger
- Whoever controls the value reads rows of others, changes or deletes data, signs in without a password, and with some engines and permissions reads files or runs commands on the server.
- An answer that shows nothing is enough: a page that is slower, or different, when a condition is true gives the data one bit at a time.
- Second order: the value is stored correctly today and joined into another query tomorrow, by a report or a nightly job. A value that comes from your own database is not safe for that reason.
- The damage is as large as the permissions of the account. One that only reads three tables cannot drop the fourth.
- Severity: critical when it can be reached without signing in, or when it reads data of other customers. High behind a sign-in. It goes down only if the value cannot be chosen by anybody outside.

## How to recognise it in the code
kind: signs
when: SELECT, INSERT INTO, UPDATE, DELETE FROM, ORDER BY, execute(, executeQuery, createNativeQuery, createQuery, query(, raw(, $queryRawUnsafe, $executeRawUnsafe, sequelize.query, knex.raw, whereRaw, orderByRaw, DB::raw, text(, FromSqlRaw, ExecuteSqlRaw, SqlCommand, Statement, fmt.Sprintf, .extra(, find_by_sql, EXECUTE IMMEDIATE, sp_executesql, mysqli_query, sql.raw
- A query built with `+`, `%`, `.format`, f-strings, template literals, `Sprintf`, `StringBuilder` or `.` in PHP, where one of the pieces is a variable.
- The “raw” door of an ORM with a variable inside the text. Everything else in the project may be parametrised: look for the one report, export or search that is not.
- Places where parameters do not work, and somebody joined by necessity: `ORDER BY`, the direction, names of tables and columns, `LIMIT` in some drivers, `IN (…)` with a list, `INTERVAL`, the language of a full-text search.
- Stored procedures that join strings before `EXECUTE`: the call from the application is parametrised and the hole is inside.
- Follow the value backwards: request, header, cookie, name of a file, message of a queue, content of a file that was imported, column written by a user. If one of them reaches the text, it is a finding.
- An escaping function written by hand, or `replace("'", "''")`: numbers need no quote to be dangerous, and encodings have broken it before.

## The safe way
kind: safe
when: parameter, prepared, bind, placeholder, sanitize, escape, ORDER BY, whitelist, allowlist, IN (
- Parameters of the driver for every value, without exceptions for “it is a number” or “it comes from us”.
- What cannot be a parameter is chosen, not checked: a map from the words a client may send to the names written in the code. Not in the map: refuse.
- Lists: one placeholder for each element, or an array where the engine has one (`= ANY($1)` in PostgreSQL).
- `LIKE`: the parameter protects the query, but `%` and `_` in the value still widen the search. Escape them and say so with `ESCAPE`.
- Then the second wall: an account that can do only what the application needs, no messages of the database in the answers, a limit on rows and on time.

### for: javascript, typescript
```js
await pool.query('SELECT * FROM orders WHERE customer_id = $1 AND state = ANY($2)', [customerId, states]);
const COLUMNS = { date: 'created_at', total: 'total_cents' };
const by = Object.hasOwn(COLUMNS, sort) ? COLUMNS[sort] : 'created_at';
```
Prisma: `$queryRaw` as a tagged template is parametrised, `$queryRawUnsafe` is not, and neither is `$queryRaw` called with a string already joined (`Prisma.raw`). Knex: `whereRaw('a = ?', [v])`. mysql2: `execute`, not `query`, and never an object where a string is expected.

### for: python
```python
cur.execute("SELECT * FROM orders WHERE customer_id = %s", (customer_id,))
session.execute(text("SELECT * FROM orders WHERE id = :id"), {"id": order_id})
```
The second argument is what makes it safe: `execute("… %s" % v)` is the hole, and it looks almost the same. psycopg has `sql.Identifier` for names. Django: `.raw(q, [v])`, and no variables in `.extra()` or `RawSQL`. Keys of a dict expanded with `**` into `filter()` are chosen by who sent the dict.

### for: java, kotlin, scala, groovy
```java
try (var st = con.prepareStatement("SELECT * FROM orders WHERE customer_id = ?")) { st.setLong(1, customerId); }
```
JPA: `createQuery("… where o.owner = :o").setParameter("o", owner)`; JPQL joined with `+` is injectable as well. Spring Data: `@Query` with `:name`, and a `Sort` taken from a request only through known properties. MyBatis: `#{v}` is a parameter, `${v}` is joined text.

### for: csharp, fsharp, vbnet
```csharp
var rows = await db.Orders.FromSql($"SELECT * FROM orders WHERE customer_id = {customerId}").ToListAsync();
```
`FromSql` and `ExecuteSql` turn the interpolation into parameters. `FromSqlRaw` with an interpolated string does not. With `SqlCommand`, `Parameters.Add` with the type and the length.

### for: go
```go
rows, err := db.QueryContext(ctx, "SELECT id FROM orders WHERE customer_id = $1", customerID)
```
`fmt.Sprintf` only to add placeholders or names from a fixed map. GORM: `db.Where("name = ?", name)`; `db.Order(v)`, `db.Select(v)` and `db.First(&u, v)` with a string from outside are injectable.

### for: php
```php
$st = $pdo->prepare('SELECT * FROM orders WHERE customer_id = :id');
$st->execute(['id' => $customerId]);
```
PDO with `ATTR_EMULATE_PREPARES => false` and the character set in the DSN. Laravel: `whereRaw('a = ?', [$v])`; the names of columns given to `orderBy` must not come from the request.

### for: ruby
```ruby
Order.where("customer_id = ? AND total > ?", customer_id, minimum)
```
Injectable with a string from outside: `where("… #{v}")`, `order(v)`, `pluck(v)`, `find_by_sql`, `exists?(v)` when `v` can be a string or an array.

### for: sql, plsql, tsql
In a procedure use static SQL. If it has to be dynamic: `EXECUTE … USING` or `sp_executesql` with its parameters for the values, `quote_ident`, `QUOTENAME`, `DBMS_ASSERT.SIMPLE_SQL_NAME` for the names.

## How to prove it
kind: check
when: test, security, injection
- A test on the real engine, in a container, that sends `' OR '1'='1`, `1; --`, `\`, and a name with an apostrophe such as `O'Brien`. The first must find nothing, the last must be found.
- For sorting and columns: a word outside the list gets a 400 and never reaches the database.
- Look at what the driver sends: with the log of the statements on, the value has to appear among the parameters and not in the text.
- Search the whole project for the raw doors named above, not only the file at hand: the same author usually wrote more than one.
- A rule in the linter or in the static analysis keeps it closed: say which one the project can switch on.
- When you repair, change the query and nothing else, and keep the results equal for normal values: a repair that breaks the search is taken back within a day, with the hole.

## What looks like it and is not
kind: not
- Pieces joined that are all constants of the code, or that come from a map written in the code.
- Placeholders built by counting: `ids.map((_, i) => '$' + (i + 1)).join(',')`, with the values passed apart.
- Tagged templates that build parameters: `sql` of postgres.js, slonik and Drizzle, `$queryRaw` of Prisma, `FromSql` of EF Core.
- Migrations and scripts run by an operator with fixed values. Worth a line, not an alarm.
- A value converted to a number right before, by a function that fails on anything else. It is not exploitable; propose the parameter anyway, as a low point.
