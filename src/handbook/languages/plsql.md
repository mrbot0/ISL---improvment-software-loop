---
title: PL/SQL
about: Oracle packages, triggers and jobs that work in bulk, keep the first cause of an error and leave the transaction to the caller.
language: plsql
checked: 2026-12
versions: 26ai (it takes the place of 23ai) and 19c are the long term releases. BOOLEAN in tables, SELECT without FROM and IF NOT EXISTS are of 23ai+; ask v$version before using them.
---
PL/SQL runs inside the database: its speed depends on how rarely it passes between SQL and PL/SQL, and its safety on whose rights it runs with.
The two commonest faults are an exception handler that hides everything and a loop that does row by row what one statement would do.

## How a package is written
kind: idiom
when: PACKAGE, PACKAGE BODY, PROCEDURE, FUNCTION, %TYPE, %ROWTYPE, SELECT INTO, constant
- Code in packages, not in loose procedures: the specification is the contract, and when only the body changes who depends on it stays valid.
- Types from the table: `v_email customers.email%TYPE`, `r orders%ROWTYPE`. A fixed `VARCHAR2(50)` breaks the day the column grows.
- Prefix parameters and variables (`p_id`, `l_total`): in SQL the column wins over the variable, and `DELETE FROM t WHERE id = id` deletes everything. Or qualify: `WHERE t.id = remove_order.id`.
- Call with names: `save_order(p_id => 5, p_note => NULL)`, so that a new parameter does not shift the others. New parameters go at the end, with a `DEFAULT`.
- If one SQL statement does it, write the statement: `INSERT … SELECT`, `UPDATE`, `MERGE`, analytic functions, before any loop.
- Do not ask `COUNT(*)` before reading: read, and handle `NO_DATA_FOUND`. Between the two questions the data changes.

## Exceptions
kind: errors
when: EXCEPTION, WHEN OTHERS, RAISE, RAISE_APPLICATION_ERROR, SQLERRM, SQLCODE, NO_DATA_FOUND, TOO_MANY_ROWS, EXCEPTION_INIT, SQL%ROWCOUNT, FORMAT_ERROR_BACKTRACE
- `WHEN OTHERS THEN NULL` hides also a full tablespace and a deadlock. `WHEN OTHERS` always ends with `RAISE`, and stands only at the outer edge, where it writes the log.
- Log `DBMS_UTILITY.FORMAT_ERROR_STACK` and `FORMAT_ERROR_BACKTRACE`: `SQLERRM` has no line number.
- `RAISE_APPLICATION_ERROR(-20010, 'Order ' || p_id || ' is closed', TRUE)`: numbers from -20999 to -20000, and `TRUE` keeps the errors before it.
- Give a name to the errors you expect: `e_busy EXCEPTION; PRAGMA EXCEPTION_INIT(e_busy, -54);`.
- `SELECT … INTO` raises for no row and for two. In a function called from SQL, a `NO_DATA_FOUND` nobody handles becomes a NULL in silence.
- `UPDATE` and `DELETE` of no row raise nothing: test `SQL%ROWCOUNT` right after, before any other statement.
- An error in the `DECLARE` part is not caught by the `EXCEPTION` of the same block: give values that can fail after `BEGIN`.
- An `EXCEPTION` block does not undo what the block did before it: `SAVEPOINT` at the start and `ROLLBACK TO` in the handler, if half the work must not remain.

## Rows in bulk
kind: performance
when: BULK COLLECT, FORALL, LIMIT, SAVE EXCEPTIONS, CURSOR, FETCH, LOOP, PRAGMA UDF, analytic
```sql
OPEN c;
LOOP
  FETCH c BULK COLLECT INTO l_rows LIMIT 1000;
  EXIT WHEN l_rows.COUNT = 0;
  FORALL i IN 1 .. l_rows.COUNT SAVE EXCEPTIONS
    UPDATE stock SET qty = qty - l_rows(i).qty WHERE item_id = l_rows(i).item_id;
END LOOP;
CLOSE c;
```
- `EXIT WHEN c%NOTFOUND` right after the `FETCH` loses the last, incomplete block: leave on `COUNT = 0`, or at the end of the loop.
- `BULK COLLECT` without `LIMIT` takes the whole result into the memory of the session.
- `SAVE EXCEPTIONS` goes on and raises ORA-24381 at the end: go through `SQL%BULK_EXCEPTIONS`, otherwise the rows refused are unknown.
- A PL/SQL function in a `SELECT` or `WHERE` is called for each row. Put the expression in the SQL; if it must stay, `PRAGMA UDF` (12c+), or `(SELECT f(x) FROM dual)`, which keeps the results.

## Transactions, locks, triggers
kind: concurrency
when: COMMIT, ROLLBACK, AUTONOMOUS_TRANSACTION, TRIGGER, FOR UPDATE, NOWAIT, SKIP LOCKED, COMPOUND TRIGGER, FOR EACH ROW, ORA-04091, ORA-01555, DBMS_SCHEDULER
- No `COMMIT` or `ROLLBACK` in a procedure that others call: only the caller knows when the work is complete.
- `PRAGMA AUTONOMOUS_TRANSACTION` is for the log and little else: it does not see what the caller has not committed, and can wait forever for a lock of its own caller.
- `COMMIT` inside a loop over an open cursor leads to ORA-01555, and to half the work after a failure. For long jobs: blocks by key, each with its commit, able to start again.
- `FOR UPDATE WAIT 5` or `NOWAIT`, not without a limit. Queue: `FOR UPDATE SKIP LOCKED`, without `ROWNUM` in the same query: it would count also the rows skipped.
- A row trigger cannot read its own table (ORA-04091): collect in a compound trigger and check in `AFTER STATEMENT`. Such a check does not see the rows of other sessions: a rule among rows needs a constraint or a lock.
- A trigger may run twice for one statement when Oracle starts it again: nothing in it that cannot be undone, such as a mail. Put a row in a table, or `DBMS_SCHEDULER`, and act after the commit.

