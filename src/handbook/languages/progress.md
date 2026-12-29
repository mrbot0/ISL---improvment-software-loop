---
title: Progress OpenEdge (ABL)
about: ABL with short transactions, records read without locks and errors that are thrown and not lost.
language: progress
checked: 2026-12
versions: 12.8 is the long term release of the 12 line; many sites are still on 11.7 or before. BLOCK-LEVEL ON ERROR UNDO, THROW needs 11.3. Ask with PROVERSION.
---
In ABL the database is part of the language: a block may open a transaction without saying so, and a record read without a word about locks
is locked. Errors by default undo a block and go on. Most faults are transactions too long, locks nobody asked for, and errors nobody saw.

## How it is written
kind: idiom
when: DEFINE VARIABLE, NO-UNDO, PROCEDURE, CLASS, METHOD, FOR EACH, FIND, DEFINE TEMP-TABLE, SHARED, FUNCTION
```progress
BLOCK-LEVEL ON ERROR UNDO, THROW.
DEFINE BUFFER bOrder FOR Order.
FOR EACH bOrder NO-LOCK
    WHERE bOrder.CustNum = 10 AND bOrder.OrderStatus = "Open":
    DISPLAY bOrder.OrderNum.
END.
```
- `NO-UNDO` on every variable, parameter and temp-table: without it each change is also written for a possible undo.
- A named buffer in every procedure: the default one of the table is shared by all the internal procedures, and one moves the record of the other.
- Classes with typed parameters for new code; no `SHARED` variables, no logic in include files with arguments.
- Whole names of fields and keywords: a shortened one may mean something else the day a field is added.
- Datasets and temp-tables pass `BY-REFERENCE`, otherwise they are copied.

## Records, locks, transactions
kind: concurrency
when: EXCLUSIVE-LOCK, SHARE-LOCK, NO-LOCK, NO-WAIT, LOCKED, TRANSACTION, FIND CURRENT, RELEASE, ASSIGN, CREATE, AVAILABLE
- Always write the lock. `FIND` and `FOR EACH` with nothing take a `SHARE-LOCK`: two users who then want to write wait for each other.
- Read `NO-LOCK`; to write, a small block:
```progress
DO TRANSACTION:
    FIND bOrder EXCLUSIVE-LOCK WHERE bOrder.OrderNum = iNum NO-WAIT NO-ERROR.
    IF LOCKED bOrder THEN UNDO, THROW NEW Progress.Lang.AppError("Order in use", 1).
    IF NOT AVAILABLE bOrder THEN UNDO, THROW NEW Progress.Lang.AppError("No such order", 2).
    ASSIGN bOrder.OrderStatus = "Closed".
END.
```
- A transaction begins at the outermost block that writes: a `FOR EACH … EXCLUSIVE-LOCK` around the whole job keeps thousands of locks (`-L`). `COMPILE … LISTING` shows where it begins.
- After the end of the transaction an exclusive lock becomes a share lock while the buffer is still in use: `RELEASE bOrder`, or a buffer of a procedure that ends.
- No question to the user inside a transaction. Before writing, `FIND CURRENT bOrder EXCLUSIVE-LOCK` and test `CURRENT-CHANGED`.

## Errors
kind: errors
when: NO-ERROR, ERROR-STATUS, CATCH, THROW, UNDO, RETURN ERROR, FINALLY, ON ERROR, AppError, SysError
- Without `BLOCK-LEVEL ON ERROR UNDO, THROW.` (or `ROUTINE-LEVEL`) an error in a block undoes it, writes a message and goes on with the next turn.
- After `NO-ERROR` test at once: `ERROR-STATUS:ERROR` for statements, `AVAILABLE` for `FIND`. `ERROR-STATUS:NUM-MESSAGES > 0` with `ERROR` false is a warning, or a method that failed.
- `CATCH e AS Progress.Lang.Error:` at the end of the block; write `e:GetMessage(1)` and `e:CallStack` (session with `-errorstack`).
- `RETURN ERROR` reaches only a caller that looks: `RUN x NO-ERROR` with no test loses it.

## Finding rows
kind: performance
when: WHERE, USE-INDEX, MATCHES, BEGINS, CAN-FIND, WHOLE-INDEX, XREF, FIELDS, QUERY-PREPARE
- `COMPILE x.p XREF x.xrf` and look for `WHOLE-INDEX`: that query reads the whole table.
- `BEGINS` uses the index, `MATCHES` never. A function on a field, `YEAR(d) = 2026`, neither: a range of dates.
- The first fields of the index are compared with `=`. `OR` and `NOT` often cost the index: two queries.
- `CAN-FIND(FIRST x WHERE …)` to know whether it exists. `FIND` without `FIRST` when it has to be unique: with two rows it fails, and says so.

## Unknown value, numbers, dates
kind: data
when: = ?, UNKNOWN, DECIMAL, INTEGER, INT64, DATE, DATETIME-TZ, STRING(, SUBSTRING, SESSION:DATE-FORMAT, NUMERIC-FORMAT, ROUND
- `?` spreads: `"a" + ?` is `?`, and the whole text disappears without an error. `IF x > ?` is not true. Test `x = ?` first.
- `12/31/2026` is always month, day, year; `DATE("31/12/2026")` follows `-d`: `DATE(12, 31, 2026)`.
- `DECIMAL("1,5")` depends on `-E` and `SESSION:NUMERIC-FORMAT`: for files set it, and put it back.
- `INTEGER(x)` rounds, `TRUNCATE(x, 0)` cuts. `INT64` for numbers above 2147483647.

## Objects in memory
kind: resources
when: CREATE QUERY, CREATE BUFFER, CREATE TEMP-TABLE, DELETE OBJECT, HANDLE, PASOE, MEMPTR, PERSISTENT, SESSION
- Every dynamic object (`CREATE QUERY`, `CREATE BUFFER`, persistent procedures) wants its `DELETE OBJECT h NO-ERROR`, and a `MEMPTR` its `SET-SIZE(m) = 0`, in `FINALLY`. On an application server they pile up until the agent has no memory left.
- In PASOE a session serves many clients: no data of one in global variables, static members or temp-tables left full.

## Security
kind: security
when: QUERY-PREPARE, QUOTER, OS-COMMAND, RUN VALUE, DYNAMIC-NEW, INPUT THROUGH, ENCODE, _User, PROPATH, CAN-DO
- `QUERY-PREPARE("… WHERE name = " + QUOTER(c))`: without `QUOTER` who writes the value writes the query. Names of tables and fields only from a list.
- `RUN VALUE(x)`, `DYNAMIC-NEW`, `OS-COMMAND VALUE(x)` never with a value from outside.
- `ENCODE` is no protection for passwords: `GENERATE-PBE-KEY` with a salt, or the identity server.
- What the screen hides is not refused: the service checks user and customer.

## Where people go wrong
kind: pitfalls
- `=` between texts ignores capital letters unless the field is `CASE-SENSITIVE`.
- `FIND FIRST` hides the fact that there are two.
- `LEAVE` and `NEXT` go to the nearest loop, `UNDO` to the nearest block that can undo: use labels.
- Tests with ABLUnit; changes of tables in `.df` files in git, and all that uses the table is compiled again.
