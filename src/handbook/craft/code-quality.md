---
title: Code quality and review
about: What a reviewer looks at and in which order, the faults most often missed in a diff, how to write a finding, and which ones to leave out.
checked: 2026-12
---
A review is worth the real faults it finds before others do, less the time lost on those that are not faults. Three findings
that are true are read; thirty mixed ones are not. Most serious faults are in what the diff does not show.

## In which order to look
kind: idiom
when: review, diff, pull request, change, commit, merge, approve, quality, pr
- 1. What was asked, and does the change do it? Read the request and the tests before the code. A clean change that does something else is wrong.
- 2. Is it right: borders, absence, errors, two at once, called twice.
- 3. Safety and data: who may call it, what comes from outside, what is written, deleted or shown.
- 4. Promises to others: public functions, API, schema of the database, messages, configuration, old data still around.
- 5. Tests: would they fail without the change? Do they try the difficult case?
- 6. Form: can it be done with less, does it exist already in the project, is it in the right place?
- 7. Names, comments. Layout and style only by tools, never by hand.
- A serious fault at 1 or 2 makes the rest useless: say that one and stop.
- Read the whole function and not only the changed lines, then who calls it. For a changed function search all its uses: the fault is often in a file that is not in the diff.
- Over some 400 changed lines attention falls: review by parts, the risky files first, and say what was not looked at.

## What a diff hides
kind: pitfalls
when: null, catch, async, await, timeout, transaction, default, copy, config, env, migration, index, permission
- What is missing: the `else`, the check on the other route that does the same, the second place to update, the cleaning on the way of the error, the test of the refusal.
- Copied and adapted: one of the names was not changed. Read the last of several similar blocks with more care, the mistake is there.
- Conditions turned round, `<` or `<=`, `and` or `or` after a negation. Try by hand with one value for each side.
- Two parameters of the same type exchanged at the call: `transfer(to, from)`.
- An error caught and turned into an empty result, a `catch` around too much, a promise not awaited, a result that says “failed” and is not read.
- A changed default, which changes all those who relied on it.
- A new filter or sort without an index; a query that has moved into a loop.
- A new variable of the environment that exists only on the machine of who wrote it; a migration that does not work with the version still running.
- A check done only in the interface. A new field of the database that goes out by itself in the answer.
- Something removed “because not used”, used by name in a template, a job, another repository.
- A new dependency, a loosened rule of the linter, a skipped test: small lines that need a reason.

## Writing a finding
kind: idiom
when: finding, severity, comment, blocker, suggestion, nit, report, issue, critical, high, low
- Four parts: place (file and line), input or situation that makes it happen, what follows for whom, the repair. “With an empty cart `items[0].price` raises, and the page of payment gives 500: return early when there are no items.”
- If you cannot write the situation, it is a question or a doubt. Write it as such, or leave it out.
- Severity is damage x likelihood, not ugliness. Critical: loss of data or money, access by others, everything stopped. High: wrong for a normal use. Medium: wrong in a rare case, or bound to become a fault at the next change. Low: costs time to who reads.
- One finding for each cause, with the list of places. Ten comments on the same thing are one.
- Say how sure you are and how you checked: tried, read in the code, supposed.
- The repair is the smallest that takes away the cause. Do not ask in passing for another architecture.
- About the code and not the person, without irony. Say what must be done before merging and what may be done.
- If there is nothing serious, say so in one line. Do not invent something in order to have written.

## Before reporting: is it real?
kind: pitfalls
- Is the value already checked before, by the type, by the framework, by the schema of the request, by a constraint? Go up at least two callers.
- Can the case happen? Who can send that value, does that branch have a caller?
- Was it already so before this change? Then it is not a finding on this change: at most a separate note.
- Is there a comment, a test or a decision that says it is wanted?
- Does the version in use have this problem? Look at the lock file and not at memory.
- Does the rest of the project do the same everywhere? Then it is a convention: one finding for the project or none.
- Would the linter or the compiler have said it? Leave it to them, or propose the rule.
- Did you try it? A small run is worth more than an argument. Half of the “possible null” disappear here.

## Readable where it counts
kind: idiom
when: name, function, class, comment, magic number, parameter, boolean, nested, helper, util, manager, abstraction, constant
- A name that lies is a fault: `getUser` that creates one, `isValid` that changes the data, `userList` that is a map. A name that is only plain is not.
- One can understand a function without opening the ones it calls. If each step needs a jump to another file, the division is too fine.
- `render(true, false, null)`: named options or two functions.
- The number that has a meaning has a name and a unit: `RETRY_DELAY_MS`. 0, 1 and 100 for a percentage do not need one.
- A comment says why: the limit of the partner, the fault that was there, the unit. A comment that repeats the line is noise, one that contradicts it is a fault.
- Data that cannot contradict themselves are worth more than checks: one state with named values in place of three booleans.
- The least that can change: constants, no shared state, a function that gives back in place of one that alters its argument.
- Follow the habits of the file, also those you would not choose. Two styles in the same file cost more than the worse of the two.
- Numbers only as a sign: cognitive complexity over 15, three levels inside each other, more than four parameters.

## Code written by a model
kind: pitfalls
when: generated, ai, copilot, claude, helper, fallback, wrapper, utility, try, catch, mock, placeholder, example
- Functions, options, packages that do not exist or belong to another version: check each unfamiliar name in the installed library, not from memory.
- A second helper for something the project already has: search before accepting a new `formatDate`.
- `try/catch` around everything, with a neutral value given back: the fault disappears from view. Also checks for cases the types exclude.
- False data in place of an answer: a fixed example, “temporary” results, a function that says success without having done.
- Tests that check the fake, or that were adapted to what the code does. A test changed together with the code needs a reason.
- More than was asked: options nobody uses, layers for a single case, files of explanations, reformatting of neighbours.
- A repair of the symptom: a retry, a wait, a check for null exactly where it broke, with no word about where the null comes from.
- Comments that tell the story of the change (“now uses the new method”) in place of the code.

## Before giving your own work
kind: testing
when: done, finished, ready, build, lint, test, commit, push, verify, check
- Read your own diff from the first to the last line as if it were of another. Take away prints, commented code, names of trials, files that do not belong.
- Run what the project runs: types, linter, tests, build, with its own commands. “Should work” is not a result: say what you ran and what came out.
- Try the case that was asked for from outside, in the way who asked will do it, and one that must be refused.
- Check that a test fails when the change is taken away.
- Look at the size: if half of the lines are not needed for what was asked, take them out or put them in another change.
- Write in the description what changes for who uses it, what was not done, and what you are not sure of.
