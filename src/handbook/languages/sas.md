---
title: SAS
about: SAS programs that stop when something is wrong, treat missing values and joins knowingly and leave a log that can be trusted.
language: sas
checked: 2026-12
versions: SAS 9.4 (M9 is of 2025) and SAS Viya 4, with releases every month. Viya works in UTF-8 and has CAS; look at &sysvlong and at the encoding before moving a program.
---
A SAS program is made of steps, one after the other. When one fails the next ones run on the old data, and most mistakes are only a NOTE in
the log. The other half of the faults is in missing values, in merges, and in macro text that is replaced before the step exists.

## How a program is written
kind: idiom
when: data, proc, run;, quit;, keep=, drop=, where, format, informat, length, libname, retain
- `data new; set old;`, never `data x; set x;`: if the step fails or runs twice, the original is gone. Sources with `libname src "…" access=readonly;`.
- `length name $40;` before the first use: the length of a text is fixed by the first assignment, and what is longer is cut without a word.
- `keep=` and `where=` on the table that is read: `set src.orders(keep=id total where=(total > 0));`. `where` works before reading the row, `if` after.
- Formats change what is shown, not the value: a date is a number of days since 1960, a datetime of seconds. Constants: `'31JAN2026'd`, `'31JAN2026:10:00'dt`. `datepart()` between the two.
- End steps with `run;` and `quit;`: otherwise the log and the macro variables come later than you think.

## Read the log, stop on errors
kind: errors
when: %abort, syserr, syscc, sqlrc, errorabend, options, obs=0, _ERROR_, putlog, SYNTAXCHECK, dsoptions
- At the top of what runs by itself: `options errorabend mergenoby=error varinitchk=error dkricond=error msglevel=i;`.
- NOTES that are errors: “uninitialized”, “converted to numeric”, “more than one data set with repeats of BY values”, “Missing values were generated”, “0 observations”. Search the log for them after each run; `options dsoptions=note2err;` turns several into errors.
- After a step test `&syserr`, after `proc sql` `&sqlrc`, at the end `&syscc`: `%if &syscc > 4 %then %do; %abort return 8; %end;`.
- After an error in batch SAS goes on with `obs=0`: the tables that follow are empty and there. Whoever reads them does not know.
- Checks in the data: `if missing(id) then do; putlog "ERROR: no id " _n_=; … end;`.

## Missing values and joins
kind: data
when: missing(, merge, in=, proc sql, left join, first., last., sum(, nodupkey, coalesce
- A missing number is smaller than all the others: `if age < 18` is true for who has no age. `if not missing(age) and age < 18`, `. < age < 18`.
- `a + b` is missing if one is; `sum(a, b)` ignores it, and `sum(a, b, 0)` never gives missing.
- `merge` without `by` puts rows side by side by position. With `by` both must be sorted, and `in=` says where a row comes from: `merge a(in=x) b(in=y); by id; if x and y;`.
- Many to many: `merge` pairs the rows one by one, `proc sql` makes all the combinations. Neither is nearly ever what is wanted: make one side unique first.
- Columns with the same name in a `merge`: the last table wins. The key must have the same length and type in both.
- `first.id` and `last.id` need a sorted `by`; with `retain` set the value again at each `first.id`.
- `proc sort nodupkey` keeps the first it meets among equal keys: sort before it by what decides, and `dupout=` shows the others.

## Macros
kind: pitfalls
when: %macro, %let, %if, %do, &&, call symputx, symget, %superq, %str, %nrstr, %global, %local
- A macro writes text before the step runs: `%if` does not see the values of the rows, `if` does.
- Macro variables are replaced between double quotes, not single ones: `"&date"d`.
- A value made with `call symputx` can be read only after the `run;` of its step.
- `%local i;` for each variable of a macro: a loop on `i` that calls another macro with a loop on `i` never ends, or skips.
- `%superq(x)` for values with `&`, `%`, commas or quotes. `&x.` ends with a point, `&lib..table` has two.
- `options mprint mlogic symbolgen;` to see the text produced.

## Speed
kind: performance
when: hash, index, proc sort, compress=, fullstimer, proc append, threads, pass-through, connect to, cas, proc fedsql
- Leave the work to the database: a SAS function in the `where` of a remote table brings all the rows here. `options sastrace=',,,d' sastraceloc=saslog;` shows the query that is sent.
- A small table joined to a big one: a `hash` object, without sorting the big one.
- `proc append` adds rows; `data big; set big new;` reads and writes everything again.

## Security
kind: security
when: password, pwencode, authdomain, xcmd, %sysexec, filename pipe, noxcmd, _webin_, stored process, connect to, proc http
- Passwords made with `proc pwencode` are hidden, not encrypted: whoever has the text can use it. `authdomain=` with the metadata, or the credentials of Viya.
- In stored processes and jobs every parameter comes from outside: `where name = "&name"` is an injection. Compare it with a list, or use `symget("name")` in a data step, where it stays a value.
- `x`, `%sysexec` and `filename … pipe` run commands of the system: servers keep `NOXCMD`, and no parameter goes in there.
- `options nosymbolgen nomprint;` around what handles secrets: the log is read by many.

## Where people go wrong
kind: pitfalls
- `if x = 1 or 2` is always true: `x in (1, 2)`.
- `proc import` looks at the first rows to guess the types: `guessingrows=max`, or a data step with `informat`.
- An explicit `output;` cancels the one at the end of the step.
- `length n 4;` on numbers cuts the decimals. Compare with `round(a - b, 1e-9) = 0`.
- UTF-8: a letter may take more bytes, and texts are cut. `klength`, `ksubstr`, and wider columns when moving to Viya.
- `proc compare base=old compare=new;` is the test of a rewritten program: read also the rows and the columns that only one side has.
