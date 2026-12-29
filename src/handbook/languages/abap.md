---
title: ABAP
about: ABAP that reads the database once, checks sy-subrc and authorisations, and stays ready for S/4HANA and ABAP Cloud.
language: abap
checked: 2026-12
versions: S/4HANA 2025 is the newest on site; ECC 6.0 stops at 7.50. Inline declarations and constructor expressions need 7.40. Look at SAP_BASIS in the system status and at the ABAP language version of the object before using anything new.
---
ABAP lives inside SAP: the data is shared by the whole company, a statement that fails usually only sets `sy-subrc`, and a missing
authorisation check is seen by nobody. The database is HANA today: it is fast with one big question and slow with a thousand small ones.

## How it is written today
kind: idiom
when: DATA(, FIELD-SYMBOL, VALUE #, COND #, NEW, FORM, PERFORM, MOVE, READ TABLE, line_exists, CONCATENATE, METHOD
```abap
LOOP AT orders ASSIGNING FIELD-SYMBOL(<order>) WHERE status = 'A'.
  <order>-name = VALUE #( customers[ id = <order>-customer ]-name OPTIONAL ).
ENDLOOP.
DATA(text) = |Order { order_id ALPHA = OUT }: { amount CURRENCY = waers }|.
```
- Classes and methods; `FORM` is obsolete, function modules only for RFC and update tasks. Parameters `IMPORTING` and `RETURNING`, no global variables, no tables with a header line.
- `itab[ key = x ]` raises `cx_sy_itab_line_not_found` when there is no row: `OPTIONAL` or `DEFAULT` inside `VALUE`, or `line_exists( )` first.
- `ASSIGNING FIELD-SYMBOL` to change rows in place: with `INTO wa` a copy changes and the table does not, without `MODIFY`.
- Customer objects begin with `Z` or `Y`, or the namespace. Standard code is never modified: BAdI, enhancement point, released API.
- ABAP Cloud: only released objects (state C1), `cl_abap_context_info=>get_system_date( )` in place of `sy-datum`, CDS views in place of the tables, RAP in place of dynpro. New work follows it where the system allows.

## SELECT
kind: performance
when: SELECT, FOR ALL ENTRIES, SELECT SINGLE, INTO TABLE, UP TO, ENDSELECT, JOIN, ORDER BY PRIMARY KEY, CDS, sy-dbcnt
- No `SELECT` inside a `LOOP`, in called methods either: a join, a CDS view, or `FOR ALL ENTRIES`.
- `FOR ALL ENTRIES` with an empty table reads everything: `IF keys IS NOT INITIAL` before it. It also removes equal rows: take the whole key among the fields, or amounts disappear.
- Name the fields, `SELECT id, amount`, never `*`: on HANA each column has its cost.
- Without `ORDER BY` HANA returns rows in any order. Old code that did `READ … BINARY SEARCH` or `DELETE ADJACENT DUPLICATES` right after counted on the key: add `ORDER BY PRIMARY KEY` or `SORT`.
- `SELECT SINGLE` without the full key takes any one row. To ask whether it exists: `SELECT SINGLE @abap_true … INTO @DATA(exists)`.
- Sums and groups in SQL: `SUM( amount ) … GROUP BY`. New syntax with `@` and commas.
- `sy-subrc` after each `SELECT`: 4 is no row, and the target keeps its old content with `INTO wa`.
- Measure with ST05 (repeated queries) and SAT; ATC with the variant for S/4HANA finds the statements to change.

## Internal tables
kind: data
when: HASHED TABLE, SORTED TABLE, STANDARD TABLE, BINARY SEARCH, SORT, DELETE ADJACENT, COLLECT, TYPE P, CURR, CUKY, NUMC, sy-datum
- Many reads by key: `HASHED` (whole key) or `SORTED` (beginning of the key), or a secondary key. A `LOOP … WHERE` in a loop on a standard table is quadratic.
- `DELETE ADJACENT DUPLICATES` sees only neighbours: `SORT` by the same fields first. `SORT` alone does not keep the order of equal rows: `STABLE`.
- Amounts are `TYPE p LENGTH 13 DECIMALS 2` or the data element, never `f`. With a target of type `i` also the steps in between are rounded: `1 / 3 * 3` gives 0. `DIV` for the whole part.
- A field `CURR` is worth nothing without its currency: the yen has no decimals and is stored as if it had two. Convert with the standard functions, show with `CURRENCY =`.
- Keys with zeros in front: `|{ id ALPHA = IN }|` for what comes from people and files. The material number is 40 long in S/4HANA: no `c LENGTH 18`.
- An empty date is `'00000000'`, which other systems refuse. `sy-datum` is of the server, `sy-datlo` of the user; instants in `utclong` or UTC time stamps.

## Errors
kind: errors
when: sy-subrc, TRY, CATCH, cx_root, RAISE EXCEPTION, EXCEPTIONS, MESSAGE, BAPI, BAPI_TRANSACTION_COMMIT, sy-msgid, dump
- `sy-subrc` is overwritten by nearly every statement: read it on the next line, always. A `CALL FUNCTION` without `EXCEPTIONS … OTHERS = 1` dumps, with it and without a check hides.
- A BAPI raises nothing: look in `RETURN` for rows of type `E` or `A`, then `BAPI_TRANSACTION_COMMIT` with `wait = abap_true`, or `BAPI_TRANSACTION_ROLLBACK`. Without the first nothing is saved.
- Exceptions of your own from `cx_static_check`, with `previous = error`, so that the first cause remains. Not `CATCH cx_root` with nothing inside.
- RFC: `EXCEPTIONS system_failure = 1 MESSAGE msg communication_failure = 2 MESSAGE msg`.
- `MESSAGE … TYPE 'E'` ends a job in the background; in a method called by a service it breaks the call. Raise an exception, and let the outer edge show the message.
- In a loop over documents one that fails goes in the log (`BAL_LOG_CREATE`, `cl_bali_log`) and the others go on, each with its own commit.

## Transactions and locks
kind: concurrency
when: COMMIT WORK, ROLLBACK WORK, ENQUEUE, DEQUEUE, IN UPDATE TASK, UPDATE, WAIT UP TO, OPEN CURSOR, STARTING NEW TASK, BAdI, RAP
- No `COMMIT WORK` in a BAdI, a user exit, a method that others call or a RAP behaviour: it closes half of somebody else's work.
- The database commits also by itself: at every change of screen, at an RFC, at `WAIT UP TO`. What must be together goes in one step, or in function modules `IN UPDATE TASK`.
- Before reading what you will change, `ENQUEUE_E…` of the lock object, and check `sy-subrc`: a lock is an agreement, who does not ask does not see it. Read after the lock, not before.
- Locks with `_SCOPE = 2` go with the commit; the others want `DEQUEUE`.
- No `UPDATE`, `INSERT`, `DELETE` on standard tables: BAPI, or the released API. Change documents and checks would be skipped.
- Big jobs: blocks (`PACKAGE SIZE`), commit for each, able to start again; the cursor `WITH HOLD`, or the commit closes it.
- Parallel with `CALL FUNCTION … STARTING NEW TASK`, with a limit on the group of servers and a check of `RESOURCE_FAILURE`.

## Security
kind: security
when: AUTHORITY-CHECK, CALL TRANSACTION, SUBMIT, EXEC SQL, ADBC, cl_abap_dyn_prg, OPEN DATASET, GENERATE SUBROUTINE POOL, RFC, sy-uname, CLIENT SPECIFIED
```abap
AUTHORITY-CHECK OBJECT 'M_BEST_EKO'
  ID 'ACTVT' FIELD '03' ID 'EKORG' FIELD ekorg.
IF sy-subrc <> 0.
  RAISE EXCEPTION NEW zcx_not_allowed( ekorg = ekorg ).
ENDIF.
```
- `SELECT` checks nothing. Each report, RFC module and service checks by itself, on the values that are read, and the statement without the `IF` does nothing.
- `CALL TRANSACTION … WITH AUTHORITY-CHECK` (7.40+): without the addition the start is not checked. In CDS: `@AccessControl.authorizationCheck: #CHECK` and a DCL role.
- Every remote-enabled function module can be called from outside by who has `S_RFC`: check inside, and do not enable without need.
- `WHERE (condition)` made of text is an injection: `cl_abap_dyn_prg=>quote( )`, `check_whitelist_str( )`, `check_column_name( )`, or fixed conditions with `@variables`.
- No `IF sy-uname = 'SMITH'`, no passwords, no fixed client. `CLIENT SPECIFIED` reads the data of others.
- Files on the server: logical names and `FILE_VALIDATE_NAME`. No `GENERATE SUBROUTINE POOL` or `INSERT REPORT` with outside text.

## Tests and transports
kind: testing
when: FOR TESTING, cl_abap_unit_assert, RISK LEVEL, cl_osql_test_environment, cl_abap_testdouble, ATC, abapGit, transport, SE80, ADT
- Test classes inside the object, `FOR TESTING RISK LEVEL HARMLESS DURATION SHORT`, with `cl_abap_unit_assert=>assert_equals( act = … exp = … )`.
- The database is replaced by `cl_osql_test_environment=>create( … )` or `cl_cds_test_environment`: no test counts on the data of the client.
- Dependencies come in the constructor as interfaces, with `cl_abap_testdouble`; in old code `TEST-SEAM` opens a way.
- ATC without errors of priority 1 and 2 before the transport is released. An exception has a reason and a name.
- What the transport needs goes with it: data elements, texts, customizing, or the import breaks the next system.

## Where people go wrong
kind: pitfalls
- `IF x IS INITIAL` is true also for the number 0.
- `CHECK` outside a loop leaves the method, inside it goes to the next turn: write `IF … RETURN` or `CONTINUE`.
- `MOVE-CORRESPONDING` to a table empties it first; with structures the fields with other names stay as they were.
- `CONCATENATE` and `c` fields lose the spaces at the end: `string` and `|…|`.
- Deleting rows inside a `LOOP` over the same table by index skips some: `DELETE itab WHERE …`.
- Fixed texts in the code are not translated: message classes and text elements.
