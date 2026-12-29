---
title: Refactoring
about: Changing the form of code without changing what it does: what to prepare, safe sequences, traps that alter behaviour, dead code, large changes.
checked: 2026-12
---
Refactoring keeps the behaviour, errors and side effects included. Whoever changes form and behaviour together cannot tell which of
the two broke something. The most frequent damage is a small difference that nobody thought was behaviour.

## Before touching
kind: idiom
when: refactor, refactoring, clean, cleanup, simplify, extract, restructure, tidy, rename, move
- Say in one sentence what will be easier afterwards. If you cannot, do not begin.
- Tests that cover the piece, green before starting. If there are none, first record what it does today with real inputs, errors and odd cases included.
- Look for the users that the compiler does not see: reflection, names in strings, routes, templates, configuration of dependency injection, serialised names (JSON, database, cache, queues), scripts, other repositories, public packages.
- Steps small enough to be green each time, every few minutes. If it has been red for half an hour, go back to the last green and take a smaller step.
- One commit for moving, another for changing. A file moved and changed in the same commit loses its history and cannot be reviewed.
- Stay in what was asked. A different fault found on the way is written down, not repaired in the same change.
- The change should make the reader's work smaller: count what one has to know to change it again, not the lines.

## Safe sequences
kind: idiom
when: extract, inline, rename, move, signature, parameter, function, method, class, switch, flag, boolean
- Use the commands of the editor or of the language server for rename, extract and move: they see the uses that a text search confuses. Then search the old name as text for the others.
- Changing a function used by many: add the new one beside it, make the old call it, move the callers in groups, remove the old. Always green, at any point one can stop.
- Long function: put the exits first (`if (!x) return`), separate the phases (read, decide, write), extract those that can have a true name. If the extracted part needs six parameters, the cut is in the wrong place.
- A boolean parameter that divides the body in two: two functions.
- The same `switch` on a type in three places: a table, or one object for each case. In a single place leave the `switch`.
- Hidden input (clock, global, configuration read inside): make it a parameter with the present value as default, then move the default outwards.
- Before a change of behaviour: first make the change easy, with the same behaviour, then make the easy change. Two commits.
- An abstraction that does not fit: put its content back in each caller, delete what that caller does not use, then look again at what is really common.

## Traps that change the behaviour
kind: pitfalls
when: null, undefined, exception, catch, await, order, sort, transaction, lazy, stream, default, equals, static, round
- Order: two calls exchanged, a condition evaluated that before was skipped by `&&`, a default value now computed always.
- Errors: another type of exception, another message that somebody compares, an error that now leaves before the cleaning, a `try` that has become wider.
- Absence: `null`, `undefined`, empty string and empty list are different for who calls. `||` in place of `??` also changes 0 and "".
- Loop into `map`, `filter`, stream: early exit is lost, evaluation becomes lazy, an `await` inside `forEach` is not awaited, independent waits now start together.
- Transactions: a query moved out of its transaction, or a remote call moved in.
- Added waiting: a function that becomes `async` lets others in between two lines that before were together.
- Order of elements when going from a list to a map or set; stable sort or not; rounding at another point.
- Names that leave the program: a field renamed changes the JSON, the column, the key in the cache, the message still in the queue.
- Equality and hash of an object that has a new field. Static initialisation in another order. Visibility made wider, which others then begin to use.
- Logs and metrics with another name: alarms stop without a sound.

## Which places pay
kind: idiom
when: complexity, duplicate, duplication, long, nested, smell, debt, hotspot, god class, maintainability
- Where it changes often and is hard to read, together. Ugly code that nobody has touched for two years costs nothing. `git log --since=1.year --format= --name-only | sort | uniq -c | sort -rn` gives the first half.
- Strong signs: each correction there produces another; the same change in five files; a comment that explains what happens; a test that needs thirty lines of preparation; nobody wants to touch it.
- Numbers to begin looking, not to conclude: cognitive complexity over 15, more than three levels inside each other, over sixty lines with several phases, more than four or five parameters.
- Duplicate: the same knowledge in two places, which must change together (a rate, a rule, a format). Two equal lines that say different things are chance.
- The third time is the moment to join; at the second it is too early to know what is common.
- State that can contradict itself (`isLoading` and `error` and `data`, three flags for one state) is worth more than any long function: one value with named states.

## Dead code
kind: tooling
when: unused, dead code, knip, vulture, deadcode, legacy, deprecated, old, commented, feature flag, never used, obsolete, remove
- Tools: knip (JavaScript, TypeScript), vulture (Python), `deadcode` (Go), warnings of the compiler (Rust, C#, Java). All of them err where names are used as text or by the framework: check each finding by searching for the name in the whole repository, templates and configuration included.
- Tests do not count as use: a function called only by its own test is dead, and the test with it.
- For doors to the outside (routes, columns, jobs, messages) the code is not enough: put a counter, and wait for a whole cycle of the business, end of the month or of the year included.
- Delete, do not comment out: the history keeps it. Say in the commit how you made sure.
- Look also at what dies after it: helpers, texts, styles, dependencies, configuration, switches, tables. Remove a column only in a later release.
- Code after a switch that has been on for months: take away the switch and the other branch.

## Changes over the whole project
kind: tooling
when: codemod, jscodeshift, ast-grep, comby, openrewrite, rector, libcst, clang-tidy, migration, replace all, deprecated, upgrade
- Over some twenty places write a transformation of the syntax tree and not a regular expression: ast-grep and comby (many languages), jscodeshift or ts-morph, libcst (Python), OpenRewrite (Java), Rector (PHP), `gofmt -r` (Go), clang-tidy (C++).
- Try it on three files, read the result, then all. The cases it does not understand are listed and not guessed.
- One commit only with the result of the tool, with its command in the message: it can be done again after a conflict and reviewed by reading the rule.
- Formatting of files only in a commit of its own, listed in `.git-blame-ignore-revs`.
- A large migration goes by portions that are released, each with an owner. Forbid the old form for new code from the first day, with a rule of the linter and a number that can only go down.

## When to leave it
kind: pitfalls
- During an urgent repair: the smallest correct change now, the form later in another change.
- Code that will be removed soon, generated or copied from outside, or that nobody needs to change.
- Without tests and without a way to try it, when there is no need: the risk is real, the gain is not.
- To follow a taste, a pattern or a newer syntax where the rest of the project does otherwise.
- Good signs that it went well: the diff of the tests is empty or nearly so, the next change was smaller, no option or parameter was added.
