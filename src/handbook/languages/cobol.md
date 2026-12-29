---
title: COBOL
about: COBOL that keeps its decimals, tests every file status and SQLCODE, and can be changed without breaking the programs around it.
language: cobol
checked: 2026-12
versions: IBM Enterprise COBOL for z/OS 6.5 and 6.4 (4.2 and 5 are out of support), GnuCOBOL 3.2, Rocket (Micro Focus) Visual COBOL. The compile options in the listing or on the CBL card decide as much as the version.
---
A COBOL program describes bytes: the same record is read by twenty others, and nobody checks that the bytes are what the picture says.
Faults come from numbers cut without a message, from invalid data in packed fields, from a status nobody tested, from a period too many.

## How the source is written
kind: idiom
when: IDENTIFICATION DIVISION, PROCEDURE DIVISION, PERFORM, END-IF, EVALUATE, GO TO, NEXT SENTENCE, COPY, SECTION, EXIT
- Fixed form: columns 1 to 6 numbers, 7 for `*` and `-`, 8 to 11 area A, 12 to 72 area B. What passes column 72 is ignored without a word: a cut name or a lost point changes the program.
- Close with `END-IF`, `END-PERFORM`, `END-READ`, `END-EXEC`, and one period at the end of the paragraph. A period in the middle closes all the `IF` that are open.
- `CONTINUE` does nothing; `NEXT SENTENCE` jumps after the next period, not after the `END-IF`.
- New logic in paragraphs called with `PERFORM`, `EVALUATE TRUE` in place of `IF` one inside the other, no new `GO TO`. In an old `PERFORM A THRU A-EXIT` never put a paragraph in the middle, and never jump out of it.
- Conditions with names: `88 ORDER-CLOSED VALUE 'C'.` and `SET ORDER-CLOSED TO TRUE`.
- Layouts used by more programs are in a copybook. A changed copybook wants all the programs that include it to be compiled: find them before.
- `GOBACK`, not `STOP RUN`, which ends also the program that called.

