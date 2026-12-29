---
title: Architecture
about: Reading the structure that is there, borders and dependencies, choosing the form of a system, who owns the data, and changing it by steps.
checked: 2026-12
---
Architecture is what is dear to change later: borders, who owns which data, what waits for what. It is judged by the next ten
changes and not by the drawing. The usual fault is to add a structure for needs nobody has, and to leave the one that hurts every week.

## Reading the system that is there
kind: idiom
when: architecture, structure, module, layer, package, overview, map, codebase, design, entry, main, monorepo, dependency
- Begin from the entrances (routes, commands, jobs, consumers) and follow one important request to the data and back. Two such paths explain more than the list of folders.
- Then from the data: which code writes each main table. More than one writer is the most important fact you can find.
- What changes together: in `git log --name-only`, files of different modules that are in the same commits over and over have a border in the wrong place, whatever the diagram says.
- Get the dependencies from a tool and not from the names: dependency-cruiser or madge (JavaScript), import-linter (Python), jdeps or ArchUnit (Java), NetArchTest (.NET), deptrac (PHP), `go list -deps`.
- Look for the rule that the project already follows (layers, features, ports) and for where it breaks. A new idea on top of a half-applied one makes two half-applied ones.
- Ask why before judging: a strange form often holds a limit of a partner, a law, a team. Look in the messages of the commits and in the decisions.

## Borders and dependencies
kind: idiom
when: import, interface, module, service, repository, controller, domain, utils, common, shared, helper, circular, dependency injection, facade
- Dependencies go one way: from what changes often (screens, transports, suppliers) to what changes rarely (rules of the business). The rules do not import the framework, the ORM or the client of a supplier.
- Divide by subject (orders, billing) before dividing by kind (controllers, services, models). If each change touches six folders, the division is by kind.
- A module shows few functions and hides its tables, its types and its libraries. Test: can it change its database without a change by who uses it?
- Cycles between modules mean that they are one. Take out what both need, or turn one direction into an event or a parameter.
- `utils`, `common`, `shared` grow until everything depends on them. Put a function near its subject; share only what has no subject.
- An interface with a single implementation and no test that replaces it is one more file to open. It pays at true borders: network, clock, database, suppliers.
- Two similar pieces that change for different reasons are not a duplicate. A shared version with six flags is worse than two copies.
- Write the borders as a test that fails in the pipeline. Without it they last some months.

## One program or many
kind: web
when: microservice, service, monolith, queue, kafka, http client, grpc, gateway, split, extract, deploy, team, event, bus
- Default: one program with modules that have clear borders. It has one transaction, one release, one log, and calls that cost nanoseconds. A call to another service costs half a millisecond at best, can fail, and can arrive twice.
- Reasons for taking out a service: another rhythm of release, a load of another order, another level of security, another team that answers for it. “It is getting large” is not one: first divide it inside.
- Signs of a monolith in pieces: services released together, the same table read by two, a request that crosses four in a row, a shared library with the types of the business, no one able to run it on a laptop.
- For what the user does not wait for, a message; for what the user needs now, a call. More than two or three calls in a row to answer one request: bring the data nearer.
- An event says what has happened and not what others must do. If the sender needs the answer, it was a call.
- Storing events in place of the state, or separate models to write and to read: only with a need for full history or with very different loads. They cost versions of the past for ever.
- New technology: each adds a way to run, back up, secure, update and learn. A table can be the queue and the search for a long time.

## Who owns the data
kind: data
when: database, table, schema, transaction, replica, cache, sync, consistency, outbox, saga, source of truth, copy, read model
- Each fact has one owner that writes it. All other places are copies: say how old they may be, how they are rebuilt from the owner, and who notices when they differ.
- What must be true together stays in one transaction, so in one service. If two services must always agree at once, the border is wrong.
- Between services: the change and the message are written in the same transaction (outbox table), who receives stands duplicates, and each step has its opposite.
- Do not read the tables of another module “only for a report”: from then on it cannot change them. Give it a view or an export with a contract.
- Several customers (tenants) in the same database: the tenant is in every key, unique index, cache key, file path, message and log, and is added in one place and not by whoever writes the query.
- Decide for each kind of data how long it lives and who may delete it. Data that nobody owns are never deleted.

## Estimating sizes and load
kind: performance
when: scale, scalability, load, users, requests per second, capacity, traffic, growth, volume, sla, throughput
- A million requests a day are 12 a second; the peak is 5 to 10 times more. A single machine with a good database serves this.
- Room: rows a day x size x days of storage x copies, plus as much again for indexes. A thousand million rows of 200 bytes are 200 GB before the indexes.
- Read the requirements as numbers: how many, how large, how quick at the 95th percentile, how long it may be down (99.9 per cent is 43 minutes a month), how much data may be lost, how much it may cost.
- Make a plan for ten times the load of today, not for a thousand: at a thousand it will be another product.
- For each part ask: what happens when it is slow, when it is gone, when it comes twice, when it is full? The one without an answer is the weak one.
- The limit is nearly always the database, a lock or a supplier. More copies of the application do not move it.

## Decisions
kind: tooling
when: decision, adr, rfc, trade-off, choose, alternative, option, proposal, strategy, standard, plan
- Divide them in two: those that can be taken back in a day (decide now, write little), and those that cannot (language, main database, public interface, borders between teams): there compare at least two real options and the one of doing nothing.
- One page: situation and limits, options, decision, what gets worse because of it, what would make us think again. The fourth is the one usually missing.
- Do not rewrite an old decision: write a new one that takes its place, and link the two.
- When you do not know, try in small: two days on the most doubtful point, with real data. Never on the easy part.
- Prefer what the team already runs. A better tool must be better by enough to pay for learning it.

## Changing it by steps
kind: versions
when: migrate, migration, rewrite, legacy, strangler, refactor, replace, modernize, split, extract, parallel, upgrade
- A complete rewriting takes longer than said, and meanwhile the old one goes on changing. Replace by pieces, with the system always in use.
- From outside: put a door in front of the old one, send one path at a time to the new, compare, go on. From inside: an abstraction in front of the piece, a second implementation behind it, a switch, and then take the old away.
- For what must give equal results let both run, serve the old, and record the differences. Look at each one: some are faults of the old on which somebody relies.
- Each step can be released, is useful by itself, and can be taken back. If the work stops half way, the system must be no worse than before.
- Count what is left (“37 of 120 calls to the old client”), and forbid new ones in the pipeline. Migrations die at 80 per cent, and then both forms stay.

## Finding and false finding
kind: pitfalls
- Needs proof, in numbers from the project: “14 modules import `Order`, 31 commits in six months touched it together with billing, three faults came from there”. Without a cost already paid it is an opinion.
- Not a finding: a pattern that is missing, a large file that is about one thing, a layer skipped by a page that only reads, a service that “should” be split.
- True and often not said: a rule of the business written in two places that no longer agree; a part only one person can touch; a shared database; a release that needs an order among teams; no way to try the whole on one machine.
- Propose the smallest change that takes away the pain, with its first step doable this week, and what it will cost to leave things as they are.
