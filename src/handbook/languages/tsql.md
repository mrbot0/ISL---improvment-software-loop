---
title: T-SQL
about: SQL Server procedures, triggers and scripts that undo everything on an error, work on many rows and do not block each other.
language: tsql
checked: 2026-12
versions: SQL Server 2025 is the newest; 2016 left support in July 2026. What a database accepts depends on its compatibility level: SELECT compatibility_level FROM sys.databases.
---
T-SQL goes on after many errors, triggers run once for a whole statement and not for each row, and readers wait for writers unless the
database says otherwise. Most faults of a procedure come from one of these three.

## How a procedure is written
kind: idiom
when: CREATE PROCEDURE, ALTER PROCEDURE, SET NOCOUNT, EXEC, OUTPUT, TOP, STRING_AGG, IIF, CROSS APPLY, GO
```sql
CREATE OR ALTER PROCEDURE dbo.TakeStock @ItemId int, @Qty int
AS
BEGIN
  SET NOCOUNT, XACT_ABORT ON;
  UPDATE dbo.Stock SET Qty -= @Qty WHERE ItemId = @ItemId AND Qty >= @Qty;
  IF @@ROWCOUNT = 0 THROW 50010, 'Not enough stock.', 1;
END;
```
- `CREATE OR ALTER` (2016 SP1+) keeps the permissions; `DROP` and `CREATE` lose them. Always the schema in the names: `dbo.Orders`.
- Not `sp_` at the head of a name: SQL Server looks in `master` first.
- End statements with `;`: `THROW`, `WITH` and `MERGE` need it before or after them.
- `STRING_AGG` (2017+), `OFFSET … FETCH`, `TRIM` (2017+), `GENERATE_SERIES` and `GREATEST` (2022+) in place of `FOR XML PATH` and tables of numbers.
- `OUTPUT inserted.Id` or `SCOPE_IDENTITY()` for the new key. `@@IDENTITY` may be the one of a trigger.
- `UPDATE t SET … FROM Orders t JOIN Lines l …` takes any one of the lines when there are more: aggregate them first.

## Errors and transactions
kind: errors
when: TRY, CATCH, THROW, RAISERROR, XACT_ABORT, @@TRANCOUNT, XACT_STATE, BEGIN TRAN, COMMIT, ROLLBACK, @@ERROR, ERROR_MESSAGE
```sql
BEGIN TRY
  BEGIN TRAN;
  -- work
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  THROW;
END CATCH;
```
- `SET XACT_ABORT ON` in every procedure that writes: without it a broken constraint undoes one statement and the rest goes on, and a timeout of the client leaves the transaction open.
- `THROW;` alone passes on the true error. `RAISERROR` changes its number, and with `XACT_ABORT` does not stop the batch.
- Transactions do not nest: an inner `COMMIT` only lowers `@@TRANCOUNT`, a `ROLLBACK` undoes everything up to the first. A procedure called inside another's transaction leaves the `ROLLBACK` to it.
- `@@ROWCOUNT` and `@@ERROR` change at every statement, `IF` and `SET` too: read them right after, together, into variables.
- `TRY` does not catch errors of compilation of its own level, such as a missing table, nor a broken connection.

## Many sessions at once
kind: concurrency
when: NOLOCK, READ UNCOMMITTED, UPDLOCK, HOLDLOCK, READPAST, ROWLOCK, SNAPSHOT, READ_COMMITTED_SNAPSHOT, MERGE, deadlock, 1205, sp_getapplock
- `NOLOCK` does not mean “without waiting” only: it reads rows never committed, reads some twice and skips others. Switch on `READ_COMMITTED_SNAPSHOT` for the database (already so in Azure SQL): readers no longer wait.
- “If it does not exist, insert it”: `INSERT … SELECT … WHERE NOT EXISTS (SELECT 1 FROM t WITH (UPDLOCK, HOLDLOCK) WHERE …)`, or a unique index and errors 2601 and 2627 handled. `MERGE` has the same race: `MERGE t WITH (HOLDLOCK)`.
- With snapshots, reading and then writing on the ground of what was read loses updates: `UPDATE` in one statement, `UPDLOCK` on the read, or a `rowversion` column in the `WHERE`.
- 1205 is a deadlock: the client starts the whole transaction again. Same order of the tables everywhere, short transactions, an index for the `WHERE` of each `UPDATE`.
- Queue: `DELETE TOP (10) FROM q WITH (READPAST, ROWLOCK, UPDLOCK) OUTPUT deleted.*`.
- Around 5000 locks on one table become a lock on the whole table: delete and update in blocks of 1000 to 4000 rows, each with its commit.

