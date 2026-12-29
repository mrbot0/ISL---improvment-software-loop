---
title: PL/I
about: PL/I whose arithmetic keeps its digits, whose ON-units do not hide errors and whose declarations leave nothing to the defaults.
language: pli
checked: 2026-12
versions: Enterprise PL/I for z/OS 6.x; on other systems compilers with small differences. The options in the listing (RULES, LIMITS, DEFAULT, MARGINS) decide what the same source means: read them first.
---
PL/I converts everything into everything, invents declarations and lets most of its checks be switched off. What another language would refuse
becomes here a valid program with another result. New code says each type and lets the compiler complain.

## How it is written
kind: idiom
when: DCL, DECLARE, PROC, PROCEDURE, OPTIONS(MAIN), BEGIN, SELECT, WHEN, OTHERWISE, %INCLUDE, LEAVE, ITERATE
- Declare everything. A name not declared becomes `FIXED BIN(15)` if it begins with I to N, otherwise `DEC FLOAT(6)`: a spelling mistake is a new variable. `RULES(NOLAXDCL)` makes it an error.
- There are no reserved words: a missing `;` or an open comment gives strange programs, not errors. The source goes from column 2 to 72 with the usual `MARGINS`; what is past is not read.
- `SELECT` without `OTHERWISE` raises ERROR when nothing matches: write it, with a message.
- Structures shared by more programs are in an `%INCLUDE`; use `LIKE`, `HBOUND` and `LBOUND`, not repeated numbers.
- `A = B = C;` compares B and C and puts the answer in A.

## Numbers
kind: types
when: FIXED DEC, FIXED BIN, FLOAT, PIC, PICTURE, DIVIDE, DECIMAL(, ROUND, BINARY(, PRECISION, FIXEDOVERFLOW, SIZE
- Money `FIXED DEC(15,2)`. A constant has the precision with which it is written: `1/3` takes all the digits for the decimals, and `25 + 1/3` overflows with 15 digits.
- Divisions with `DIVIDE(A, B, 15, 4)`, products with `MULTIPLY(A, B, 15, 2)`: you choose the precision of the result, not the rule.
- Do not mix `FIXED DEC` with decimals and `FIXED BIN`: the decimal one becomes binary, and 0.1 is no longer exact. Convert with `DEC(N, 15, 2)`.
- `FIXED BIN(15)` ends at 32767: counters are `FIXED BIN(31)`.
- An assignment that loses digits on the left says nothing unless `(SIZE):` is on. An assignment cuts decimals: `ROUND(X, 2)`.

## Conditions
kind: errors
when: ON ERROR, ON ENDFILE, ON CONVERSION, SIGNAL, REVERT, ONCODE, ONLOC, SNAP, PLIDUMP, SUBSCRIPTRANGE, STRINGRANGE
- `ON ERROR` begins with `ON ERROR SYSTEM;` inside: otherwise an error in the handler calls it again without end. Then `ONCODE()`, `ONLOC()`, `PLIDUMP`, and a return code with `PLIRETC(12)`.
- An ON-unit holds from the moment it is executed, also in what is called, until the block ends or `REVERT`: put it before the `OPEN` or the first `READ`, not at the end of the source.
- `ON CONVERSION` that puts `ONCHAR = '0'` turns dirty data into amounts: count, write the record apart, and stop above a threshold.
- `SUBSCRIPTRANGE`, `STRINGRANGE`, `STRINGSIZE` and `SIZE` are off: `(SUBSCRIPTRANGE, STRINGRANGE, SIZE):` before the `PROC`, at least in test. Without them a wrong index writes over other data.
- `ON ENDFILE(F) EOF = '1'B;`, one read before the loop and one at its end. `ON KEY`, `ON RECORD`, `ON UNDEFINEDFILE` for the rest.

## Text, bits, storage
kind: resources
when: CHAR, VARYING, SUBSTR, BIT, BASED, POINTER, ALLOCATE, FREE, ADDR, STATIC, CONTROLLED, TRIM, NULL()
- `CHAR(10)` is filled with blanks and cut without a word; `CHAR(100) VARYING` keeps its length.
- A number put in a `CHAR` has blanks in front: `TRIM(N)`, or a `PIC '(9)9'`.
- `BIT` and `CHAR` convert into each other: `IF FLAG = 1` on a `BIT(1)` is not what it seems; write `IF FLAG`.
- `AUTOMATIC` variables have no value at the start: `INIT`. `STATIC` ones keep it between calls, and are not for programs shared by several tasks.
- `BASED` is a map laid on memory: with `ADDR` of a shorter area it reads beyond. Each `ALLOCATE` has its `FREE`, in the ON-unit too.

## Calls
kind: pitfalls
when: CALL, ENTRY, RETURNS, BYVALUE, BYADDR, OPTIONS(FETCHABLE), EXTERNAL, FETCH, dummy argument
- Parameters pass by address. If the type does not match the `ENTRY`, or the argument is an expression, a hidden copy is passed: what the called program writes is lost. Read the message of the compiler about dummy arguments.
- Every external program has a full `ENTRY` in an include, never `ENTRY` with nothing in it. For C and Java, `BYVALUE` and `EXTERNAL('name')`.
- `¬` and `|` change with the code page of the source: look at the options `NOT` and `OR`, and compare a listing.
- `DO I = 1 TO N` with `I FIXED BIN(15)` and N of 40000 never ends.

## Security
kind: security
when: EXECUTE IMMEDIATE, PREPARE, EXEC SQL, SUBSTR, DISPLAY, PUT DATA, PASSWORD, SYSPRINT, PLITDLI, UNSPEC
- SQL with host variables, or `PREPARE` and `USING`: no text joined with `||`.
- Lengths and positions that arrive from outside are tested before `SUBSTR`, `BASED` and indices, because the automatic checks are usually off in production.
- `PUT DATA` and dumps write everything on `SYSPRINT`, personal data and passwords included.
- Test the user on the record that is read, not only on the transaction.

## Changes and tests
kind: testing
when: compile, listing, RULES, XREF, STORAGE, MAP, regression, migration, LIMITS, FLAG
- Compile with `RULES(NOLAXDCL NOLAXIF)`, `XREF`, `FLAG(I)`, and read the warnings: many are wrong results.
- Run old and new on the same input, and compare the output byte by byte. Values: zero, negative, the largest, a blank field, an empty file.
- A changed include wants all its programs compiled again. With another version of the compiler, first the same options, then the new ones.