## Numbers and moves
kind: types
when: PIC, COMP-3, PACKED-DECIMAL, COMP, COMP-5, BINARY, MOVE, COMPUTE, ROUNDED, ON SIZE ERROR, REDEFINES, INITIALIZE, S9(, V99
- Money: `PIC S9(13)V99 COMP-3`. Bytes are (digits + 1) / 2 rounded up: with an odd number of digits none is wasted and an extra digit cannot hide there. Never `COMP-1` or `COMP-2`.
- A result too long loses its digits on the left, without an error: `ON SIZE ERROR` on every `COMPUTE`, `ADD`, `MULTIPLY` that can grow. A `MOVE` cuts in the same way, and has no `ON SIZE ERROR`.
- Without `ROUNDED` decimals are cut. In `COMPUTE A = B / C * D` the decimals kept in the middle depend on the fields: multiply first and divide last, or go through a field with more decimals. `ARITH(EXTEND)` for more than 18 digits.
- `COMP` with `TRUNC(STD)` holds what the picture says, with `TRUNC(BIN)`, or in `COMP-5`, all the binary value. `TRUNC(OPT)` promises that data always fits: false, and results change.
- `MOVE SPACES` to a group with packed fields inside leaves invalid data: S0C7 at the first sum. `INITIALIZE group`, and `IF WS-AMT IS NUMERIC` on what comes from files.
- A `MOVE` between groups copies bytes and converts nothing: the two layouts must be the same.

## Files
kind: resources
when: SELECT, ASSIGN, FILE STATUS, OPEN, CLOSE, READ, AT END, WRITE, REWRITE, INVALID KEY, VSAM, KSDS, START, FD
```cobol
SELECT ORDERS ASSIGN TO ORDERS
    ORGANIZATION INDEXED ACCESS DYNAMIC
    RECORD KEY ORD-ID
    FILE STATUS IS WS-ORD-STATUS WS-ORD-VSAM.
```
- Test the status after each `OPEN`, `READ`, `WRITE`, `REWRITE`, `CLOSE`. With `FILE STATUS` declared the program does not stop by itself: an `OPEN` that failed goes on.
- `00` good (`97` too, on an `OPEN` of VSAM), `10` end, `22` key already there, `23` not found, `35` the file is missing, `39` the layout does not match the file, `9x` read the second field. `04` and `05` are not errors for the system: a record of another length, an optional file that is missing.
- One more `READ` after status `10` is an error: a flag set `AT END`, first read before the loop.
- After a failed `READ` the record area holds the old or undefined data: do not use it.
- `REWRITE` in a sequential file changes the last record read, of the same length. `OPEN OUTPUT` empties the file, `EXTEND` adds.
- `BLOCK CONTAINS 0` on z/OS, so that the block is chosen by the system: without it, one record for each block.

## Db2 and CICS
kind: data
when: EXEC SQL, SQLCODE, SQLSTATE, DECLARE CURSOR, FETCH, COMMIT, WITH HOLD, EXEC CICS, RESP, DFHCOMMAREA, EIBCALEN, SYNCPOINT, INCLUDE SQLCA
- `SQLCODE` after each `EXEC SQL`: 0, +100 no row, negative error. -803 key already there, -811 more than one row, -305 a NULL without its indicator, -904 resource not available, -911 already rolled back, -913 not yet.
- After -911 the whole unit of work must start again, not the last statement.
- A column that can be NULL: `INTO :WS-DATE :WS-DATE-IND`, and test the indicator before the value.
- Long batch: `COMMIT` every some hundreds or thousands of rows, cursor `WITH HOLD`, and the last key saved in a table in the same unit, so that a restart goes on from there.
- Program and access plan are born together: precompile, compile, `BIND`. -805 and -818 say that one of the two is old.
- CICS: `RESP(WS-RESP)` on each command and `IF WS-RESP NOT = DFHRESP(NORMAL)`. Without it, an abend; with `NOHANDLE`, silence.
- `EIBCALEN` before `DFHCOMMAREA`: if nothing was passed, touching it breaks the task.
- Between two screens the program ends: nothing in WORKING-STORAGE remains, and a record read for update is no longer locked. Read it again and compare before writing.

## Errors and return codes
kind: errors
when: RETURN-CODE, CALL, ON EXCEPTION, ABEND, S0C7, S0C4, CEE3ABD, DISPLAY, LINKAGE SECTION, COND
- A batch that finds an error sets `RETURN-CODE` (8, 12, 16) and the JCL tests it: `DISPLAY 'ERROR'` with code 0 lets the next step run on bad data.
- S0C7 is data that is not a number in a numeric field: look at the record, not only at the statement. S0C4 usually an index out of its table or a parameter missing. Compile with `SSRANGE` at least in test.
- `CALL WS-PGM ON EXCEPTION` for a program that may be missing. The parameters agree in number, order and length: nobody checks. A field added at the end of the `LINKAGE` breaks who has not been compiled again.
- WORKING-STORAGE keeps its values between two calls, LOCAL-STORAGE begins again each time.
- In the message: program, paragraph, key of the record, status or `SQLCODE`. Not the whole record.

## Security
kind: security
when: EXECUTE IMMEDIATE, PREPARE, DISPLAY, PASSWORD, RACF, SSRANGE, ACCEPT, SYSIN, USERID, OCCURS
- Static SQL with host variables. If the text is built, `PREPARE … USING :X`, and names of tables only from a list in the program.
- A length or an index that comes from outside: test it against the limit before `WS-T(IDX)` and `WS-BUF(1:WS-LEN)`. Without `SSRANGE` they write over the fields that follow.
- The transaction is protected in RACF, the single record is not: customer and branch of the user are compared in the program, on the data, not on what the screen sent back.
- Users and passwords are not in the source, in the JCL or in `SYSIN`. Card numbers and names do not go to `SYSOUT`.
- Fields of the COMMAREA come back from the client or from a web service: valid once does not mean valid now.

## Changes, tests, moves to other systems
kind: testing
when: cobc, GnuCOBOL, EBCDIC, ASCII, JCL, SORT, compile, listing, COBOL-Check, migration, CURRENT-DATE, YYMMDD
- Before a change run the old program on real, masked data and keep the output; after it compare byte by byte, and explain each difference.
- A test program calls the module with `CALL`, or COBOL-Check tests single paragraphs. Values: zero, negative, the largest the picture holds, spaces, an empty file, one record.
- Enterprise COBOL 6 generates other code: invalid data that 4.2 tolerated gives other results. Compile first with `NUMCHECK(ZON,PAC)`, `INITCHECK`, `SSRANGE`, `RULES(NOENDPERIOD)`.
- From EBCDIC to ASCII letters are converted, packed and binary fields are not: field by field, never the whole record. The order changes too: in EBCDIC digits come after letters.
- `cobc -x -std=ibm -debug prog.cbl` for GnuCOBOL; `-free` for the free form.
- Dates with two digits for the year: find the rule of the program (a window) before touching it. `FUNCTION INTEGER-OF-DATE` for the days between two dates, `FUNCTION CURRENT-DATE` for today.

## Where people go wrong
kind: pitfalls
- `IF A = 1 OR 2` is right in COBOL; `IF A NOT = 1 OR 2` is always true: `NOT = 1 AND 2`.
- `PERFORM VARYING I … UNTIL I > 10` leaves `I` at 11: outside the table.
- `SEARCH ALL` wants the table in order, `ASCENDING KEY` and full: rows not used hold high values.
- `OCCURS DEPENDING ON`: set the counter before moving into the table.
- `STRING` does not clean the field it writes: `MOVE SPACES` first. `INSPECT … TALLYING` does not set the counter to zero.
- A constant such as `'2099'` or `99999` in an old program is often a sign with a meaning: ask before correcting it.
