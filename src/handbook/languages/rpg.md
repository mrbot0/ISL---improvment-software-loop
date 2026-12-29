---
title: RPG (IBM i)
about: Free-form ILE RPG that locks only what it changes, tests what SQL and files answer, and is built in modules.
language: rpg
checked: 2026-12
versions: IBM i 7.6 is the newest, 7.5 before it. The compiler can aim at an older system with TGTRLS. A first line **FREE means free form for the whole source; without it columns still count.
---
RPG works on tables that the whole company uses at the same time, with programs that stay in memory between calls. Faults come from
records left locked, from indicators and variables that keep yesterday's value, and from programs not compiled again after a table changed.

## How it is written today
kind: idiom
when: **FREE, dcl-s, dcl-ds, dcl-proc, dcl-pi, dcl-f, ctl-opt, C-SPEC, MOVEL, GOTO, *IN, BEGSR, *INLR, EVAL
```rpgle
**free
ctl-opt main(closeOrder) dftactgrp(*no) actgrp(*caller) option(*srcstmt: *nodebugio);
dcl-proc closeOrder;
  dcl-pi *n;
    orderId packed(9:0) const;
  end-pi;
  exec sql update orders set state = 'C' where id = :orderId and state = 'O';
  if sqlcode <> 0;
    // log it and tell the caller
  endif;
end-proc;
```
- Procedures with parameters (`const`, or `value`) and local variables, not `BEGSR` with globals. Shared ones in a service program, with the prototype in one `/copy`.
- `qualified` data structures, `likeds`, `like(field)`: the size follows the table.
- `MOVE`, `MOVEL`, numbered indicators, `GOTO` and the cycle are not used in new code: `%subst`, `%char`, `%dec`, names, and `ctl-opt main()` or `nomain`.
- Do not convert to free form and change the logic in the same step.

## Files, locks and SQL
kind: concurrency
when: CHAIN, READE, SETLL, UPDATE, UNLOCK, %FOUND, %EOF, USAGE(*UPDATE), exec sql, SQLCODE, SQLSTATE, FETCH, COMMIT, commitment control
- A `chain` or `read` on a file open for update locks the record until the next one, `update` or `unlock`. To look only: `chain(n)`, or a file opened `usage(*input)`.
- No record stays locked while a person looks at a screen: read again before writing, and compare.
- `%found(file)` after `chain`, `%eof(file)` after `reade`, always with the name: without it, it speaks of the last operation on any file.
- After each `exec sql`, `sqlcode`: 100 is no row, negative an error. Nothing stops by itself.
- One `update … where` in place of a loop `reade` and `update`; `fetch … for 100 rows` in place of a row at a time.
- NULL from SQL needs an indicator, `into :total :totalInd`, or `coalesce`.
- `set option commit = *chg, closqlcsr = *endmod` in the source, so that it does not depend on who compiles. Commitment control wants the tables in a journal, and works by activation group.
- Host variables with the type and the length of the column: otherwise the index is not used.

## Errors
kind: errors
when: MONITOR, ON-ERROR, ON-EXIT, %ERROR, %STATUS, (E), *PSSR, INFSR, RNX, MCH1202, SQLSTATE, QMHSNDPM
- `monitor; … on-error 1218;` around the few lines that may fail. An empty `on-error` hides also a decimal data error.
- With the extender, `chain(e)`, the program goes on: test `%error()` right after and look at `%status()` (1218 is a locked record).
- `on-exit` runs also when the procedure ends badly: close files and cursors there.
- To say it to the caller: an escape message (`snd-msg *escape`, 7.4+ with updates, or `QMHSNDPM`), not a field that nobody reads.
- MCH1202 is data that is not a number: often blanks in a packed field of an old flat file.

## Numbers and dates
kind: data
when: packed(, zoned(, int(, %DEC, %DECH, EVAL(H), %DATE, %DIFF, %CHAR, varchar, CYMD, float
- Money `packed(11:2)`, never `float`. Without `eval(h)`, `%dech` or `%inth` decimals are cut, not rounded.
- A result too big raises status 103 in an `eval`; the old `ADD` and `Z-ADD` cut the digits on the left in silence.
- Dates kept in numbers: `%date(d: *cymd)` and `*iso` give an error for 0 and 99999999: test before, in a `monitor`.
- Text: `varchar(50)`, so that `+` does not join the blanks; `%trimr` for `char`. A `char` cuts on the right without a word.

## Programs that stay in memory
kind: resources
when: *INLR, ACTGRP, static, BNDDIR, CRTSRVPGM, binder, *CURRENT, level check, CPF4131, RCLACTGRP
- `return` without `*inlr = *on` leaves files open and variables full: quick at the next call, wrong if it counted on empty ones. Global and `static` variables are set at the start.
- `actgrp(*new)` costs at each call; `*caller` in service programs; a name for the main programs.
- A table changed with `ALTER TABLE` or `CHGPF`: every program that opens it with native access must be compiled again, or CPF4131. No `LVLCHK(*NO)`: it reads the fields in the wrong place.
- In a service program new procedures go at the end of the binder source, and `*prv` keeps the old signature: otherwise all the callers stop.

## Security
kind: security
when: QCMDEXC, EXECUTE IMMEDIATE, PREPARE, USRPRF(*OWNER), *PUBLIC, *ALLOBJ, system(, QSECOFR, library list, adopt
- SQL built with `+` is an injection: `prepare` with `?` and `using :value`.
- `QCMDEXC` and `system()` with a value typed by a user run any command: choose among fixed ones.
- A program with `USRPRF(*OWNER)` of a powerful profile lends its rights to what it calls: name the library in the calls, do not trust the library list.
- The menu is not a protection: ODBC and FTP reach the tables. Authority on the object, not `*PUBLIC *CHANGE`; row permissions in Db2 where needed.

## Where people go wrong
kind: pitfalls
- A data structure is born with blanks, also in its number fields: `inz`.
- `reade` with a partial key: after an `update` that changes the key the order moves.
- `if a = b` with a `char` of 10 and one of 20 fills with blanks; `%scan` looks also at the blanks.
- `for i = 1 to %elem(arr)` goes also through the empty elements: keep the count.
- Tests with IBM i Testing or RPGUnit on service programs; source in git with Code for i, not only in members, where nobody sees who changed what.
