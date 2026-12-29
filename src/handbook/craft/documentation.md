---
title: Documentation
about: What to write for whom, a README that works, comments worth having, keeping texts true, changelogs, decisions, runbooks and API pages.
checked: 2026-12
---
A document is wrong from the day the code changes and nobody notices. So: few texts, one place for each fact, near the code, and
as much as possible that is run or generated. A wrong page costs more than a missing one, because people believe it.

## What to write, and for whom
kind: idiom
when: documentation, docs, readme, guide, tutorial, manual, reference, wiki, .md, explain, document
- Four texts that must not be mixed: a first path for who begins (it always works, few choices), instructions for one task (steps to a result), reference (complete, dry, in the order of the code), explanation (why it is so). A page that tries to be all four serves nobody.
- Before writing, answer: who reads, what do they want to do in the next ten minutes, what do they already know? Put it in the first two lines.
- One fact in one place; from the others a link. The same table of options in three files will soon say three things.
- Near what it describes: the text on a module in its folder, the one on a function above it. Far away it is not found by who changes the code.
- Do not write what the code or a command already says well: lists of files, signatures, what each line does.
- Do not create files nobody asked for. A summary of the work done belongs in the message of the commit or of the pull request.
- Order of repair: instructions that do not work, facts that are false, things without which one cannot begin, then the rest. Style is last.

## The README
kind: tooling
when: README, install, setup, getting started, usage, quickstart, requirements, run, badge, contributing
- First two lines: what it is and for whom, in words of who does not know it. Then its state, if it is not for everybody (experimental, internal, no longer maintained).
- Then, in this order: requirements with versions; from the copy to the running program in at most five commands; what should be seen when it works; how to run the tests; where the configuration is; where to ask.
- Everything else outside, with a link. Over two or three screens nobody arrives at the end.
- Try the commands on a clean machine or container. What fails is what you have installed and no longer notice: a tool, a variable, a service that is already running.
- For each variable of the environment: name, meaning, example, required or default. Better a single commented `.env.example` than a table that is left behind.
- Say what does not work and on which systems. It saves more time than a list of features.

## Comments in the code
kind: idiom
when: comment, docstring, JSDoc, javadoc, /**, """, @param, @returns, rustdoc, godoc, xmldoc, summary, FIXME, NOTE
- Write what the code cannot say: why this and not the obvious way, the limit of a partner, the unit, the fault that was there, the number of the request.
- For what others call: what it does in one sentence, units and allowed values, what it gives when there is nothing, which errors, whether it changes its arguments, whether it can be called by several at once, whether it can be repeated. Not the types, if the language has them.
- `@param id the id` is worth nothing: leave it out, unless a tool demands it.
- When you change a line, read the comment above it and the text of the function. A comment that contradicts the code is a finding, one that is missing on clear code is not.
- No code commented out, no story of the changes, no names and dates: the history has them.
- A note for later says what, why not now, and where it is followed. Without a place it stays for years.
- A comment that explains a difficult name: change the name.

## Keeping it true
kind: testing
when: doctest, example, snippet, link, outdated, stale, docs/, mkdocs, docusaurus, sphinx, typedoc, vale, markdownlint, generate
- The text changes in the same commit as the code. In review ask: which page now says something false? Search the old name of the option, the route, the command in the whole folder of texts.
- Examples that run: `doctest` (Python), `Example…` functions (Go), examples in the comments of Rust, or a script that takes the blocks out of the pages and runs them.
- Generate what is a list: options from the program's own help, API from the schema, configuration from its definition. In the pipeline generate again and fail if it differs.
- Check links and anchors by machine (`lychee` or the one of the site builder), and the names of files that are cited.
- Pictures of the screen grow old at each release: only where words are not enough, cut to the part that matters. Diagrams as text (Mermaid, PlantUML), beside the page.
- A page nobody can confirm: delete it, or write at the top until when it was true.
- To check a page, do what it says literally, without helping it with what you know.

## Writing instructions
kind: idiom
when: step, steps, how to, instructions, tutorial, guide, command, example, click, run, warning, note
- One action for each step, beginning with the verb: “Run”, “Open”, “Copy”. The condition comes first: “On Windows, run …”, not “Run … (on Windows)”.
- Say where: which folder, which machine, which account. After the step say what one sees if it went well.
- Commands that can be copied: no `$` at the start, no result in the same block, places to be filled clearly marked (`<your-domain>`), and never a real key.
- The warning goes before the action that does harm, not after, and says what is lost.
- Titles say what is found, in the words people search: “Change the port”, not “Advanced configuration”.
- Short sentences, active, in the present. Take away “simply”, “just”, “obviously”, “note that”. An abbreviation is explained the first time.
- Tables for options and comparisons, lists for steps, plain text for reasons. Not everything a list.
- One word for one thing, the one that is on the screen.

## Changelog and notes of a release
kind: versions
when: changelog, CHANGELOG, release, release notes, version, breaking, upgrade, deprecated, migration, unreleased
- It is for who uses the program, not for who wrote it: “Exports now keep leading zeros”, not “refactor csv writer”. The list of commits is not a changelog.
- Groups: what breaks, security, added, changed, corrected, removed. What breaks goes first, with the form before and after and the exact thing to do.
- Write the line together with the change, under “Unreleased”: at the end nobody remembers.
- For each removal: since when it is discouraged, when it will go away, what to use in its place.
- Say also what must be done by hand (migration of the database, new variable, order of the updates), and how long it takes on large data.
- Version and date for each, the newest at the top, never changed afterwards except to correct a mistake.

## Decisions, runbooks, API
kind: web
when: adr, decision, runbook, incident, on-call, openapi, swagger, endpoint, api, architecture, alert, procedure, playbook
- A decision fits on a page: situation, options, choice, what gets worse, date. When it changes, a new one takes its place.
- A runbook begins with the name of the alarm exactly as it arrives. Then: what it means for users, commands to check with the result expected, what to do for each case, how to know that it is over, whom to call. It is read by a tired person who has not written it: no reasoning, only steps.
- Try each runbook once a year by letting someone else do it.
- For each point of an API: what it is for, a real request and answer, every error with its cause, rights needed, limits, whether it can be repeated. Then one path from nothing to the first useful call, sign-in included.
- The faults most often met in API pages: errors not described, an example that no longer validates, fields that can be null not said, unit and time zone missing.

## Finding or not
kind: pitfalls
- To report: a command that fails, an option that no longer exists, a comment that says the opposite, a required step that only somebody knows, a secret or an internal address in a public page.
- Not to report: functions without a comment when the name is enough, a missing diagram, tone, a page that could be longer.
- When asked to document a project, first look at which texts exist and in what language and form: continue those.
