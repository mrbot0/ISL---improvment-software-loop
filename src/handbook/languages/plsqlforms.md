---
title: Oracle Forms
about: Forms triggers and libraries that check what built-ins did, keep the rules in the database and do not let users write SQL.
language: plsqlforms
checked: 2026-12
versions: 14.1.2 is the newest, many sites are on 12.2.1. A .fmb is binary: read and compare it as XML made by frmf2xml, or as .fmt text.
---
A form is PL/SQL spread over hundreds of triggers, each run by an event of the screen. The faults come from built-ins that fail without
raising, from the order in which triggers fire, and from rules that exist only in the form while other programs write the same tables.

## How a form is changed
kind: idiom
when: WHEN-BUTTON-PRESSED, POST-QUERY, PRE-INSERT, ON-LOGON, KEY-COMMIT, PROGRAM UNIT, ATTACHED LIBRARY, .pll, frmcmp, GO_BLOCK, SET_ITEM_PROPERTY
- A trigger holds one call: the code stands in a package of the database (rules, SQL) or in a `.pll` library (screen). Only so can it be tested and shared.
- A library is attached without its path: Forms Builder asks whether to remove it, and the answer is yes; it is then found through `FORMS_PATH`.
- Compile everything from the command line, `frmcmp_batch module=x.fmb userid=… module_type=form batch=yes compile_all=yes`, menus and libraries first, and read the `.err` files. A form compiled on another version or system does not run.
- `POST-QUERY` runs for each row read: a `SELECT` for every description means hundreds of queries. Base the block on a view with the join.
- Set items with `:block.item`; `NAME_IN` and `COPY` only when the name is not known before.
- Hidden items are often read elsewhere: before removing one, look for its name in the XML of all forms and in the libraries, strings included.

## Errors
kind: errors
when: FORM_TRIGGER_FAILURE, FORM_SUCCESS, ON-ERROR, ON-MESSAGE, COMMIT_FORM, MESSAGE_LEVEL, DBMS_ERROR_TEXT, ERROR_CODE, SHOW_ALERT, FRM-40735, FRM-40508
- Built-ins (`COMMIT_FORM`, `EXECUTE_QUERY`, `GO_BLOCK`, `CALL_FORM`) raise nothing when they fail. After each one: `IF NOT FORM_SUCCESS THEN RAISE FORM_TRIGGER_FAILURE; END IF;`.
- After `COMMIT_FORM` look also at `:SYSTEM.FORM_STATUS`: it is `QUERY` only if all was saved.
- `RAISE FORM_TRIGGER_FAILURE` stops the event. A `MESSAGE` alone lets it go on, and the record is saved.
- `WHEN OTHERS THEN NULL` in a trigger leaves the user in front of a screen that did nothing. Show `DBMS_ERROR_TEXT`, or `SQLERRM`, and stop.
- `ON-ERROR` and `:SYSTEM.MESSAGE_LEVEL := 25` hide every message: silence only the code you know, and put the level back also after an exception.

## Security of a form
kind: security
when: DEFAULT_WHERE, ONETIME_WHERE, SET_BLOCK_PROPERTY, FORMS_DDL, HOST(, EXEC_SQL, SHOW_DOCUMENT, formsweb.cfg, ENTER_QUERY, GET_APPLICATION_PROPERTY, userid
- `SET_BLOCK_PROPERTY('ORDERS', DEFAULT_WHERE, 'customer = ''' || :s.name || '''')` lets the user write SQL. Leave the reference inside the text, where it is a parameter: `'customer = :s.name'`.
- The same for `FORMS_DDL`, `EXEC_SQL` and record groups made with `CREATE_GROUP_FROM_QUERY`.
- `FORMS_RESTRICT_ENTER_QUERY` stays `TRUE`: otherwise in query mode anybody can type a condition of their own.
- Hiding a button is not a permission: the user has an account of the database and can connect with another tool. Grants and checks belong to the packages.
- No `userid=` in `formsweb.cfg` or in the address, no password read with `GET_APPLICATION_PROPERTY` and put in the URL of a report. Nothing typed by a user in `HOST`.

## Where people go wrong
kind: pitfalls
when: WHEN-VALIDATE-ITEM, WHEN-VALIDATE-RECORD, GO_ITEM, FRM-40737, :GLOBAL, SYNCHRONIZE, LOCK_RECORD, FRM-40501, CALL_FORM, POST, NEXT_RECORD
- `GO_ITEM`, `GO_BLOCK`, `NEXT_RECORD` are forbidden in validation, `PRE-` and `POST-` triggers (FRM-40737): start a timer with `CREATE_TIMER` and move in `WHEN-TIMER-EXPIRED`.
- `COMMIT` in a trigger saves the whole form, not only your statement. Work of its own goes in a procedure of the database.
- `:GLOBAL.x` is always text and lives until the session ends: parameters of the form in place of it.
- A loop over records ends with `:SYSTEM.LAST_RECORD = 'TRUE'`, compared as text, and moves the cursor of the user: put it back.
- Defaults and checks only in `PRE-INSERT` do not hold for imports and services: move them to constraints or to the package.
- Dates and numbers in `:SYSTEM` and `:GLOBAL` are text: convert with an explicit format.