## Speed
kind: performance
when: CREATE INDEX, INCLUDE, sys.dm_exec_query_stats, OPTION (RECOMPILE), CURSOR, WHILE, ISNULL(, CONVERT(, #temp, table variable, Query Store, SCHEMABINDING
- Compare columns with values of their own type: an `nvarchar` parameter against a `varchar` column converts the column and reads the whole index. The common case: `AddWithValue` in .NET, which sends `nvarchar`.
- `WHERE ISNULL(State, '') = @s`, `YEAR(D) = 2026`, `@x IS NULL OR Col = @x` do not use the index. For optional filters, `OPTION (RECOMPILE)` or parametrised text.
- The plan made for the first value is used for all: if one customer has a million rows and the others ten, look in Query Store, and use `OPTIMIZE FOR` or `RECOMPILE` on that query only.
- Table variables have no statistics (from level 150 at least the number of rows is known): above some hundreds of rows a `#temp` table with its index.
- Scalar functions run row by row and forbid parallel plans; level 150 can merge the simple ones. Better an inline table function: `RETURNS TABLE AS RETURN (…)`.
- A cursor or a `WHILE` over rows is nearly always one `UPDATE … FROM`. If it must stay: `LOCAL FAST_FORWARD`.
- The clustered key short, growing, unique. A key lookup repeated thousands of times in the plan asks for `INCLUDE`.

## Triggers
kind: pitfalls
when: CREATE TRIGGER, inserted, deleted, AFTER INSERT, INSTEAD OF, UPDATE(, TRIGGER_NESTLEVEL
- A trigger runs once for each statement: `SELECT @id = Id FROM inserted` handles one row and forgets the others. Join to `inserted` and `deleted`.
- It runs also when no row was touched: `IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted) RETURN;` at the top.
- `UPDATE(Col)` says that the column was named, not that it changed: compare `inserted` and `deleted` with `IS DISTINCT FROM` (2022+) or `EXISTS (SELECT i.Col EXCEPT SELECT d.Col)`.
- It is inside the transaction of who wrote: no mail, no calls outside. Put a row in a table and let a job read it.

## Types and dates
kind: data
when: DATETIME, DATETIME2, GETDATE, SYSUTCDATETIME, VARCHAR, NVARCHAR, MONEY, FLOAT, CONVERT, CAST, TRY_CONVERT, BIT, COLLATE, JSON
- `varchar` without a length is 1 character in a declaration and 30 in a `CAST`: what is over is cut in silence. In an `INSERT` it is an error.
- `datetime2(3)` with `SYSUTCDATETIME()`, not `datetime`, which rounds to 3 ms: `'23:59:59.999'` becomes the next day.
- Dates in text: `'20260131'`, or `'2026-01-31T00:00:00'`. `'2026-01-31'` for `datetime` depends on the language of the login.
- `decimal(19, 4)` for money. `money` loses digits when dividing, and `1 / 2` is 0.
- `TRY_CONVERT(int, @s)` gives NULL in place of an error. `ISNUMERIC` says yes to `'.'` and `'$'`.
- `ISNULL(a, b)` takes the type of `a` and cuts `b`; `COALESCE` takes the wider one.
- `N'…'` for text of every language, or the letters become `?`. Comparisons follow the collation and usually ignore capital letters; `=` ignores the spaces at the end.
- Comparing `#temp` with a table of another collation raises: `COLLATE DATABASE_DEFAULT` on its text columns.

## Dynamic SQL and permissions
kind: security
when: sp_executesql, EXEC(, QUOTENAME, EXECUTE AS, xp_cmdshell, OPENROWSET, TRUSTWORTHY, GRANT, db_owner, sysname
```sql
SET @sql = N'SELECT Id FROM dbo.' + QUOTENAME(@table) + N' WHERE CustomerId = @c';
EXEC sys.sp_executesql @sql, N'@c int', @c = @CustomerId;
```
- Never `EXEC('…' + @x)`. `QUOTENAME` for names, after checking them against `sys.objects` or a list; it gives NULL past 128 characters, and then the whole text is NULL.
- Declare names as `sysname` and the text as `nvarchar(max)`: a shorter variable cuts the query, sometimes right before the `WHERE`.
- Dynamic SQL runs with the rights of the caller, not of the procedure. Not `db_owner` for that: sign the procedure with a certificate, or `EXECUTE AS` a user that can do only this.
- The program signs in with `EXECUTE` on a schema, not as `sa` nor as `db_owner`.
- `xp_cmdshell` and `TRUSTWORTHY` stay off.
- Rows of several customers: `CREATE SECURITY POLICY` with `SESSION_CONTEXT`, set at every opening of a connection from the pool with `@read_only = 1`.

## Changes and tests
kind: testing
when: tSQLt, GO, sqlcmd, dacpac, sys.columns, ONLINE = ON, ALTER TABLE, NOCHECK, migration
- `GO` is of the tools, not of the language: drivers refuse it, and an error does not stop the pieces after it. `sqlcmd -b` stops at the first.
- A column added and used in the same piece does not exist yet when it is compiled: separate with `GO`, or put it in `EXEC('…')`.
- `ALTER TABLE … WITH CHECK CHECK CONSTRAINT x` after a load with constraints off: without `WITH CHECK` it stays not trusted (`is_not_trusted`), and the plans ignore it.
- `NOT NULL` with `DEFAULT` on a big table is immediate only in some editions; `CREATE INDEX … WITH (ONLINE = ON)` too. Ask `SERVERPROPERTY('Edition')`.
- tSQLt: `tSQLt.FakeTable` removes the constraints of a table, `AssertEqualsTable` compares it with the expected one. Always a case with more rows, for triggers and joins.