## Text, numbers, dates
kind: data
when: VARCHAR2, NUMBER, DATE, TIMESTAMP, TO_DATE, TO_CHAR, TRUNC(, SYSDATE, NLS, CLOB, NVL, PLS_INTEGER, BOOLEAN
- `''` is NULL: `IF p_name = ''` is never true, and `LENGTH('')` is NULL. `IF` with a NULL condition goes to the `ELSE`.
- `TO_DATE(x, 'YYYY-MM-DD')` and `TO_CHAR(d, …)` always with a format: without it the result depends on the `NLS_DATE_FORMAT` of who is connected. The same for `TO_NUMBER('1,5')`.
- `DATE` has hours, minutes and seconds, and `SYSDATE` is the clock of the server. One day: `d >= p_day AND d < p_day + 1`; `TRUNC(d) = p_day` does not use the index on `d`.
- `VARCHAR2` is 4000 bytes in tables (32767 with `MAX_STRING_SIZE = EXTENDED`) and 32767 in PL/SQL. Declare `VARCHAR2(50 CHAR)`: an accent takes two bytes.
- Money in `NUMBER(19, 4)`. `PLS_INTEGER` for counters: past 2147483647 it raises ORA-01426.
- A number kept in a `VARCHAR2` and compared to a number is converted row by row: no index, and an ORA-01722 on the first dirty row.

## Dynamic SQL and rights
kind: security
when: EXECUTE IMMEDIATE, DBMS_SQL, DBMS_ASSERT, AUTHID, CURRENT_USER, GRANT, ACCESSIBLE BY, OPEN FOR, UTL_FILE, UTL_HTTP
- Values with `USING`: `EXECUTE IMMEDIATE 'DELETE FROM t WHERE id = :1' USING p_id`. Joined dates are a hole too: they become text through the format of the session, which the user can change.
- Names of tables and columns from a fixed list, or `DBMS_ASSERT.SIMPLE_SQL_NAME` and `SQL_OBJECT_NAME`. `ENQUOTE_NAME` puts quotes; `ENQUOTE_LITERAL` is not a reason to avoid `USING`.
- A package runs with the rights of its owner unless it says `AUTHID CURRENT_USER`. A procedure of a powerful schema that runs text it is given makes everybody powerful.
- With the rights of the owner, privileges that came through a role do not count: “works in SQL*Plus, ORA-00942 in the package” wants a direct grant.
- Never `GRANT EXECUTE … TO PUBLIC`; `ACCESSIBLE BY (PACKAGE x)` (12c+) for inner packages.

## Cursors and state of the session
kind: resources
when: SYS_REFCURSOR, OPEN, CLOSE, %ISOPEN, ORA-01000, ORA-04068, package variable, SERIALLY_REUSABLE
- `FOR r IN (SELECT …) LOOP` opens, reads 100 rows at a time and closes by itself. An explicit cursor must be closed also in the handler: `IF c%ISOPEN THEN CLOSE c; END IF;`.
- A `SYS_REFCURSOR` given to a program is closed by the program: if it forgets, ORA-01000.
- Package variables live as long as the session. With a pool, the next user finds those of the one before: no customer and no right kept there without setting it at every request.
- Compiling a package with variables gives ORA-04068 to the open sessions, once.

## Releases and tests
kind: testing
when: utPLSQL, SHOW ERRORS, USER_ERRORS, WHENEVER SQLERROR, PLSQL_WARNINGS, INVALID, SET DEFINE OFF, sqlplus, sqlcl
- `CREATE OR REPLACE` with an error creates it invalid and the script goes on: after each release look in `USER_ERRORS` and `USER_OBJECTS WHERE status = 'INVALID'`.
- Scripts begin with `WHENEVER SQLERROR EXIT FAILURE ROLLBACK` and `SET DEFINE OFF`: otherwise an `&` in a text asks a question. A block ends with `/` alone on its line.
- `ALTER SESSION SET PLSQL_WARNINGS = 'ENABLE:ALL'` shows code never reached and `WHEN OTHERS` without `RAISE` (PLW-06009).
- Tests with utPLSQL: `--%suite`, `--%test`, `ut.expect(x).to_equal(y)`, `--%throws(-20010)`. It rolls back after each test: code that commits spoils the others.

## Where people go wrong
kind: pitfalls
- A nested table never initialised gives ORA-06531: `l := t_ids()`. A table with holes read `FOR i IN 1 .. t.COUNT` gives `NO_DATA_FOUND`: go with `FIRST` and `NEXT`.
- `FOR i IN t.FIRST .. t.LAST` on an empty table raises ORA-06502, because both are NULL. `1 .. t.COUNT` does not.
- `CASE` as a statement without `ELSE` raises ORA-06592; as an expression it gives NULL.
- `ROWNUM` is given before `ORDER BY`: `ORDER BY d FETCH FIRST 10 ROWS ONLY` (12c+).
