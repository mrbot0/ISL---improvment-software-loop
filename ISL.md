# ISL — Improvement Software Loop

> **ISL is an autonomous, multi-project control plane that continuously improves a codebase.**
> It catalogues a project, decides what to improve, routes each change to the specialist most likely
> to land it, writes the code in a throwaway sandbox, grades it against deterministic gates, commits
> only what passes — and does it again, forever, **learning from every outcome**.

Model-agnostic and language-agnostic. ISL was developed against a single real codebase, and that
project is only the seeded default of a fresh install (`DEFAULT_PROJECT_NAME` /
`DEFAULT_PROJECT_PATH`), not a part of ISL. It manages **any** application: point it at a folder
and it analyses the real layout, detects the languages, and works on them.

**Scale, as of 2026-12-30:** 419 backend modules (~72,000 lines), 53 dashboard views and 259
components (~42,500 lines), 521 HTTP endpoints, 96 database tables, 21 improvement agents and a team of 88,
18 managers, 53 language toolchain adapters.

---

## Table of contents

**Part I — What it is**
1. [The big picture](#1-the-big-picture)
2. [The self-improvement flywheel](#2-the-self-improvement-flywheel)
3. [Design principles](#3-design-principles)

**Part II — How it is built**
4. [Architecture](#4-architecture)
5. [Technology stack](#5-technology-stack)
6. [The multi-project foundation](#6-the-multi-project-foundation)
7. [The iteration pipeline](#7-the-iteration-pipeline)
8. [The sandbox](#8-the-sandbox)
9. [Iteration lifecycle & restarts](#9-iteration-lifecycle--restarts)

**Part III — The intelligence**
10. [The agents](#10-the-agents)
11. [The 18 managers](#11-the-18-managers)
12. [The Decision Network](#12-the-decision-network)
13. [Shared Memory](#13-shared-memory)
14. [Context — the project's ground truth](#14-context--the-projects-ground-truth)
15. [The knowledge index (hybrid RAG)](#15-the-knowledge-index-hybrid-rag)
16. [Models & LLM providers](#16-models--llm-providers)

**Part IV — The guardrails**
17. [Deterministic gates](#17-deterministic-gates)
18. [Code intelligence](#18-code-intelligence)
19. [Coverage](#19-coverage)
20. [The public-contract gate](#20-the-public-contract-gate)
21. [Human review & trust](#21-human-review--trust)
22. [Self-correction & reliability](#22-self-correction--reliability)

**Part V — Enterprise controls**
23. [The egress firewall](#23-the-egress-firewall)
24. [Tamper-evident audit & evidence packs](#24-tamper-evident-audit--evidence-packs)
25. [RBAC & segregation of duties](#25-rbac--segregation-of-duties)
26. [Policy-as-code](#26-policy-as-code)
27. [Cost & capacity governance](#27-cost--capacity-governance)
28. [The self-evaluation harness](#28-the-self-evaluation-harness)
29. [Governance, compliance & best practices](#29-governance-compliance--best-practices)

**Part VI — Steering & operations**
30. [Scope — who decides what gets improved](#30-scope--who-decides-what-gets-improved)
31. [Autonomy & scheduling](#31-autonomy--scheduling)
32. [Deployment, promotion & cloud](#32-deployment-promotion--cloud)
33. [Online research](#33-online-research)
33b. [Connections with the outside](#33b-connections-with-the-outside)

**Part VII — The dashboard**
34. [Navigation & shell](#34-navigation--shell)
35. [The pages](#35-the-pages)
36. [The components worth knowing](#36-the-components-worth-knowing)

**Part VIII — Reference**
37. [Running ISL](#37-running-isl)
38. [Configuration](#38-configuration)
39. [API reference](#39-api-reference)
40. [Data model](#40-data-model)
41. [Events](#41-events)
42. [Source map](#42-source-map)
43. [Troubleshooting](#43-troubleshooting)
44. [Glossary](#44-glossary)

---

# Part I — What it is

## 1. The big picture

```
                    ┌──────────────────────────────────────────────┐
   YOUR CODEBASE ──▶│  CONTEXT: read it, write down what it is     │
   (any language)   └───────────────────┬──────────────────────────┘
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  SCOPE: a human sets the focus               │
                    │  (UX · frontend · backend · security · …)    │
                    └───────────────────┬──────────────────────────┘
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  PLAN: pick the highest-leverage work        │
                    │  (blast radius × coverage × health × CVE)    │
                    └───────────────────┬──────────────────────────┘
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  IMPLEMENT: a specialist agent, in a sandbox │
                    └───────────────────┬──────────────────────────┘
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  GATE: 6 deterministic vetoes + 4 graders    │
                    │  security · safety · dead code · refactor    │
                    │  contract · change size │ review · tests ·   │
                    │  regression · boot check                     │
                    └───────────────────┬──────────────────────────┘
                              pass ─────┴───── fail
                               ▼                 ▼
                    ┌──────────────────┐  ┌──────────────────────┐
                    │ COMMIT to the    │  │ ROLL BACK, classify  │
                    │ work branch      │  │ the failure, LEARN   │
                    └────────┬─────────┘  └──────────┬───────────┘
                             ▼                       │
                    ┌──────────────────┐             │
                    │ REVIEW: risky?   │             │
                    │ → a human        │             │
                    └────────┬─────────┘             │
                             ▼                       ▼
                    ┌──────────────────────────────────────────────┐
                    │  LEARN: trust, competence, memory, health    │
                    └───────────────────┬──────────────────────────┘
                                        │
                                        └────────▶ next iteration
```

Your `main` branch is never touched. Everything lands on a work branch
(`agents/auto-improve` by default), and promotion to `main` is a separate, gated act.

## 2. The self-improvement flywheel

Each turn of the loop produces evidence that makes the next turn better:

| Outcome | What ISL learns |
|---|---|
| A change lands | The agent's trust rises; its competence in that area rises; the approach is indexed as a "proven approach" for similar future work |
| A gate vetoes a change | The failure is classified, a scoped pitfall is written to shared memory, and the agent's trust falls |
| A human rejects a change | The strongest signal available — an agent-scoped pitfall memory, and a trust demotion that no machine-gate pass can override |
| A regression appears | Auto-bisect finds the culprit commit; the blame goes to the right change rather than the current one |
| Health drops | Autonomy narrows: auto-land latitude is revoked for everyone until it recovers |

## 3. Design principles

These are not aspirations; they are decisions visible in the code and enforced by tests.

**Deterministic beats clever.** Every veto is a pure function of a diff. A model's opinion can lower
a score but can never override a gate. A gate that depends on a model is a gate that fails when the
model has a bad day.

**Fail closed.** The egress firewall's default refuses cloud calls. Budgets ship off. The policy
engine ships empty. An install that upgrades into a new control must not start behaving differently
because nobody configured it yet.

**Never report an absence as a fact.** Coverage that was never measured shows "not measured", never
0%. A model with no configured price is "unpriced", never free. An agreement rate from three samples
is reported as underpowered rather than as a percentage. This rule is why several features carry
visible caveats: the caveats are the feature.

**Layer, don't replace.** Organisational policy can only *tighten* what the built-in gates decided.
Replacing battle-tested veto logic with a config file means a gap in the config becomes a gap in the
guardrails — and that failure is silent.

**The loop never stalls on a human.** Review is advisory on the commit: risky changes still land on
the work branch and wait for a human blessing before they can be promoted. A queue that blocks the
loop is a queue that gets bypassed.

---

# Part II — How it is built

## 4. Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│  DASHBOARD (React 18 + Vite 5 + Tailwind 3)                             │
│  17 pages, 52 tabs, loaded on demand · live over WebSocket · en/it/more │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ REST (521 endpoints) + WebSocket
┌──────────────────────────────▼──────────────────────────────────────────┐
│  HTTP LAYER — src/server.js                                             │
│  express · session cookies · attachUser · route modules                 │
│    platform/routes.js         projects, users, admin, dashboard config  │
│    platform/featureRoutes.js  backlog, iterations, review, models, …    │
│    platform/routes/codeIntelRoutes.js   health, coverage, blast, …      │
│    platform/routes/governanceRoutes.js  gates, egress, evidence, RBAC…  │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│  CONTROL PLANE                                                          │
│    core/controller.js     one loop: arm, run, cancel, watchdog          │
│    core/scheduler.js      periodic ticks                                │
│    core/autonomy.js       health-gated latitude                         │
│    core/improvementWindows.js  quiet-hours maintenance                  │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│  ITERATION ENGINE — iteration/engine.js                                 │
│    10 phases · sandbox worktree · gates · commit or roll back           │
│    planner · parallelImplementer · graders · regression · workbench     │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│  INTELLIGENCE                                                           │
│    agents/ (21, and a team)   managers/ (18 supervisors)                │
│    core/decisionNetwork.js    memory/memoryDb.js                        │
│    context/knowledgeIndex.js  (hybrid BM25 + embeddings)                │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│  GUARDRAILS & GOVERNANCE                                                │
│    securityGate · safetyGate · deadCode · contractDiff · changeBudget   │
│    core/egress.js  core/policy.js  core/costMeter.js  platform/rbac.js  │
│    platform/hashChain.js  core/evidencePack.js  core/evalHarness.js     │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────────────────┐
│  PERSISTENCE — node:sqlite (no ORM, no external DB)                     │
│    platform.db          projects · users · sessions · audit · egress    │
│                         · model_usage · user_prefs · project_roles      │
│    projects/<id>/agents.db   everything about ONE project               │
└─────────────────────────────────────────────────────────────────────────┘
```

**The single most important architectural decision** is that nothing about the code being improved
is a boot-time constant. `config.js` exports **live bindings** (`export let REPO_ROOT`, …) that
`setActiveProjectConfig()` reassigns on a project switch. Every consumer reads them at call time and
therefore follows the active project for free.

> **The rule this creates:** never capture a live binding into a module-level `const`. Doing so
> freezes that module to whichever project happened to be active at import time. Every module in
> `src/` follows this, and it is the first thing to check when a feature "works on project A but not
> project B".

Process-wide caches keyed to "the code" must die with a project switch. `activeProject.js`
invalidates the blast-radius graph, the coverage memo and the egress tripwire fingerprints in one
place, so the leak is structurally impossible rather than a bug to remember.

## 5. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node 22+ (ESM) | `node:sqlite` built in — no native module to compile. Encrypted databases (§24) take an optional package, that brings its programs ready |
| HTTP | express 4 | Thin; the routes are the interesting part |
| Realtime | `ws` | One socket, one event stream, no polling |
| Database | `node:sqlite` (`DatabaseSync`) | Zero-install, synchronous, transactional; a control plane's data is small and its reads are hot |
| Local model | Ollama, with the strongest model installed or the one you choose | Runs on the operator's machine; nothing leaves by default |
| Cloud models | Any OpenAI-compatible endpoint | One adapter covers OpenAI, OpenRouter, Groq, Together, vLLM, Ollama's `/v1` |
| Embeddings | `nomic-embed-text` (768-dim) | Local, good enough for code retrieval |
| Frontend | React 18 + Vite 5 + Tailwind 3 | Route-level code splitting; hash routing; no router dependency |
| Frontend tests | vitest + Testing Library + axe | Every page is rendered and checked with axe; contrast, languages and server answers have tests of their own |
| Dependencies | 6 runtime packages | `express ws diff dotenv mammoth pdf-parse`. Everything else is standard library: emails, push messages, QR codes and the browser protocol included. |
| Browser | The Edge, Chrome or Chromium of the machine | Looks at pages without a window; nothing is downloaded |

**Deliberate non-dependencies.** No ORM (SQL is the query language). No syntax-highlighting library
(a 60-line tokenizer covers a diff). No virtualisation library (fixed-height windowing is a dozen
lines). No glob library (`src/glob.js` is 50 lines). Each would have been a large addition to a
bundle whose entire value proposition is being fast to operate.

## 6. The multi-project foundation

Two database tiers:

- **`platform.db`** — one, shared: the project registry, users, sessions, the audit chain, the
  egress ledger, model usage, per-user preferences, per-project role grants.
- **`.data/projects/<id>/agents.db`** — one per project: agents, iterations, phases, tasks, backlog,
  proposals, context, memory, health snapshots, the review queue, knowledge embeddings.

`db.js` exports a **Proxy** over a swappable handle. `openProjectDb(path)` repoints it; every
consumer keeps its import and follows the switch. This is what lets ISL manage several codebases
from one process without a restart.

**Several projects at work together.** One server has one project open: its database, its folder and its loop are the
same for every module. So another project gets a **team of its own** (*Projects → Give it a team*): a second server
process, started and kept alive by the first (`platform/teams.js`), which opens that project and nothing else.

- It listens on `127.0.0.1` only, on a port nobody chose, and answers only to who holds the key made when it was started.
  The main server passes on what a page showing that project asks; who may do what is decided over there, by the same
  rules and on the same accounts
- The page writes its project in the address (`/?project=<id>#/runs`): a link, a page loaded again and a notification
  all stay on that project
- Accounts, backups, the list of the projects and *Shut down* stay with the main server
- Two teams never share a folder, not even one inside the other: they would commit on the same branch
- A team that falls is started again, and the ones that were at work come back when ISL starts
- All of them use the same model server, so two projects at work are slower than one. `ISL_MAX_TEAMS` says how many there
  can be besides the open one: two, unless you change it

**One piece of work in many projects** (`platform/campaigns.js`, *Projects → Campaigns*). A campaign is an entry given to
several projects at once: a library to update everywhere, a rule to follow. It adds nothing to how a change is made. In
each project it becomes an entry of the backlog, a run for that entry alone, the same checks, the same review. A project
that is not open is given a team when there is room, one that does not go on with a loop of its own, and the team goes
home when nobody needs it.

- It is on the account of who started it, and at every step it is asked again whether they still may do that there
- What fails is tried up to six times and then says why; *one after the other* stops the ones that come after it
- A part is read and decided from the page of the campaign, also when its project is closed. A part that a person refuses
  is undone and done again, and the agent reads why
- People see the parts in the projects they may look at, and of the others only how many there are

**One change that several projects make together** is a campaign with the parts tied: the service that answers and the
site that asks. Each project is told what the one before it did and what changed in what others can use. None goes to its
main branch by itself, not even with the automatic release. When all are approved they are assembled and checked first,
then released one by one; if one cannot go out, the ones that did come back with a commit that undoes them, so the
history says what happened. If even that fails, the page says which project stayed out. The parts can be untied, and the
whole can be undone in every project.

**Any layout, any language.** The product folders, the main language, the areas of work and the services are read from
the repository: a Python `backend/` beside a `mobile/` folder is seen whole, and nothing assumes a web application. A
library or a daemon has no interface, so the default mix of work gives no share to it. What ISL cannot check it reports
as not checked, never as healthy.

Switching a project's **source folder** invalidates the analysis: the backlog is reset, the function
catalogue is dropped, and every derived context is cleared, because a plan built against a different
codebase is worse than no plan.

## 7. The iteration pipeline

Ten phases, in order. Each is timed, scored, recorded in `phases`, and streamed as an event.

| # | Phase | What it does |
|---|---|---|
| 1 | **catalog** | Index the code: functions, files, hotspots, complexity, in every main language |
| 2 | **survey** | Every N runs, re-read the repo and refresh the backlog with grounded items |
| 3 | **plan** | Choose this batch's work with the code in sight; route each task to a specialist via the Decision Network; attach the blast radius, proven approaches, and memory; have the plan read a second time (see below) |
| 4 | **implement** | Run agents **in parallel** in the sandbox, each with a bounded tool loop |
| 5 | **review** | LLM code review — correctness, wiring, whether it did what the task asked (§17.3) |
| 6 | **security** | LLM security review, on top of the deterministic gate (§17.3) |
| 7 | **regression** | Golden-surface comparison: did anything that used to work stop working? |
| 8 | **test** | Run the project's own suite via the detected adapter |
| 9 | **workbench** | **Boot the application.** The check every unit test in the world sails past |
| 10 | **finalize** | Gates, score, commit or roll back, learn |

**Phase 9 earns its keep.** A change can pass review, security, regression and the full test suite
and still leave an app that does not start. `workbench.js` boots it in the sandbox and refuses the
change if it does not come up.

### How a plan is made

- **The code first.** For each candidate the planner is given the function itself, with its line numbers, and the files
  that use it; for a request in words, the files it is about (`planReading.js`). It used to choose from names and
  numbers alone.
- **A second reader.** Before anything is written, a second call, on another model when one is installed, reads each
  task next to the code, and what the advisers said about it, and says *go*, *fix* (better steps, a forgotten file) or *drop*, always with a reason
  (`planReview.js`). It can never empty a plan: when it doubts everything, one task stays, with the doubt written in it.
- **Stages.** A request too big for one run is cut into stages, each useful by itself. A run does the first, and the
  next one starts only when the one before it has landed. The backlog shows which stage waits for which.
- **A defect starts from its test.** A task marked as a repair carries a test file, and has to show that the test fails
  on the code as it was and passes on the code as it is (`proof.js`). The result is written on the task.

### One mistake does not undo the whole run

The vetoes below say yes or no to the whole batch. So the same questions are asked earlier, when the work is finished and
nothing has been spent on judging it (`repairRound.js`):

1. **Who made the mistake corrects it.** Code that does not parse, a lost protection, a new file nothing imports, a test
   that passed and fails now: the task that did it gets one more turn, with the words of the check. When nothing in a
   failing test says who broke it, ISL takes the tasks away one at a time: the one without which it passes is the one.
2. **What stays wrong is left out**, together with the tasks that depend on it, when the others can do without it. The
   rest is checked again and goes on. The task is marked as failed, with the reason, and its backlog entry is charged.
3. **What cannot be separated** goes on as it is, and `finalize` refuses it.

A mark from the review, or from the security review, under its own minimum goes back to who wrote the change once in a
run. The same judge looks again; the new version is kept only if it passes the checks and its mark is not lower.

`Rules → Checks → Corrections before the judgement` says how many times a task may be asked (0 to 2, normally 1). The
tests run at this point are not repeated in the `test` phase when no file has changed since. What a test or a reviewer said
reaches the agent marked as information, never as an order.

### The hard vetoes

Applied in `finalize`, before anything is committed. Each is deterministic, each can be traced to
the exact line that triggered it, and no score overrides them.

| Veto | Refuses |
|---|---|
| **Protected paths** | A change to a path on the list the operator saved, also when a file is only moved or renamed |
| **Parse** | A changed file that does not compile. A `.js` module is read as a module even where `package.json` does not say so: there `node --check` answers "fine" to a broken file |
| **Conflict** | Merge markers left in a file |
| **Scope** | An identifier that is used and bound nowhere, when the gate is in `enforce` mode |
| **Security** | A secret in the diff; a critical SAST finding |
| **Safety** | A change that *weakens* security — TLS verification disabled, an auth check deleted, a table truncated |
| **Broken tests** | A suite that PASSED at the base commit and fails after the change |
| **Dead code** | New code nothing calls; a new file nothing imports. Read in every main language; what a framework finds by its place, or a folder that is read whole, is not dead |
| **Regression** | Something public that disappeared, in any language ISL can read, unless the plan declared it (`breaks`) |
| **Duplicate member** | A class that defines the same method twice (JavaScript, TypeScript, Python): the second one replaces the first without a word |
| **Refactor** | A "structural change" that added code and deleted nothing (it duplicated instead of replacing) |
| **Behaviour** | A refactor whose suite results differ from the base — including *fewer tests collected* |
| **Change size** | A diff beyond the configured budget |
| **Copied code** | Code of somebody else whose licence is unknown or asks for something in return, when that check is in `enforce` mode (§29) |
| **Coverage** | Changed lines below the floor, when the coverage gate is in `enforce` mode |
| **Useless tests** | Tests that notice none of the mistakes put in the code on purpose, when that check is in `enforce` mode (§19) |
| **Boot** | A change after which the application no longer starts, or compiled code no longer compiles |
| **Required test** | A change with no test file in it, when the operator asked for one |
| **Intent** *(2026-08)* | A task that committed to adding or fixing `X`, producing a diff where `X` is deleted and never re-added (§17.1) |
| **Schema** *(2026-08)* | A Prisma model field added with no migration in the same change — a column that will not exist (§17.2) |

An undeclared breaking change to the public surface is not refused: it waits for a person, with the list of what it
breaks (§20).

Alongside them, one **floor** rather than a veto on the diff: a review score below
`kpi.review_floor` (default 70) is disqualifying on its own. See §17.1 for why the weighted average
made this necessary, and the score distribution that put the threshold where it is.

#### Why a score could never have done this

Three of these were scores before they were vetoes, and the arithmetic is the reason that failed.
The weighted total is `review 0.2 · security 0.2 · regression 0.3 · test 0.15 · workbench 0.15`
against a rollback threshold of 60. So:

- a change with **every test red** and everything else near-perfect totals **83** — it commits;
- a change with a **file that does not compile** (review returns 0) totals **~80** — it commits.

Measured on real runs before the fix: six of the last twenty-five committed with `test = 0`, and two
committed with a syntax error in the diff. No weight assignment fixes this without making one gate
the only thing that matters — a failure of that kind is not a matter of degree, so it is a veto.

**The same arithmetic caught up with the reviewer (2026-08).** Review is the only grader that asks
whether the change is the one that was *requested*; the other four measure properties of the result.
At a weight of 0.2 its verdict is arithmetically incapable of stopping anything: a review of **0**
beside four near-perfect mechanical scores totals **79**.

Four changes that broke the target application in production were traced back this way — a schema
field with no migration (review 35, total 63), two files with syntax errors that crash-looped their
containers (review 0, totals 79 and 80), and a deleted feature (review 55, total 90). In every case
the reviewer objected and was overruled by the average. Across 115 commits, **31 carried a review
below 70**. The committed scores fall in two clusters, `0–55` and `75–100`, with nothing between —
so the floor was placed in that gap rather than chosen.

#### Attribution: a failure you did not cause is not your failure

The test grader re-runs a failing suite at the **base commit**. A suite that was already red is
recorded as `inherited`, reported prominently, fed to the auto-bisect — and **excluded from the
score**. Only suites the change actually broke count against it.

A suite that fails and then passes on the same code is not the change's fault either (§22): a test seen unstable twice
is set aside, always by name, and never when the change edits that test's own file (or, when the runner does not say
which file a test is in, any test file of the same project).

Before this, a pre-existing failure scored the change 0, which did two kinds of harm: a good change
graded 83 instead of 98, and — far worse — `test = 0` became the normal state, so a change that
genuinely broke the suite looked exactly like one that had not. The veto above depends on this
distinction being made honestly.

### Portability: the agent tools do not assume a platform

Two things that look like details decide whether the fleet can edit anything at all on a given
machine, so they are stated here rather than left in the code:

- **Line endings are not part of a match.** `edit_file` matches `
?
` against `
?
`, because a
  model quoting a CRLF file back will emit `
`. Requiring a byte-exact match made **103 tasks** end
  with "the implementer finished without editing any file" on Windows, while the identical code
  worked on Linux. The **write** is not tolerant: only the replacement's endings are converted to the
  file's convention, so untouched bytes stay byte-identical and a three-line edit stays a three-line
  diff.
- **A new file follows the repository, not the host.** The convention is sniffed from
  `.gitattributes` and real source files — never from `process.platform`, because a Windows machine
  can hold an LF repository and a Linux CI can check out CRLF.

### What the fleet is allowed to learn

Self-regulation is only real if what the fleet learns can change what it does. `memory/lessons.js`
holds the single rule: **a memory earns a place in a prompt only if it would change what the agent
does next.**

- Failures that describe the **machine** (a dropped connection, a full disk) or the **operator** (a
  cancellation, a restart), a base that moved under a change, and failures our own classifier does
  not recognise are recorded, clustered and shown — but never taught.
- Everything else maps to a **curated** lesson that names the tool and the step that was skipped.
  Generated summaries of error messages are exactly what this replaced: the fleet spent months being
  told "Recurring error: fetch failed" at the top of every prompt.
- `recall` ranks **pinned → scope-specific → recurrence → recency**. Ranking by recurrence alone let
  the most frequent infrastructure problem outrank a lesson written once about the agent's own work.

## 8. The sandbox

Every iteration runs in a **detached git worktree** cut from the tip of the work branch. The
operator's checkout is never written to.

`node_modules` is **junctioned** from the real checkout rather than reinstalled — ~1s instead of
~60s. This is a deliberate speed/isolation trade with one sharp edge, documented in
`sandbox/worktree.js`: anything that *installs* or *mutates* dependencies must not use
`createSandbox`. CVE remediation therefore creates a **raw** worktree and runs
`npm audit fix --package-lock-only`, which installs nothing — verified by checking that the real
`package-lock.json` md5 is identical before and after.

### 8.1 Where the code under test runs

A test suite run by ISL is code an agent has just written. `src/sandbox/runSuite.js` is the only door through
which it is executed, and it decides where:

- **In a container, with the network off**, when a container engine is running and a suitable image is
  **already on the machine**: Go, Rust and Node projects without installed dependencies work out of the box. For
  anything else, build an image with the dependencies inside and name it on *System*.
- **On the machine**, otherwise. The page and `GET /api/health` say so in words; nothing pretends to be isolated.
- **Not at all**, with *Only isolated runs* on: a suite that cannot run in a container does not run, and the
  change does not land. Choose it when you do not trust the code being improved.

ISL never downloads an image. The code under test cannot choose to leave the container: the decision reads the
operator's settings, not the files of the project.

Wherever it runs, that code receives `src/core/projectEnv.js`' environment: none of ISL's own variables, nothing
that looks like a credential. A variable the suite really needs is handed over by name with `ISL_PROJECT_ENV`.

**The boot check, the build and the interface go in too**, when they can. Whoever asks the server how it is enters the
container with it (`workbench/bootInside.js`), because from outside nobody could: there is no network. With *Only
isolated runs* on, what cannot go in does not start, and the page says why.

> **What this does not cover:** the syntax checks still run on the machine, and a suite that runs on the machine
> reaches the junctioned `node_modules` of the real checkout.

### 8.2 Looking at the pages

An interface can pass every test and be empty, cut in half on a phone, or grey on grey. When a change touches the
interface and the project is built with Vite, ISL builds it before and after, opens the pages you chose (five at most) in
the browser of the machine, on a wide screen and on a phone, and photographs them (`workbench/looks.js`, `core/browser.js`).

- A page left **empty** by the change stops the run. The other new defects — text hard to read, a page wider than the
  screen, controls too small for a finger — are told to who writes the interface
- The two pictures are side by side in the run, with what changed between them
- The browser has no window, starts from an empty profile, keeps its own sandbox, and reaches nothing but those pages
- A picture goes only to a model **of this machine** that can see. The others get the measurements, in words

`ISL_BROWSER` names another browser, or turns this off when it is empty.

### 8.3 Opening a change

A diff says what changed, and the pictures how a page looks. **See it running** — in a run, in the review queue and on
*Release* — starts the application at that commit, in a copy of its own, and gives a link (`workbench/previews.js`). The interface is
built, the server started, and both answer at one address, so a page finds its own data. If the server does not start, the
interface opens by itself and the page says what is missing.

- Three at most. One closes half an hour after the last visit, four hours after it was opened in any case, and with ISL
- It never receives the credentials of this computer. The address of a database is handed over by name with `ISL_PROJECT_ENV`, and then
  the preview **writes in it**: give it one made for this. A server that does not start without one is started once more as the boot
  check does (`NODE_ENV=test`, `SKIP_DB_CONNECT=true`), and the page says so
- It listens on this computer only, whatever its code says: Node is made to, and a server that others on the network could reach without the key is not opened
- Pages in the main folder of a project with a server open only together with it: by themselves, nobody would say which files may be seen
- It is not possible with *Only isolated runs*: nobody can open what runs in a container without a network

**Who may open it.** Whoever has the whole link: there is a key in it, which leaves the address at the first visit. To start one takes the right to
run the loop; to see the links, the right to read the code.

**What it cannot do to who opens it.** It is code that perhaps nobody has read, in the browser of a person who is signed in to ISL.
So it has an address of its own (`http://<name>.localhost:7879`), it never receives the cookies of ISL, it cannot set one
for the addresses around it, and the browser is told to let it talk only to itself. The last one also stops an interface that calls
a server somewhere else: that part does not work in a preview.

**From other computers.** `*.localhost` is always the computer of who opens it. To give the others an address, point a name with a
star at the port of the previews and tell ISL: `ISL_PREVIEW_ADDRESS=https://*.preview.example.com`. The star is what keeps
each preview apart from the others and from ISL: an address without it is refused. Better if the name is not of the same domain as ISL:
a page can leave cookies for the whole domain it is in. The session of ISL cannot be one of them where ISL is reached over https (`__Host-`).

### 8.4 Trial attacks

Reading the code finds what looks dangerous. *Security → Trial attacks* finds what gives way: ISL starts a copy of the application, in the
container when there is one, and sends it what an attacker would try first (`workbench/attackDriver.js`).

| It tries | It says so only when |
|---|---|
| Values that end up in a query | the database complains, or one quote breaks the answer and two do not |
| Values that end up in the page, or in a template | the tag comes back as a tag, the sum comes back done |
| Names that lead out of a folder | a file ISL wrote there itself comes back |
| `/.env`, `/.git`, the program itself | they can be downloaded, and are what they seem |
| Addresses of other sites | it sends people there, or lets them read with the session of who is signed in |
| Odd, long and broken values | the application stops, is busy for seconds, or shows how it is made inside |
| Addresses with a name like *customers* or *admin* | they answer to nobody in particular, while others ask who is there |
| Headers and cookies | what a browser needs in order to protect people is missing |

The addresses are those the code declares and those the pages lead to; the names of the values are the ones the code reads. For
each thing that gives way the page says where, with which request, and what to do; *Have it fixed* turns it into work for the agents, with a
test to write.

- **Only what reads is tried**, until an administrator says otherwise: the copy is thrown away, a database it is connected to is not. What
  deletes is never tried
- **In the runs**, when it is turned on: a run is stopped only by something critical or high that was not there in the commit it began from, and the
  workbench agent gets two attempts to close it first. An application that could be attacked before the change and cannot after it has not passed either
- It starts Node and Python servers, as the boot check does. It does not sign in, so what is behind a sign-in is not tried

It is a first look, not a penetration test: that nothing gave way does not say that nothing will.

## 9. Iteration lifecycle & restarts

An iteration ends `committed`, `rolled_back`, `interrupted` or `error`. A failed run is
**classified**, not just recorded: `core/failure.js` maps the error to a `kind`, a human explanation,
a remedy, and the phase a restart should resume from.

Restarts replay: the phases before the resume point are skipped as already-done, and the implementer
receives its own previous edits plus the exact failure text, so it fixes rather than re-derives.

A **watchdog** aborts an iteration that makes no progress for `ITERATION_MAX_MINUTES` (default 30),
so a hung model call can never freeze the loop. Only what the run itself does counts as progress: the managers and the
assistant talk all the time, and used to keep a hung run alive. A run that does not end within `ISL_TIME_TO_STOP_MIN`
minutes of being told to stop is announced, and where the supervisor is there ISL starts again by itself and picks the
run up from the work that was saved.

**Restarting several runs** puts them in a queue: `state().waiting` shows it, the pipeline menu empties it, and it is
written down, so a restart of the server goes on with it. The event at the end says how each one went. Who stops the loop, or
turns ISL off, forgets the queue too.

**One writer.** Whoever starts a run, the loop or a person, takes the `leadership` role first and renews it while the run
lasts. A second ISL on the same project says who is working and starts nothing.

---

# Part III — The intelligence

## 10. The agents

Twenty-one come from ISL itself. Each is a specialist with its own system prompt, tool set and area of competence:

`security` · `tests` · `performance` · `quality` · `frontend` · `services` · `workbench` ·
`resilience` · `compliance` · `docs` · `infra` · `refactor` · `ux` · `database` · `dependencies` ·
`observability` · `i18n` · `privacy` · `api` · `upgrade` · `debugger`

The last eight (`agents/specialists.js`) have a narrower job. Only `database` may write a migration, and one that was
already released is never changed. `dependencies` brings one library at a time to a newer version, `upgrade` takes the
project to a new major version of a framework in steps that can be tried, and `debugger` starts from an error you paste:
it finds the cause, shows it with a test, corrects it.

**You can add your own** (`agents/custom.js`). It says what it is about; how agents work here — the tools, the limits, the
review — is the same for all of them and is not its to change. From then on it gets work, a manager, a model and a record
like the others, and taking it away can be undone.

**A whole team comes with ISL** (`agents/teamWork.js`): 42 agents written for it (`agents/ours/*.md`) and 46 of the plugin Agentic
Virtual Team, with their skills (`agents/team.json`). A project gets it when it is opened (`bringTeam`), once, and again when a
version of ISL brings a different one: an agent somebody deleted does not come back, and one somebody rewrote keeps their words.
The list is in the [README](README.md#the-team-that-comes-with-isl). `node tools/team.mjs "<folder of the plugin>"` writes
`team.json` again.

*Nobody is there twice.* The plugin was written to work without ISL, so it has its own leads, its own memory and somebody for
trades ISL already has. `DONE_BY` names those 37 and who does their work here. They are not read from the plugin, also when
somebody brings in its folder, and the page says who replaces them. In a project that had them they are taken away
(`replaceDoubles`), their open work goes to the agent that does it now, or back to the plan when it is a manager's, and one a
person rewrote stays. What they knew stays too: `TRADE_GUIDES` and `TAKEN_OVER` give their guides to who took over.

*To add one*, write a file in `agents/ours`: the head has its name, one line of description, the manager, the role (`writes`,
`reviews`, `advises`, `researches`, `merges`), the theme, and what it is called for: `files` (globs), `words` (of the title, the reason and the paths),
`code` (strings in the added lines, for who reviews). The body is its instructions. Projects get it when they are opened.

*Where they come into the work.* Their files say what they know. `teamWork.js` says what only ISL can: which manager looks
after each one, and for which files and words it is called.

| Moment | Who | How many |
|---|---|---|
| The plan is written | The ones that write, when their files or words are in the candidates (`whoElse`) | 8 names at most |
| Someone is chosen for a file | The ones that write, when every file is of their kind, or when the plan names them | they compete with the others in the Decision Network |
| The plan is there, nobody has started | The ones that advise (`iteration/planAdvice.js`) | 1, from 0 to 3 in Policy |
| The change is there, before the mark | The ones that review (`iteration/specialistReview.js`) | 2, from 0 to 6 in Policy |
| A manager has said something ISL cannot do by itself | The one of its agents that knows most about it (`helperOf`), when a person asks | 1 |

An adviser sees the plan and not the code, so it decides nothing: its points, each tied to a task, go to the second reader,
who has the code and uses the ones that hold. One that does not answer stops nothing. The run shows what each one said. The
Director does not send the team on its daily rounds. An agent can address who has its same manager or a task in the same run, not
the whole list.

The twenty-one of ISL can open the guides of their trade too (`TRADE_GUIDES` in `agents/teamWork.js`).

**Skills** (`agents/skills.js`, *Agents → Skills*). A skill is something an agent should know and does not need at every step.
While it works it sees one line for each of its skills, and `read_guide` opens the one it needs. Three kinds are in the same list:

- the 73 that come with ISL (`agents/skillLines.js` has their line). Five of the plugin speak of how its team works, which here is
  the job of ISL, and are not offered;
- the ones of an imported plugin;
- the ones of the project: written on the page, or brought in from a folder with a `SKILL.md` (administrators only).

The trade of an agent says which it has at the start. A person can give one more, take one away or switch one off for everybody;
only what differs from the trade is written (`skill_choices`), so a new version of ISL can still add some. An agent has 15 at
most, because it chooses from the lines and with too many it chooses badly. One that is part of the instructions of an agent is shown
as such: it is always in front of it, and only changing the instructions takes it away.

Who judges a change, advises on a plan or looks online has no tools to open anything. It gets the beginning of the skills a person
gave it, 6,000 characters in all. A skill written here is an instruction. One that comes from a folder or a plugin was
written by somebody else, so it is marked as information, and bringing it in shows the sentences that look like orders to an agent. Its
programs stay in the folder. One changed here keeps your words when the folder is brought in again. The page says how many
times each one was opened (`skill_openings`).

**The handbook** (`src/handbook/`, *Agents → Handbook*) is what the agents know about programming languages, frameworks and databases,
security, and their own trade. A model knows these things on average, old habits included; the handbook says what is right today,
where people go wrong and how to tell. A page is a Markdown file on one of four shelves (`languages`, `frameworks`, `security`,
`craft`); what is found and read is a section of it.

- *What goes in front of an agent* (`forWork.js`). A model on this computer reads little at once, and that room belongs to the code. So a
  few whole sections are chosen, within 7% of what the model reads and 14,000 characters: the language of the files, the libraries of
  the project, the trade of the agent (`trades.js`), and the words that are really in the code. A page about a weakness is there only when the code
  shows its signs. The agent for security also gets the list of all the weaknesses that have a page. The page lets you choose
  nothing, 3%, 7% or 14% (`handbook.inFront`).
- *What it can open*. `open_handbook` answers with a page, one of its sections, or what is closest to a few words. Every agent with
  tools has it, and so does the assistant. Who judges a change or advises on a plan has no tools, and gets its sections and nothing else.
- *Which version is meant* (`versions.js`). The pages mark what needs a newer version. ISL reads the one the project declares, from its own files
  (`package.json`, `pyproject.toml`, `go.mod`, `pom.xml`, a `.csproj` and others), and says it together with the sections. Only
  something that looks like a version is taken: a sentence written in its place goes nowhere.
- *Whether it is used*. `handbook_use` counts how many times each section was given and how many it was opened on purpose, and by whom.

To change a page, or add one, write the file and run `node src/handbook/check.js languages/python`: it says what is missing.
The first lines of a page say what it is about, for which languages or libraries, which versions it speaks of and when it was checked. The
`when:` line of a section holds the words of the code that make it useful. The pages are written in ISL's own words and hold no text of others.

**You can bring in the team of another Claude Code plugin** (`agents/pluginFolder.js`, `agents/plugins.js`). From the page of the
agents an administrator names the folder; ISL shows who is in it and what each one will do, then brings all of them in. The
folder is only read: nothing in it is changed or run, and nothing of it is copied into the repository of the project.

*What comes in.* What an agent knows: its own text, and the skills it loads. How that team works together is left behind,
because here ISL does that: the skills many of them share that send to the programs of the plugin, the commands that start
those programs, the tables that list them. An agent gets at most 20,000 characters. What does not fit is named on the page,
and the agent can open it while it works with `read_guide`, which reads only the guides that agent
names and marks them as information, like a file of the project. **Scripts are not
run**: agents have no shell here, and they are told to check the same thing by reading and to say what no tool has checked.

*What each one does.* It is read from the tools the plugin gives it (`agents/roles.js`):

| Role | Who | What it does in ISL |
|---|---|---|
| **writes** | has a tool that edits | One of the agents that get work: the plan can name it, and it proposes when you run it |
| **reviews** | says it reviews, and cannot write | Reads the changes of the others before they are marked (below) |
| **researches** | only the four that come with ISL | Answers the questions left at the desk (§33). Sent on its own it has the web, and no tool that writes |
| **merges** | only the pull request keeper | Chooses between lines changed on both sides when ISL joins the main branch (§33b). Sent on its own it only reads |
| **advises** | everybody else | Reads a plan it is called for, answers `ask_colleague` from the agents of the same manager, and works when you run it |

Who does not write has no tool that could: they are not offered, and they are not there if the model asks all the same. What
one of them finds goes into the backlog with `hand_over`.

*Who reads a change* (`iteration/specialistReview.js`). In the review step, before the mark, ISL calls the reviewers this
change is about: by the files, the words in the added lines, or facts such as a new module or a changed public name. The
rules are those of the plugin (`routing.yaml`), or the name of the agent when it has none. Two at most, a number you set in
Policy, Quality bar; among equals, the one called least so far, except that a change which touches security keeps one of the two
places for who looks at that. Each reads only the files it was called for and gives points,
never a mark, and every point has to quote a line of the diff: one that quotes something else is thrown away. The reviewer
that gives the mark reads what is left, and checks it. One that does not answer stops nothing. The run shows who read the
change and what they saw.

*When the plugin changes*, bring it in again. An agent nobody touched follows it; one you have rewritten keeps your words, and
the new ones wait among its versions. All the agents of a plugin can be taken away at once, with a way back.

They share one **bounded tool loop** (`IMPLEMENTER_MAX_STEPS`, default 20) with tools for reading,
searching, writing, and — importantly — `search_knowledge`, which queries the hybrid index so a
change is grounded in the whole architecture rather than a blind grep.

**What they can do besides reading and writing.** Go to the definition of a name and find who uses it
(`codeTools.js`), read the documentation of a library *in the version the project has installed* (`libraryDocs.js`),
measure a piece of code before and after a change (`measure.js`), run one test file alone, and rename or delete a file.

**They talk to each other.** During a task an agent may put one question to a colleague (`ask_colleague`), who answers
with the code in front of them; and what it sees and must not repair goes into the backlog with the name of who should
(`hand_over`). When tasks run in waves, the later ones are told what the earlier ones changed in the names they use.

**A long run does not lose its beginning.** Older tool answers are shortened to what matters in them when the
conversation nears the window of the model (`conversation.js`), the number of steps follows the size of the task, and a
run cut short by a restart goes on from its last complete step, if the code is still the same.

**What was said is kept.** The last 150 conversations are stored, word for word, and can be read from the agent and from
the task (`transcript.js`). **What they are told has versions.** Every rewrite of an agent's instructions is a version,
with what became of the work done under it, and an older one can be put back. **How sure they are is checked.** Each
proposal carries a confidence; ISL compares it with how many of them were accepted, shows the difference, and tells the
agent when it is off by more than a little (`calibration.js`).

**A new instruction can be on trial** (`agents/trials.js`). The passes are shared out between the old text and the new one,
in the same days and on the same code, and people decide without knowing which of the two wrote a proposal. After six
decisions on each side, the one with more accepted changes stays.

**You can read all that an agent receives**, in the two ways it works, from its card: the page and the run use the same
function, so what is shown is what is sent.

The `security` agent starts from what the scans have found: the places that look like a secret (never the value), the
libraries with a known vulnerability, and the licences that put conditions on the project (`scanNotes.js`).

### The language they write in

Titles, summaries and reasons are written by a model and stored as they are, so they cannot be translated later. ISL
asks for them in the language of the administrator who signed in last, or in the one chosen in *Settings → What the
agents write*. Code, comments and documents keep the language they already have.

Path access is gated by `pathGuard.js` and `DENY_GLOBS`/`SECRET_GLOBS`: an agent cannot read a
`.env` or write outside the product surface.

## 11. The 18 managers

Managers do not write code. They watch events, compute a picture, and publish a **brief** with a
status (`ok` / `acting` / `alert`) and a recommendation:

`Director` · `Quality` · `Throughput` · `Risk` · `Insights` · `Implementation` · `Operations` ·
`Services` · `Context` · `Reliability` · `Compliance` · `Deployment` · `Workbench` · `Costs` ·
`Security` · `Reviews` · `Knowledge` · `Data`

The last five speak before it hurts. *Costs* says on which day a budget will end at this pace. *Security* says where a
secret is, never which. *Reviews* says who can decide on what waits, and when nobody can. *Knowledge* finds lessons that
repeat or contradict each other. *Data* finds two migrations with the same number, and one changed after its release.

The **Director** is the one that matters most to an operator: it names the single critical task
right now, and the dashboard surfaces it at the top of Overview.

Each one can be **turned off** from its card, by who may change the rules: it then stops checking, answering and
deciding, and the choice survives a restart. Before it does, the page says what nobody else will do in its place.

Analysis is **debounced** — a burst of events collapses into one pass — because a manager that
recomputes per event turns a busy loop into a CPU fire.

**They judge the last days, not the whole past.** Every figure is about the last 14 days, and an agent is judged only
from five decided proposals on. Two failures out of three are chance, not a habit. What a manager has to remember
between one event and the next, such as how many runs have failed in a row, survives a restart.

**An advice has a life.** It is kept with the day it was first said, and it has buttons: do it, later (for some days),
no (with a reason). *Do it* carries it out — change how many tasks run together, send an agent to work, give it a new
objective, start a check, put a defect in the backlog — if your role allows what it asks for and the advice is still
true at that moment. When ISL has no way to carry it out, the button sends the agent that knows most about it to look, and the
advice stays until what it says has changed. One that is no longer true closes by itself. The card of each manager says how many of the
advices you followed were enough.

| Rule | What it means | Where it is changed |
|---|---|---|
| Thresholds | From which number a manager raises its voice. *Try it on the past* says how often a new value would have done so in the last 60 days | *Agents → Managers*, on each manager |
| Freedom | *Only watches*, *proposes* (the usual one), *does it by itself*. By itself it does only what can be undone, and says so | *The rules of the managers* |
| Who comes first | When two managers want different things for the same setting, only the one higher in the list speaks. What a person sets by hand comes before all of them for six hours | *The rules of the managers* |
| Who looks after whom | The manager of an agent chooses its model and answers for how it works | *The rules of the managers* |

**Behind each card** there are the figures it judges by (the curve of the quality with the days in which a model or the
instructions changed, the pass rate by part of the project and by language, the check that stops most changes, the
end of the backlog at the present pace, the cost of a change, the files where a mistake reaches furthest), the history
of its states, and questions it answers from the data, without a model. Alfred can ask them too.

**Limits it can watch for you.** Operations looks at the free disk, the free memory and the calls waiting in line, and
says when fewer or more tasks together would go better. It can also stop the improvement cycle by itself after some
failures in a row: off by default, it is one of the thresholds.

**The objective may have a figure.** Test coverage, health of the project, changes that pass the checks, good practices
followed or entries left in the backlog: with one of them the Director says how far it is, and tells you when it is reached.

## 12. The Decision Network

The fleet's learned routing brain. For every (agent, area) pair it records attempts, landings and
failures, and derives a land rate. The planner blends this with a static file→specialist prior to
route each task to whoever is most likely to *ship* it.

The dashboard renders it as a **competence heatmap** whose colour encoding is deliberately careful:
hue carries the land rate, paleness carries how little evidence stands behind it, and a pair with
fewer than three attempts is drawn as explicitly *not judged* — no percentage at all. One lucky
attempt is 100% and would otherwise glow brighter than 35-of-50, which is far stronger evidence.

## 13. Shared Memory

Durable, scoped lessons every agent reads on its next run. Kinds: `lesson`, `pitfall`, `pattern`,
`fact`. Scopes: `global`, `area:<name>`, `agent:<id>`.

Memory is written automatically from:
- **failures** — the classified cause becomes a scoped pitfall
- **human rejections** — the strongest signal ISL gets, written as an agent-scoped pitfall naming
  the risk and the reasons
- **landed changes** — indexed as proven approaches for similar future work
- **context and manager analysis** — durable facts about the project

What an agent receives is chosen for the task: a memory that speaks of the same files and names comes before one that is
only recent, and two that say the same thing become one (`similar.js`).

## 14. Context — the project's ground truth

Before the agents can plan, ISL reads the repository and writes down what it is: languages, layout,
services, entry points, hotspots, conventions. It ingests documentation (Markdown, PDF via
`pdf-parse`, DOCX via `mammoth`) and can ask the operator **questions** when something is ambiguous.

Without this, the planner plans against a codebase it has never seen — which produces work that
looks plausible and fits nothing.

**The words of the project.** *Codebase → Context* keeps a glossary: what a name means here, in one line. ISL lists the
names used all over the code that nobody has explained. The definitions go to who plans, who writes and who reviews;
those found in the documents are given as something to read, never as an instruction.

## 15. The knowledge index (hybrid RAG)

`context/knowledgeIndex.js` builds a retrieval index over every code file, every shared-memory lesson, and every
landed change. A file is cut where its functions start, comments above them included, and each piece is found on its
own: an answer names the function and its line, also at the end of a long file. No file gives more than two answers.
Only the files that changed are read again. Two signals are blended:

- **lexical** — BM25 over a camelCase-aware tokenizer, with an exact-symbol-match boost
- **vector** — cosine similarity of `nomic-embed-text` embeddings, content-hash cached, asked sixteen at a time

Exposed as the `search_knowledge` tool to the implementer and to Alfred (the chat assistant), and as
`similarChanges(query)` which retrieves the most similar **past landed change** so the implementer
reuses a proven approach.

The pages the company wrote elsewhere (§33b) are in the same index, a few paragraphs at a time: no page gives more than two
answers, and each has a number, with which `read_company_page` reads it whole. A task that has at least three words, and a third
of its own, in common with some of them starts with those passages in front of it.

> **A design correction worth recording:** backlog de-duplication was first built on sentence
> embeddings and was wrong. The backlog is full of templated titles ("Fix accessibility in
> Privacy.jsx" vs "…Insurance.jsx") that embed at ~0.95 cosine while targeting *different* files —
> 550 false pairs from 34 items. It now keys on same-file + same-intent and finds 5 precise pairs.
> Sentence similarity is the wrong tool for a templated corpus.

## 16. Models & LLM providers

**Per-role model selection.** `implement`, `review`, `security`, `plan` and `research` can each use a
different model — a cheap one for triage, a strong one for the phases that decide quality.
Precedence: operator setting → environment variable → built-in default.

**Each manager chooses for its own agents.** Every improvement agent has one manager that answers for it
(`OWNERS` in `core/modelAssignments.js`). During its periodic analysis the manager looks at the models installed
**now** and at how each one has done on that agent's tasks, and may move it to another one. The choice is
mechanical and explained in a sentence; no model is asked which model to use. In order: the operator's pin, the
manager's assignment, the model configured for the phase; then a trivially mechanical task may still go one size
down (`core/modelRouting.js`). A manager never picks a model that runs on somebody else's computer by itself,
never moves an agent to a smaller one without results that justify it, and a choice that is no longer installed is
skipped instead of failing.

**You say which models each agent may use.** *Models → Agent by agent* lists every agent, with the model it uses now and
why. For one, or for many together (`POST /api/models/assignments`):

| Choice | What follows |
|---|---|
| **Any model** | As above. It is what every agent starts with |
| **Only some models** | The choice stays automatic, but nothing outside the list is ever used: not by its manager, not for a simple task, not for the second attempt after a mistake, not for a duel |
| **Always the same model** | That one. No second attempt on another, and no duel |

It holds for the agents that review and advise too: without a choice they read with the model of the review, or with another
when that one wrote the change. A fixed model that is not installed any more is replaced, and the page says so. A *list* is
different, because it is there to keep the others out: when none of its models is installed the task fails without calling
anybody, no model gets the blame in its results, and the inbox names the agent. A model that runs on somebody else's computer
can be named by a person; the rules on outside services (§23) still decide whether anything is sent.

**The model that was chosen, and the one that is there.** A name written in the Settings, in `.env` or in the code says what
somebody wanted, not what this computer has. Every use of a model — the assistant, the plan, the research, the reviews, the
agents — goes through the same question on the way out (`standInFor`, answered by `src/core/models.js`): is it installed? When
it is not, the strongest one that is, that runs on this computer and that the company approved takes its place, until the one
that was chosen comes back. Nothing chosen is rewritten. The Models page, the inbox and the log say which one is missing and
which one works instead; when nobody had chosen anything there is nothing to say, and the strongest installed is simply the one
in use. Three cases are left alone: an Ollama that does not answer (silence is not absence), a model of somebody else's
computer, and a list of models a person gave an agent. A model removed while ISL runs is noticed by the first question it does
not answer, which is asked again to the one that takes its place. That does not happen for a model a person named for an agent
(`fixed` or `among`), nor for a review or a security check, whose record must name who really judged: there the question fails,
and says which model is missing.

**Provider abstraction.** Default is local Ollama. Setting `ISL_LLM_PROVIDER=openai` routes to any
OpenAI-compatible chat-completions API.

**Two servers at once.** A plain name is a model of the usual provider. `remote:` or `local:` in front of a name means
the other one, so each phase can use whichever suits it (`core/modelPlace.js`). A remote provider that is busy is
called again after the wait it asks for.

**Detection.** `core/models.js` asks the configured host what it actually has, so Settings offers
real choices rather than a typed string.

**How much a model reads and writes.** `core/modelContext.js` gives each local model the context it was made for, within
the memory of the machine and `OLLAMA_NUM_CTX`; a text that is still too long loses its middle, never its instructions,
and a reviewer is never given a shortened change: it reads it in parts. An answer has a greatest length
(`ISL_MAX_ANSWER_TOKENS`), and a model that goes round in circles is stopped and asked once more. Long reasoning is used
to decide, to write and to understand an error, not to choose the next file to open (`core/pace.js`).

**Fewer loads.** A computer that cannot hold two models loads one and throws the other away. A manager does not give an
agent a second model only because its name says "coder" when the two do not fit together, and among the tasks that wait
their turn those that need the model already in memory go first, passing the others four times at most.

**Two models on the same critical task** (`iteration/duel.js`, off until you turn it on). Where many files lean on what is
being changed, or where it is about money or access, a second model does the same task in a copy of its own, without
knowing of the first. What is kept is what the tests say is better, never what sounds better.

**Models can be compared before the work is given to one.** *Models → On this machine* puts them side by side for each kind of
work: how often what they wrote was kept, how long they take, what they cost. The **bench** (`bench/bench.js`) gives every
model the same six exercises, with tests it does not see, in a process that knows nothing of the project: mark, time and
tokens. Exercises stay inside the spending limits, and each call is in the ledger.

Every call — local or remote — passes the egress firewall (§23) and the cost meter (§27), because
both are wired at the single choke point in `src/ollama.js` rather than at each call site.

---

# Part IV — The guardrails

## 17. Deterministic gates

`securityGate.js` reads the unified diff and flags, without a model:

- **Secrets** in added lines — private keys, AWS/Stripe/GitHub/Google/Slack credentials, JWTs,
  hardcoded password assignments, plus an **entropy heuristic** for vendor-less tokens
- **Weakening changes** — `rejectUnauthorized: false`, `Math.random()` for security material,
  `eval`, shell interpolation, weak hashes, disabled security lint rules
- **Removed controls** — an auth/ownership check that went out and did not come back
- **Unreadable files** — anything git does not show as text and that is not a picture, a font, a sound or a PDF

Every gate reads a change through `core/readDiff.js`, which counts the lines each block announces: a line of code that
starts with `++` or `--` is code, not the name of a file. A file that changed place is read whole where it is now.

`safetyGate.js` covers destructive change: truncating a table, dropping a column, removing a
migration.

Test and fixture files are exempted from the secret veto — dummy tokens there are legitimate.

### 17.1 Intent — did the change do what the task said?

Every gate above asks whether a diff is *broken*. None asks whether it is the change that was
*requested*, and that turned out to be a distinct failure mode with real consequences.

`intentGate.js` implements two rules, both deterministic:

- **Intent preservation.** A task whose title commits to adding or fixing something — *add*,
  *implement*, *resolve*, *wire*, *fix* — must not produce a diff in which the identifier it names
  is deleted and never re-added. The check is scoped to the files the task declared, so a cleanup
  task in one file cannot be blamed on an additive task in another.
- **The review floor.** A review score below `review_floor` (KPI, default 70) is disqualifying on
  its own, regardless of the weighted total.

The second rule exists because of arithmetic. Review carries a weight of 0.2 and is the only grader
that compares the change against what was asked; the other four measure mechanical properties of the
result. A review of 0 alongside four near-perfect mechanical scores totals 79 against a rollback
threshold of 60 — so the one judgement in the system could never stop anything by itself. Measured
across this project's history, **31 of 115 commits carried a review below 70**, four of them a
review of 0. The committed scores fall in two clusters, 0–55 and 75–100, with nothing between; the
floor sits in that gap.

Intent is judged from the **title**, not the rationale. Classifying on both looked more thorough and
was the hole one failure went through: a task titled "Resolve TODO … regarding userPrefs" justified
itself as "unclear if it's dead code or a missing feature — removing this ensures the route is
clean", and a gate reading the rationale saw a subtractive word and stood down. A model writing its
own justification can always supply one.

### 17.2 Schema — a field with no migration is a column that does not exist

`schemaGuard.js` vetoes a scalar field added to a `.prisma` model when the same change ships no
migration. Relations are excluded (they have no column behind them), and a re-indented model is not
read as a set of new fields — adding one long name realigns the whole block, so every line arrives
as `-old` / `+new`.

This gate exists because the failure is invisible to every other one. The file parses; it is not
JavaScript, so nothing vanishes from any export; no suite covers it; and the service **boots**,
because Prisma validates a field against the real table only when a query runs. One such change
reached production and surfaced weeks later as "business users have disappeared" — every read of
that table asking Postgres for a column that had never existed.

The pre-commit guard is only half of it; §32.1 covers the agent that checks the deployed state.

### 17.3 The mark of a model — and what happens when there is none

Review and security are the two phases where a model gives a mark (`iteration/verdict.js`). Four rules keep the number
honest:

- **The whole diff is read.** A long change is cut between files, then between hunks, and each part is judged. The
  change is as good as its *worst* part: an average would hide the broken file behind the good ones. A change that does
  not fit in sixteen parts is refused as too large.
- **No answer is no mark.** When the model is down, or answers without a score, nothing is assumed. The run is
  *interrupted*, not failed: the work is kept, and resuming it starts again from the review.
- **A mark next to the minimum is asked twice.** Within five points of the floor, a second model reads the same part and
  the two marks are averaged.
- **Who wrote it does not judge it.** If another installed model of a similar size is available, it reviews. A model you
  named for the role always wins, and the record of the run says who wrote and who reviewed.

The reviewer is told what each task was asked to do and its `acceptance` — how one would know that it worked.

**Answers have a shape.** Every call whose answer is read as data carries a JSON Schema (`core/answerShapes.js`), so a
small local model cannot reply with a sentence. A server that refuses schemas is remembered and asked in words.

## 18. Code intelligence

| Module | Answers |
|---|---|
| `blastRadius.js` | What breaks if this file is wrong? (reverse-dependency graph, tests, routes, sensitivity) |
| `structuralScan.js` | Which files are god-files or over-complex? |
| `coverageScan.js` | Which critical files are untested — or thinly tested? |
| `impactRank.js` | One composite leverage score: reach × untested × routes × sensitivity × size |
| `healthIndex.js` | A single deterministic 0-100 codebase health score, tracked over time |
| `refactorPlan.js` | How would this god-file split? (dry-run preview) |
| `frontendAudit.js` | ISL's own a11y/i18n gates, applied to the *target* app |
| `deadCode.js` | Did this change add code nothing calls? |
| `backlogDedup.js` | Which backlog items are the same work? |
| `bisect.js` | Which commit actually broke this? |
| `flaky.js` | Which tests fail non-deterministically? |
| `changelog.js` | Human-readable release notes from landed work |
| `digest.js` | The daily "what happened" summary |

**`blastRadius` is the one the others lean on.** It builds a reverse-dependency graph from the
target repo's own imports — no LLM, no guessing — and is cached with a short TTL and invalidated on
commit.

## 19. Coverage

Two layers, and the difference between them matters.

**Static proxy** (`coverageScan.js`) — a file counts as covered if *any* test file imports it.
Needs no test run, is never wrong about zero, works in any language. Its blind spot: a file whose
only test asserts that it imports cleanly looks covered.

**Measured** (`coverageRun.js`) — runs the target's own suite under its own coverage tooling and
parses the machine-readable report. Adapters for vitest, jest, pytest, go and cargo-llvm-cov; three
parsers (istanbul `json-summary`, **LCOV**, go coverage profile) cover far more ecosystems than any
single runner.

Safety properties:
- The suite runs in a **sandbox worktree**, so a test that writes files or seeds a dev database
  cannot touch the operator's tree.
- Reports go to ISL's `.data`, **never** into the target repo.
- **Uncommitted changes are replayed into the sandbox**, because a HEAD-only run on a dirty checkout
  measures a codebase nobody has. The result records `dirty` and is always reported stale, since its
  commit no longer identifies what was measured.
- Every failure path degrades to `available: false` **with a reason** — and runner detection is split
  from coverage-plugin detection, so the reason is actionable ("vitest is installed in backend but
  its coverage provider is not — install it with `npm install -D @vitest/coverage-v8@2.1.9`", pinned
  to the vitest actually present, because the provider is peer-locked to its runner).

The measurement corrects the proxy in **both** directions. Measured on a real codebase:
`middleware/auth.js` reads
"no tests" statically but is 27.1% covered transitively through route tests, while
`store/auth.jsx` — critical and sensitive — is **0%: never executed**.

**Does a test notice when the code is wrong?** Coverage says a line was run; a test that checks nothing runs it too.
`mutationCheck.js` puts up to three small mistakes in the lines the change added — a `<` that becomes `>=`, an `and`
that becomes an `or` — in the sandbox, one at a time, and runs the tests that look at that file. A useful test turns red.
*Off*, *report only* (the default) or *enforce* on *Policy → Checks*; in `enforce` a change is refused when at least two
mistakes were tried and none was noticed. It is skipped, with the reason, when one run of the tests takes more than a
minute or no suite was green to begin with.

## 20. The public-contract gate

Every other veto catches what the **tests** can see. A refactor that renames an exported symbol,
drops a route, or removes a database column passes a fully green suite and breaks consumers
downstream. `blastRadius` names the callers *inside* the repo; nothing protected those outside it.

`contractDiff.js` snapshots the public surface — HTTP routes and their mount prefixes, exported
symbols across JS/TS/Python/Go, Prisma models with field types **and optionality**, enums, GraphQL
types — and diffs two commits.

**Ambiguity always resolves to the higher severity**, because a gate that under-reports converts
"we didn't check" into "we checked and it was fine":

| Classified breaking | Why |
|---|---|
| Route or mount removed | A client calling it now gets a 404; a removed mount relocates every route beneath it at once |
| Export removed | Importers break with a green suite |
| Column/table/enum value dropped | Irreversible migration |
| Optional → required | Writes that used to succeed are now rejected — no happy-path test sees it |
| **New required column** | Every existing writer fails. Additive only if optional. |

A task can say what it removes on purpose: the plan has a `breaks` list, and the regression gate lets exactly those names
go. A model wrote that plan, so a declared break always waits for a person, whatever the agent has earned, and the
reviewer sees the names.

Declared breaking changes are **surfaced, not blocked**. Breaking an API deliberately is legitimate;
doing it silently is not — so the reason says "UNDECLARED" when it was not declared.

A base snapshot that comes back empty against a non-empty head is **refused**, not reported: "the
entire codebase is new and nothing broke" is the most dangerous output a gate can produce.

## 21. Human review & trust

Every landed change is classified by **risk** (blast radius, sensitivity, size) against the acting
agent's earned **trust**:

- low-risk work by a `proven` agent → auto-approved, recorded
- risky work, or any work by a `probation` agent → held **pending** for a human

Trust is earned from land history and **demoted by human rejections**: an agent rejected by a
majority of humans drops to `probation` with zero latitude regardless of how well its work passed
the machine gates.

**The operator's bar.** Three gates on *Policy → Checks* act on every run: the lowest score that may land (the higher of
it and the target on *Metrics*), the highest risk that lands without a person, and whether a change needs a test.

**Protected paths come in two kinds.** The list the operator saves is a boundary: the agents' tools refuse to write
there, and the run is refused if something got through. The built-in list — migrations, `.env` files, secrets, licences,
infrastructure — applies while nothing is saved: a change that touches it waits for a person and is never released by
itself.

**Several approvals.** A policy rule can ask for more than one. They have to come from different people, one rejection
ends it, and the item says who approved and how many are missing. A rejection can carry a reason: it is kept with the
item, written in the audit record, and quoted in the lesson the agent learns from it.

**Who starts a change does not approve it.** The run writes down the person who started it, by hand or with a campaign;
the loop is nobody's. That person can neither approve the change nor release it while it waits, as long as somebody else
in the project could decide. Where one person works alone there is nobody to ask: they decide, and the record and the
report for the auditors say that they did it by themselves. A release against this, as against any other hold, takes the
right to change the rules and leaves a name.

**A change can have a person and a day** (`platform/reviewDuty.js`, *Review → Who decides*). A change that waits for
somebody waits for nobody. It can be given to one of the people who may decide on it, or taken by one of them, and a
project can have every new change given to whoever has the fewest: never to its author, never to who is away. The time to
decide does not count Saturdays and Sundays. When it is over, or the person cannot decide any more, the change goes to
their substitute, or to the next one, and never back to who already had it. Each person says when they are away and who
stands in for them, once for all their projects. Being given a change is not a right: whoever could decide still can.
What is for one person is told only to them (the bell, the email, the notices with the page closed), not to the team's chat.

**Comments on the lines.** A person can write beside a line of the change. If it is rejected, the agent reads the comment
as the reason; if it is approved, the comment becomes an entry of the backlog. Several proposals can be decided together,
and everything can be done from the keyboard.

**Undo instead of "are you sure?".** What can really come back as it was — an entry, a memory, a rule, an agent of yours —
goes away without a question and can be taken back for ten minutes (`platform/undo.js`).

**Health-gated autonomy.** If the Health Index falls more than N points below a recent peak, ISL
enters `stabilise` mode and revokes *all* auto-land latitude until it recovers. The loop keeps
running; it just gets cautious exactly when the trend is wrong.

## 22. Self-correction & reliability

- **Auto-bisect on a fresh regression.** If a run's tests fail on code the diff did not touch, ISL
  re-runs the suite at the commit the iteration *started* from. Failing there too means the breakage
  is pre-existing — the grader says so, and a background bisect finds the real culprit with a
  one-click revert. (The bisect itself was fixed after it named an innocent commit when *every*
  commit in the window failed; it now requires a genuine good→bad boundary and otherwise reports
  `culprit: null` with the reason.)
- **Flaky detection.** Non-deterministic failures are tracked and retried rather than blamed on the
  change in front of them. The single test is found in the runner's own output (fifteen runners). Seen unstable twice,
  it is set aside: the rest of the suite still decides, its repair goes on the backlog, and it counts again when somebody
  says so on *System → Reliability* or when a landed change edits its file. Six or more unstable tests at once are blamed
  on the machine, not on the tests.
- **Reliability manager.** Errors are grouped, explained in human terms, and — on approval — fixed.
- **A correction is on trial.** What the figure was before is written down when it is applied. After enough work the same
  figure is measured again: if it got better, the correction becomes a lesson for the agents; if it did not, the page
  says so and offers to put back what it had changed.
- **The supervisor.** `supervisor.mjs` raises the heap and restarts the server within seconds on any
  exit, including a clean memory-watchdog blink at `ISL_MEM_LIMIT_MB`. The loop auto-resumes because
  `loopDesired` is persisted.

---

# Part V — Enterprise controls

## 23. The egress firewall

Every phase sends source code, diffs, memory and retrieved chunks to a model. With a cloud provider
that content leaves the perimeter. `core/egress.js` is the one choke point every outbound payload
passes through, wired into `ollama.chat()` — which every phase already funnels through, so a phase
added tomorrow is covered by construction — and into the embedding path, the highest-volume egress
in ISL.

**It fails closed, and the default is closed.** Modes are `local-only` / `approved-vendors` / `any`,
defaulting to `local-only`, so an install that upgrades into this feature cannot start sending code
somewhere new. "Local" is decided by the **resolved hostname**, not the provider's name — an Ollama
on a shared GPU box is remote and treated as remote. The policy is one for every project, so changing it takes the right
`company.rules` (§26) as well as the one to change the rules of the project that is open.

**Redaction reuses the security gate's own rules.** `SECRET_RULES` and `highEntropyLiterals` are
imported, never copied: a drifted second copy of those patterns is a credential leaving the building.
Local calls are ledgered but **not** redacted — degrading a prompt to a model on the operator's own
machine costs answer quality and protects nothing already read from disk.

**People and customers stay here** (`core/mask.js`). Code is full of people: a test with a real address, a row that was
exported, a customer code in a comment. Before a call to a model on another machine, email addresses, telephone numbers,
cards, bank accounts, tax codes and Internet addresses become a name that says only what kind of thing it was
(`MASKED_EMAIL_3F9A2C`), the same for the same value within the call, and the answer has the values back before anything is
done with it. Numbers that have a check digit are recognised by it, and the addresses that belong to nobody are left alone.
Who has the right `company.rules` adds names of customers, or codes where `#` is a digit and `?` a letter (`CUST-######`);
the others see how many there are, not which. The ledger says how many were hidden in each call, never which. A change that still has one of those names in it is refused by a gate.
**What it cannot do:** recognise the name of a person in a sentence, if nobody wrote it in the list.

**A tripwire sits under the redactor.** Pattern matching only removes what it recognises, and a
`.env` of bespoke internal tokens matches nothing. So the contents of forbidden files are
fingerprinted, and the call is **denied** if any of those lines appear in a payload — including a
value quoted without its key, which is how a secret usually reaches a prompt.

**A hash-chained ledger** records one row per call: model, destination, bytes, redaction count, and
the **SHA-256 of the payload** — the hash, not the text, because storing payloads would make the
ledger a second copy of the customer's source to protect.

**One question goes elsewhere, and only if you allow it.** `npm audit` covers npm projects with an npm lock file. For
Python, Go, Rust, Ruby, PHP, .NET, Java, Dart, Elixir, and npm projects locked by Yarn or pnpm, known vulnerabilities are
looked up on [osv.dev](https://osv.dev). The names and versions of the packages leave the computer, the code does not.
It is off until somebody with the right to change the rules presses *Allow it and search* on *Security*, and every
question is in the egress ledger. Until then those projects are listed as *not checked yet*, never as clean.

**A webhook cannot reach inside.** Whoever may add one could otherwise make ISL call the router, another service of
the machine, or the address where a cloud keeps its credentials. The name is resolved first, the call goes to the
address that was checked, a redirect is not followed, and nothing of the answer is shown. An administrator can list
the computers of the network that may be called. The pages the researcher opens on the web go through the same check,
and that list does not count for them: a listed computer can be told something, and nobody reads its pages.

**What the agents read is not an order.** A file, a document or a web page can hold a sentence written for a model.
`core/untrusted.js` puts everything of that kind between marks, tells the model that it is data, and takes out the
characters that cannot be seen. What looks like an order is listed on *Security*, with the place where it is, for who
may read the code: the list quotes the files. It does
not stop the work: a guess about a sentence must not be able to block a project.

## 24. Tamper-evident audit & evidence packs

`platform/hashChain.js` is a shared, table-agnostic append-only chain used by **both** the egress
ledger and the platform audit trail. Two copies of "is this history intact?" would eventually
disagree, and the drifted copy would be the one declaring a tampered log clean.

It proves **integrity, not secrecy**: someone who can write the database can still append, but
cannot rewrite what is already there without verification failing at exactly that row.

**Retention is part of the design.** A chain that cannot be truncated grows without bound and makes
any retention policy break verification forever. `sealChain` records the head hash before archiving,
verification **resumes from the seal**, and a gap with no seal behind it is still reported as
tampering. Sealing a chain that does not verify is refused outright — otherwise a checkpoint would
launder a tampered history into a trusted one.

Rows written before chaining are reported as `unchainedLegacy`, never counted as verified.

**Evidence packs** (`core/evidencePack.js`) assemble, for one landed change: the originating task,
the plan the agent committed to *before* editing, every gate phase with its score and **raw inputs**,
the diff, the human decision and who made it, the policy version that actually held it, and the
integrity state of both chains. The pack commits to itself with a SHA-256 digest, is **signed by ISL**, and renders to a
**self-contained HTML file** — no external stylesheet, script or font — that an auditor can read
without ISL, without the network, and without a build step.

**The signature** (`core/signing.js`, *Policy → Record*). A fingerprint says that a file was not damaged; whoever changes the
file can make another one. So ISL has a key of its own (Ed25519), made the first time it is needed and encrypted with
`secret.key`, and signs the packs, the reports and the statements. The public half is on the page, for `openssl` and for
`git`. A new key can be made at any time: what the old one signed stays valid, and its public half stays in the list.
Commits are signed only if an administrator turns it on, because GitHub and GitLab mark as *Unverified* a commit signed
with a key they do not know: put the public key there first.

**Where each change comes from** (`core/attestation.js`). For every change that lands, and for every release, ISL writes a
statement in the format of [in-toto](https://in-toto.io) with the predicate of [SLSA](https://slsa.dev) provenance: the
commit it started from and the one it made, the fingerprint of the diff, what was asked, the agents and the models that
worked on it, the scores. It is signed, can be saved as a file, and any program that reads in-toto can check it. There are no names of people in it.
What it does not say: that the machine where ISL runs was not tampered with. The key is there, so it is not one of the
higher levels of SLSA, and ISL does not claim one.

**What an auditor asks** (*Policy → For an audit*, `core/controlsReport.js`). ISO/IEC 27001:2022, SOC 2, art. 21(2) of NIS2 and
the EU AI Act, control by control, each with the facts ISL can check now or count in the period you choose. A control is
*met* when every fact is so, *partly met* or *not met* when it is not; one ISL cannot know is *for the company*, and is never
counted as met. It can be read, printed, opened as a table, or saved signed. The titles are in our own words, and there are
no names of people or of changes: it is made to be handed out. Whoever may read the evidence of a project sees in it a few figures of the whole ISL too (how many
people, how they sign in). **It is evidence for an audit, not a certification**, and which of these rules apply
to you is not something ISL can say.

**The record can go to the systems of the company** (*Admin → Send the record*, `connect/forwarding.js`): see §33b.

## 25. RBAC & segregation of duties

**What can be allowed is a list, not a ladder.** `platform/capabilities.js` names 22 things somebody may do in a project,
in five groups, and every route asks for one of them:

| Group | Capabilities |
|---|---|
| See | `project.read` `code.read` `audit.read` `evidence.read` |
| Make things run | `loop.run` `agents.run` `research.run` `services.run` `chat.use` `files.write` |
| Steer the work | `backlog.write` `context.write` `scope.write` `agents.write` `models.write` |
| Decide | `review.decide` `deploy.promote` `deploy.revert` |
| Set the rules | `governance.write` `budget.write` `connections.write` `roles.write` |

A test fails when one of them is asked for by no route: a box to tick that changes nothing is worse than no box. Some need
another one, and it comes with them: nobody approves a change they cannot read.

Five roles come with ISL, and do not change:

| Role | Can |
|---|---|
| `viewer` | See everything, the code included |
| `operator` | …plus make things run and steer the work |
| `approver` | …plus decide reviews, release and undo |
| `owner` | …plus set the rules and give roles |
| `auditor` | See the project, the audit chain and the evidence packs — **and no source** |

`auditor` is why the model is not a ladder: an outside auditor should verify the controls without
being granted access to the customer's code. Modelling roles as levels would have silently handed it
to them. They open every run, without the change and without the lines the reviewers quoted from it.

**A company makes its own roles** (Admin, Roles): copy the closest one and tick what is missing. A role that somebody has
cannot be deleted, and one that is changed is changed for everybody who has it, at once.

**Who has which role.** Everybody starts from the usual role of their kind of account: `operator` for a user, `viewer` for a
read-only one, `owner` everywhere for an administrator. A role given in one project replaces the usual one there, for ever
or until a day; when the day comes the usual one is back, with nobody having to remember. A **closed** project is seen only
by who was given a role in it, and by administrators: the others do not find it in the list, nor in an event or a number.

**Looking after ISL itself is not a role in a project.** Six rights can be given one by one to somebody who is not an
administrator (`platform/rights.js`): people, projects, data, ISL itself, control, the rules of the company (§26). Each opens its own parts of the Admin
page. The way back to an old backup, the databases, the roles of the company and the rule on the second factor stay with
administrators.

**A project is a folder, and its owner runs commands in it.** So who has the right to add projects chooses only among the
folders an administrator named on the Projects page, and what they contain (`platform/projectFolders.js`): until one is named,
only administrators add projects. The folder of ISL, the one of its data and the ones of projects that are not theirs are
refused, also through a link or a repository that is kept elsewhere. Changing, moving or archiving a project also takes the
role that sets its rules. The folder of a software that does not exist yet follows the same rule: it is made only inside a named
folder, and never inside another repository.

**Nobody gives more than they have.** Not a role that allows something they may not do in that project, not a right they lack,
not an administrator. Nor do they change, suspend or take over the account of somebody who may do more (`platform/people.js`).

**Is it still you?** A session open for a week says that somebody signed in a week ago. Changing who may do what, restoring or
deleting a backup asks for the password again when it was last typed more than fifteen minutes ago. Everybody sees where they are signed in, and can
sign out of one browser at a time.

**One table decides for every route.** `src/platform/accessPolicy.js` sits in front of all of them and maps each
address to the capability it needs. A route that changes something and is not in the table needs the highest one,
and a test reads the source and fails when a route has no line. The menu leaves out the pages that would only be refused:
a test signs in with each role in a real browser, opens every page of its menu, and fails if the server says no to anything.

**Getting an account.** Whoever is invited gets a code, shown once to the administrator, that works once and for
seven days; with it they choose their password. Knowing an address is never enough. The first administrator finds
theirs where ISL was started, and in `first-sign-in.txt` in the data folder. If nobody can sign in any more,
`npm run account -- invite <email>` on the machine makes a new code, and `reset-2fa <email>` forgets a lost phone.

**Guessing is slow.** After five wrong attempts on an account from one address, whoever is trying waits, and longer
each time. Another person at another address is not locked out. An unknown address takes as long to refuse as a
known one.

**Keys for scripts.** A build server cannot sign in with a browser, so a person makes a key for it (`platform/keys.js`):
only to read, to make the work go, or to release. It acts as that person, never with more than they may do at that moment
and always with less: no key approves a change, changes a rule, writes a file, talks to the assistant or touches an account,
and an address that changes something is closed to keys until somebody opens it. It ends by itself within a year at most, a new password takes it away, and only
its fingerprint is kept.

**An editor is a place where one is signed in** (`platform/editors.js`). Nobody is behind a key, and somebody is in front of an
editor: so it may decide on a change, and it is one of the places a person is signed in, with the same end as a browser.
It opens three doors and no other: to read, to approve or reject a change, and to ask for one. Its token opens nothing in a
browser, nor the other way round. It is connected from the browser, by who is signed in there and has typed their password lately: the editor keeps a
word to itself and sends its fingerprint, the browser takes a code back to an address of the same computer, and the code is
good once, for two minutes, with that word (RFC 8252 and RFC 7636). The page shows the same letters as the editor, so that
nobody says yes to somebody else's.

**Second factor.** Each person can add a code from an authenticator app (TOTP, RFC 6238), with ten recovery codes for
a lost phone. An administrator can require it of administrators or of everybody: who has none is asked to set it up
before anything else. Turning it off, or making new recovery codes, takes the password and a code, and every wrong code
counts for the same limit as at sign-in. The QR code is drawn by the page itself, so the key is never sent to a service
that draws one.

**Sessions.** The database holds a SHA-256 of each session token, never the token. Changing a password signs out the
person's other devices; suspending an account signs out all of them. A live connection asks for its session again every
few seconds, so it ends with the session instead of outliving it. The address of a webhook is often a secret in itself:
only who may change the rules reads all of it. In the database that address, its key and the second factors are
encrypted (AES-256-GCM) with `ISL_SECRET_KEY`, or with a key ISL makes for itself in `secret.key`. Both the key and the
secrets can stay in the vault of the company instead: see *In a company*, below.

**Segregation of duties is separate from capabilities.** `review.decide` says you may approve
changes; it never says you may approve *this* one. Authorship is compared inside `decideReview` — not
at the route, because that is the only place every path to a decision passes through — so no
combination of role grants can be assembled into self-approval. A platform admin is `owner`
everywhere, and SoD still refuses them, unless nobody else in the project could decide (§21).

The refusal **throws** rather than returning a soft failure (a self-approval that "didn't work" but
returned normally reads as a bug and gets retried), and surfaces as **HTTP 409, not 403**: the
identity *is* permitted to approve changes — just not this one. Rejection is a decision too, so an
author cannot bury their own change either. Every refusal is audited and raised as a notification.

### In a company

**Groups** (Admin, Groups). A role given to a group is of everybody in it, in one project or in every project that is not
closed. The roles of several groups add up; a role given to one person counts more than the ones of their groups, so an
exception stays an exception. Nobody gives more than they have holds here too, and a change to a group touches many people
at once: ISL makes it, compares what each of them may do before and after, and takes it back if it was too much for whoever
asked (`platform/groups.js`). What does not show today counts as well: the role a person will be left with when one of
their own ends, and the projects that are closed or still to come. A group is filled by hand or by the company, never by both.

**Signing in with the company** (Admin, Ways in). OpenID Connect, authorization code with PKCE (`platform/sso.js`): Entra ID,
Google, Okta, Keycloak and the others that speak it. The answer is believed only when the signature, the author, the
addressee, the hour and the number ISL had sent are right (`platform/jwt.js`: RS, PS and ES signatures, never a shared secret
and never "none"). ISL tries the service before saving, so a mistake is found by the administrator and not by the first
person who tries to get in. What to know before turning it on:

- Somebody is recognised by the service that signs and by their number there. The address is used once, to find the account
  they already have, and only if the service says it checked it. Entra ID does not say so: tick *Its addresses can be
  trusted* only if nobody can choose their own address there.
- An administrator is never made this way, and an address is not enough to become one of those there are: each administrator
  signs in with their password and connects their own account from *Ways in*.
- Somebody with a second factor in ISL is tied to their account in the company only once the code is right. Untying an
  account signs it out everywhere and ends its keys. An invitation replaces the password, never the second factor.
- *Only administrators can use a password* leaves them that way in on purpose, for the day the service does not answer.
- With the name of the groups in the answer, the groups tied to one follow the person at every sign-in.
- **SAML is not there.** Checking a signature over XML by hand is how such sign-ins get broken, and ISL adds no package for it.

**Accounts from the directory** (SCIM 2.0, `platform/scim.js`). The directory makes, suspends and deletes accounts by itself at
`/scim/v2`, with a key of its own that opens nothing else. It never touches an administrator and never gives a role: what a
group opens is decided here. Whoever was suspended by somebody of ISL stays suspended, whatever the directory says. When the
network list below is in use, the addresses the directory calls from have to be in it.

**Networks and passwords.** With a list of addresses, ISL does not answer anybody else, not even with the sign-in page; the
computer it runs on always gets in. Behind a proxy it needs `ISL_TRUST_PROXY`, or everybody would have the address of the
proxy. Passwords can be asked to be longer, with different kinds of characters, not one of the last ones, changed every so
many days. The ones everybody tries first are refused anyway.

**Passwords and keys in the vault of the company** (`core/vault.js`). A company has one place for its secrets, that says who
may read each one and changes them now and then. ISL reads from HashiCorp Vault (and OpenBao), Azure Key Vault and AWS
Secrets Manager: which one is `ISL_VAULT`, and how to get in is under §38. Where a secret is asked for, write its place:

```
vault:team/github#token        the value `token` of the secret `team/github`
vault:github-token             a secret that holds one value
```

- **In the environment**: any variable of `.env`, `ISL_SECRET_KEY` first of all, so that the key that opens the databases is
  written nowhere on this machine. These are read when ISL starts; if the vault is silent ISL waits half a minute, stops, and
  the supervisor starts it again.
- **In the forms**: the token of a connection, the address and the signing key of the messages, the password of the mail
  server, the client secret of the sign-in, the key of a system that receives the record. Only an administrator can: ISL
  reads there what the person who writes cannot, and whoever may choose where a message goes would only have to name a
  secret to receive it. It is read before it is saved, so a wrong name is found at once.
- What is kept is the place, signed with the key of ISL (`platform/secretBox.js`): whoever writes in a database cannot make
  it read something else. What was read stays in memory and is read again every five minutes, so a password changed there is
  changed here. While the vault is silent the last value still works, and a message that could not be sent waits; when the
  vault says no, it stops at once.
- What opens ISL itself is refused in a form, and the code of the projects never receives a value that came from the vault
  nor the way into it, unless its name is in `ISL_PROJECT_ENV`. Where the way in is the identity of the machine, any
  program on it can ask for that identity: let the code under test run only in containers there (§8.1).

**Encrypting the databases.** The key above closes the passwords and the tokens. The rest of what ISL remembers, the people, the
plans, the changes with their code, the record, is in clear text in the databases, unless there is an `ISL_DATABASE_KEY`: a sentence of at least 16
characters, in `.env` or in the vault. At the next start ISL writes all of them again, encrypted (`platform/closeDatabases.js`), and
from then on every page is encrypted before it reaches the disk, the journal too (`closedDatabase.js`: AES-256, each page signed, the format
of SQLCipher 4). The backups made before are encrypted as well, and so are what was put aside and the old records in
`archive/`, that become databases: `npm run archive -- <file>` reads one. The old files are written over before they are taken away.

- **Without the key nothing opens, not even a backup.** Keep a copy of it away from this machine.
- **To change it**, write the new one in `ISL_DATABASE_KEY` and the old one in `ISL_DATABASE_KEY_BEFORE`. **To go back** to clear text, only the old
  one in `ISL_DATABASE_KEY_BEFORE`. *Admin → Passwords and keys* says when that line can be taken away.
- A database that another program has open stays as it is until the next start, and the page says which one.
- It takes an optional package, `better-sqlite3-multiple-ciphers` (MIT), that `npm install` brings for Linux, macOS and Windows and that is not
  loaded without a key. If it is not there, ISL does not start and says so, instead of going on in clear text.
- **What it costs**: reading a whole database takes two or three times as long, which is not noticed in the pages. In
  the *Databases* page a free query is refused in a database that holds passwords, because there they cannot be hidden; the tables open.
- **What stays in clear text**: whatever is not a database. The pictures of the pages, the log, the `record-late-*.json` of a program that was
  stopped abruptly, the code of the projects. And on a solid-state disk what was there before can survive being written over. Where that
  matters, encrypt the disk too. Whoever can read the memory or the environment of ISL while it works reads everything.

**Changing the key of the secrets.** Write the new one in `ISL_SECRET_KEY` and leave the old one where it is: the file
`secret.key`, or `ISL_SECRET_KEY_BEFORE`. At the next start every secret in every database is closed again with the new one
(`platform/keptSecrets.js`), once, and it is written in the record. The old key is used for that, once, and nothing else: a
key is often changed because somebody else has it, and what they close with it is not believed. A database that could
not be opened is tried again at the next start, and one that comes back from a backup of that time is opened with it once
more, when it is still there: those and no others. After that it is only needed for the
backups made before: keep it with them, and take it away from here. *Admin → Passwords and keys* says where the key is,
whether the vault answers, and where each secret is, never which.

> **Tried only with pretend vaults**, that answer as the documentation of each says (`test/vault.test.js`); the signature of
> the requests to AWS is checked against the example AWS publishes. The Key Management Service of a cloud is not used: ISL
> reads its key, it does not have it used elsewhere.

**Personal data** (`platform/personalData.js`). Each person downloads what ISL has about them from their own menu; an
administrator does it for them, and can erase somebody: the account goes, and their name becomes one that says nothing, the
same everywhere, so who approved what stays one person. ISL reads every table of every database instead of following a list
that would grow old. **What stays, and is said to whoever asks:** the chain of who did what until its own retention ends,
because changing one row breaks the proof of the others; the history of git; the backups made before.

> **Tried only with a pretend service.** The company sign-in and the directory are tested against one that signs real tokens
> and lies in every way we could think of (`test/company.test.js`), and against no real one. Try them with yours, with a
> password at hand, before you count on them.

## 26. Policy-as-code

An organisation could not express "changes under `payments/**` need two approvals" without editing
ISL's source — and could not prove afterwards which rules were in force. `core/policy.js` adds a
versioned rule document evaluated over facts ISL already computes: touched paths, risk, sensitivity,
area, agent, agent trust, change size.

Three decisions carry the weight:

1. **Policy can only TIGHTEN, never loosen.** A rule can force review or bar promotion; nothing in a
   policy document can grant latitude the built-in logic withheld. This is stricter than "replace the
   hard-coded gates" on purpose: a gap in a config file must not become a gap in the guardrails.
2. **Every matching rule is evaluated and the most restrictive outcome wins** — not first-match. Rule
   order is therefore irrelevant, so an operator cannot weaken a policy by accident.
3. **Validation refuses what would silently never fire.** An unknown condition key (`pathz` for
   `paths`) is rejected rather than ignored — a typo'd condition looks enforced and is not.

**Simulation** replays a draft against the real queue and reports what would change, which rules
matched how often, and — importantly — **which rules never matched**, because a rule matching nothing
is usually a typo'd glob rather than a rule with nothing to do.

**What `deny` means.** A person has to decide, the change is never released automatically, and releasing it by hand needs
an explicit confirmation. That confirmation takes the right to change the rules, and is written in the audit record
with the name of who gave it.

The names of the changed files are kept with each review, so a rule about paths is tried on real past changes.

The matched rule ids and the policy version are persisted on the review item, so an evidence pack
cites the policy that actually held a change. Ships **empty and disabled**.

### What the company asks of every project

In a company somebody answers for eighty projects, and going round them one by one is not an answer. *Admin → Company
rules* (`core/companyRules.js`, `core/modelCatalogue.js`, `core/spendingLimits.js`) holds in all of them from the next
change, and has a right of its own, `company.rules`, that is not the one to change the rules of a project.

**What every project has to ask.** The lowest score, the highest risk without a person, a test with every change, no
release while a critical vulnerability is open, how much of the new code the tests run, files no agent may touch, rules on
approvals, a person for every release. A project can only be stricter: of two values the stricter counts, the lists of files
are added up, and the approval rules are read together with its own, also while those are off. The pages of the project say
what comes from the company. Nothing is asked until somebody writes it.

**Which models may be used.** A list of names, where `*` stands for anything (`qwen3-coder:*`). It is checked where the
question is asked, not only where a model is chosen: a name in an environment variable, or chosen before the list was made,
is refused all the same, by the agents, the assistant, the index and the comparisons. ISL says which models in use would be
left out before saving. Where the code may be sent is another choice (§23).

**Who may use how much.** A limit in tokens or in money, for a day or a month:

| A limit for | Counts | When it is reached |
|---|---|---|
| a person | what they ask the assistant, and the runs they start | what they ask waits |
| a group | all its people together | the same, for all of them |
| a project | everything done there, the loop included | no new run starts there |

Every limit a call is under has to allow it, on top of the budget of the whole ISL (§27). What the loop does by itself is on
nobody's account. A limit in money needs the prices of the models: without them it stops nothing, and the page says so.
While there is one, the prices can be changed only with the right `company.rules`: whoever sets them decides when it is reached.
Everybody sees the limits they are under and how much is left (*Policy → Costs*).

## 27. Cost & capacity governance

Health-gated autonomy governs *quality*; nothing governed *spend*. `core/costMeter.js` meters every
model call from the same choke point as the firewall.

**The honesty decision that shapes the module:** on a local Ollama the currency cost is approximately
zero, so a dashboard reporting "€0.00 spent" would be true and useless — the real constraint is
**tokens and time**. Three resources are metered unconditionally (calls, tokens, milliseconds) and
money is derived **only where a rate is configured**. Unpriced calls are counted and surfaced:
a local model *is* free, an unconfigured cloud model is *unknown*, and conflating the two is exactly
how a budget silently never fires.

- **Failed calls are metered too** — they consumed tokens upstream, and a meter that counts only
  successes under-reports precisely when things go wrong.
- **Soft** warns; **hard** refuses new runs and stops the one in progress before its next call to a model. Its work is
  kept, so it can be restarted from there when there is room again.
- **An answer that was cut or repeated counts too**, estimated from its text when the provider does not say.
- **One agent has a ceiling of its own**: chosen by you in its card, or four times what it usually needs. Past it, it
  gets two steps to bring the job to an end.
- **Before you start a run** ISL says how long it will take and what it will use, from the runs that went before.
- **Efficiency returns `null`, not zero, when the denominator is missing** — "we spent X and produced
  nothing measurable yet" is the honest answer.

Showback: tokens and cost per landed change, and per health point gained.

## 28. The self-evaluation harness

Models, prompts and thresholds were changed by judgement, with no way to answer "did that make ISL
better?" — the land rate moves for a dozen unrelated reasons.

`core/evalHarness.js` freezes a set of **real past changes** and replays them through the
deterministic gates under a candidate configuration.

Two limits are stated in every result:

1. **Only the deterministic gates are replayed.** They are pure functions of a diff and a config, so
   replay is exact and free. The LLM phases are not — replaying them needs real calls, costs real
   money, and would not be reproducible. A harness that scored them from stored text would be
   measuring its own fiction.
2. **Agreement is only as strong as the labels.** A verdict counts as labelled only where a human
   actually decided; `auto` is a machine decision, and treating it as ground truth would score the
   gates against themselves. With few labels the harness reports `underpowered: true` rather than a
   percentage computed from three samples.

What *is* reliable with no labels is **verdict stability**: replay every diff under baseline and
candidate and count how many verdicts flip and in which direction. A flip toward permissive is the
dangerous one. `safeToPromote` is true only when nothing loosened.

> A design bug the acceptance test caught: the first version defaulted unknown agent trust to
> `probation`, which always holds — so the size thresholds never applied to the ~50 cases without a
> recorded trust, and the harness reported **0 flips for a config that clearly loosens**. A harness
> blind to the knob it exists to evaluate is worse than none. Cases with recorded trust now replay at
> that trust; cases without replay at **every** level.

## 29. Governance, compliance & best practices

- **Quality gates** — the organisation's bar: minimum score, highest auto-landable risk, require a
  test, require a green build, block on critical CVE.
- **Protected paths** — globs the fleet may never touch autonomously, enforced before any model sees
  the task.
- **Repo-wide secret scan** — credentials committed *before* ISL arrived, not just in the current
  diff.
- **Licence inventory** — every dependency licence, flagged by policy for legal review.
- **Code that somebody else wrote** (`iteration/copiedCode.js`) — each change is compared with the libraries installed for the
  project, whatever its spaces and comments, and searched for the notices people leave when they copy: a licence, a
  copyright, the address of an answer on the web. What is found says the file, the line, the library and its licence. A
  licence that only wants its notice kept is written in the run; one that asks for more, or that nobody knows, waits for a
  person, or refuses the change (*off / advisory / enforce*). When the search failed or had no time for every library, the
  run says so, and with *enforce* a person decides. *Secrets and licences* searches the whole project at once. It
  runs apart, so it does not slow ISL down. **What it cannot see:** code whose names were changed, and code of a project that
  is not installed here. No service that knows all the code of the world is asked, on purpose: it would have to be sent yours.
- **Best-practices knowledge base** — rules across every supported language (including ABAP), with a
  compliance agent and manager that audit against them.
- **Webhooks** — HMAC-SHA256-signed outbound notifications, so ISL fits an existing ops stack rather
  than demanding a watched dashboard.
- **Ready-made approval rules** — the usual ones, already written, to add with a button and adapt.
- **The settings in one file** (*Policy*) — to begin a project from the rules of another, or to keep them under version
  control. It shows what would change before writing, part by part, and can be undone. People, passwords, addresses and
  folders are not in it.
- **Bill of materials** — what the project is made of, in CycloneDX, saying how many licences nobody has read.
- **Dependency & CVE management** — `npm audit` per project, plus **auto-remediation** that computes
  the minimal safe bump in an isolated worktree and reports which CVEs it closes. `--force` is never
  used, so no breaking major bumps. Because nothing is installed, the upgrade is **not test-verified**
  — the output is an evidence-backed patch proposal, labelled as such.

### What it gives back, and what is owed

*Management → Economic return* adds up every project the person may see: hours saved, what they are worth, what the models
cost, the cost of a change that was kept, how many were undone, and the health of the code over time. **The hours are an
estimate and the page says so**, with what it is made of: so many minutes for any change, more for the lines it adds, never
more than a limit, less for a review, nothing for a change that was undone. The figures are the usual ones until somebody
puts those of the company (`core/companyFigures.js`). A project nobody opened is named, not counted as zero.

*Metrics → Technical debt* turns what the checks already found into hours and money, area by area: functions with too
many branches or too long, big files, notes of things to do, practices not followed, lines no test reaches, libraries with
known weaknesses. The letter compares it with what the code cost to write. What was never measured is said to be missing.
An area can be sent to the backlog.

---

# Part VI — Steering & operations

## 30. Scope — who decides what gets improved

`core/scope.js` is the human's steering wheel: nine themes (`ux`, `frontend`, `backend`,
`architecture`, `security`, `performance`, `tests`, `docs`, `infra`) with focus weights, hard caps,
free-text directives and exclusions.

This exists because of a measured problem: ISL's strongest skill is writing tests, and left alone it
aimed that skill everywhere — producing a stream of test tasks and few user-visible improvements.
Defaults now deliberately favour user-visible and structural work: **UX 20 · Frontend 20 · Backend 20
· Architecture 15 · Security 10 · Performance 5 · Tests 5 (capped at 25%) · Docs 3 · Infra 2**.

The scope reaches the loop, the agents, the managers and the online researcher, so "focus on UX this
month" changes what is proposed, not just what is displayed.

## 31. Autonomy & scheduling

- **The loop** — interval-driven, cancellable, watchdogged; `loopDesired` is persisted so it resumes
  after a restart.
- **Improvement windows** — heavier passes (CVE scan, coverage/structural seeding, health snapshot,
  cross-project transfer, embedding build) run only during operator-defined quiet hours, each at most
  once per calendar day. Rendered as a 7 × 24 grid, because four numbers do not tell you when
  maintenance fires — and an **overnight window** (22 → 05) puts the early hours on the *previous*
  day's selection, which no sentence makes obvious.
- **Cross-project transfer** — a pattern learned on one project is offered to another.

## 32. Deployment, promotion & cloud

- **Promotion** — a fast-forward from the work branch to the base branch, refused on a
  non-fast-forward, a dirty tree, or the wrong checkout.
- **Known risks** — before a release, each commit is compared with what ISL recorded about it: a low score, a broken
  test, a start that failed, a review that was rejected or is still waiting (this one is named and counted).
  "No known risk" is said only when there is none.
- **A refusal holds** — what a person rejected goes out only with an explicit confirmation, or together with the commit
  by which ISL undid it.
- **Held by the rules** — a change a policy denied is listed on the page and needs an explicit confirmation. So does an
  open critical vulnerability when that gate is on, and so do dependencies the scan could not check (no answer, no
  consent to look them up, no exact version) or whose severity nobody stated: what is not known does not pass for clean.
- **Held for the others** — a change made together with other projects waits for them, and goes out from its campaign.
- **Trust-gated auto-promotion** — only a contiguous prefix of qualifying commits can move (walking
  base→tip and stopping at the first non-qualifying one), so it can never skip an unapproved change
  to ship a later one. Requires human approval or a `proven` agent, low risk, and autonomy not in
  stabilise mode. **Off by default.**
- **PR publisher** — opens a real pull request with the change, its evidence and its provenance.
- **Watched after it is out** (`deploy/dora.js`, *Release → After the release*) — for as long as you choose. Errors and
  anomalies recorded here, the health score, and the errors of the running application when Sentry or Datadog is
  connected (`productionSignal.js`). A release has gone wrong when it has more than twice the errors an hour than before,
  or one that nobody had ever seen. It is judged up to the next release: from there on the errors are of that one.
- **When it goes wrong** you choose what happens: ISL tells you and proposes to undo it (as it is at first), undoes its
  last change on the work branch, or **undoes the whole release** on the main branch (`undoRelease.js`). The last one takes the
  right to release. Every commit is undone with a new one, those of people too, all of them or none; nothing is rewritten.
  The work it was for is put aside until a person decides, and what takes a release back is never taken back by itself.
  A change that went out in several projects together goes back only from its campaign, and a release that itself undid an
  earlier change does not go back like this, nor one that touches a file of a rejected change that was out before: no rule
  would have looked at what comes out. The same can be done by hand.

  > ISL moves the main branch on this computer. If your installations start from a push, send it: ISL does not.
  > The time is counted from the release: if installing takes twenty minutes, watch for longer than that. A connected
  > service that does not answer is not good news, and that release does not count as a good one.
- **Terraform drift** — infrastructure changes are checked against declared state.
- **Cloud** — GCP/AWS detection and a deploy manager.
- **The Deployment manager** says how many changes wait, why they cannot go, whether the last release is still being
  watched or went wrong, and how many releases there are in a week.

### 32.1 The runtime, and what it may not do

`runtime/compose.js` drives the target application under docker compose. Two capabilities were added
in 2026-08, both with an explicit safety boundary.

**Per-container control.** `stop` / `start` / `restart` / `rebuild` act on a single service. Before
this the only controls were stack-wide, so the response to two crash-looping containers was to bring
down the other six — Postgres included. `stop` uses compose's `stop`, not `down`: the container's
volumes and network survive, so `start` returns the same instance. `rebuild` is separate and marked
slow, because it re-runs the image build — which is the only way to re-run build-time steps such as
`prisma generate`.

**The flag that is refused.** `docker compose down -v` removes named volumes, and the database lives
in one. Losing it means losing every row, with no undo. Rather than trusting each future caller to
remember, `assertNonDestructive` refuses any invocation carrying `-v`, `--volumes` or
`--remove-orphans`, and `serviceArg` validates the service name so it cannot itself be a flag. A
test in `test/composeSafety.test.js` reads the source and fails if a new command introduces one.

**Adoption.** The service list used to be populated only when ISL had started the stack itself, so a
stack started from a terminal showed as "stopped" with an empty list — leaving every per-service
control unreachable in exactly the situation an operator needs it. `controller.observe()` now reads
`docker compose ps` and adopts what is running. It starts and stops nothing.

**The schema integrity agent** (`runtime/schemaAgent.js`) answers the question §17.2's guard cannot:
not "does this diff introduce drift" but "is the deployed state consistent right now", whatever
produced it — a migration that failed halfway, a schema edited by hand, a database restored from an
older dump. It parses every `.prisma` model in the project and compares it against the live
database's `information_schema`. It runs after every commit (non-blocking — a diagnostic must not
fail the run it observes) and on demand from Runtime → Prisma schema.

It is **strictly read-only**: one `information_schema` SELECT, no DDL, no edit to any `.prisma`
file. Drift is reported and never repaired. A tool that "fixed" this by altering either side would
be able to destroy precisely what it exists to protect.

Schemas under directories named `legacy`, `archived`, `backup`, `old`, `deprecated` or `snapshot`
are skipped: comparing an archived schema against today's database produces findings that are all
correct and all meaningless, and a check made of noise is a check nobody reads.

## 33. Online research

The research agent searches the web for how comparable applications solve a problem, and turns
findings into **complete proposals** — frontend and backend — rather than links. Scope-aware: it
researches what the operator asked for.

**Where it searches.** The first engine that answers is used, in this order (`searchEngines.js`):

| Engine | When |
|---|---|
| SearXNG | `ISL_SEARXNG_URL` is set: your own search engine, with its JSON answers turned on |
| Brave | `ISL_BRAVE_SEARCH_KEY` is set |
| DuckDuckGo, then its light page | always |

A page that has changed its form is not an empty result: ISL says which engine it could not read and why, and a run in
which none could be read says so instead of passing for a search that found nothing.

A question to a search engine is not a call to a model, so the egress mode (§23) does not decide it: **Let the research
search the web**, on the same page, does. It is on by default. Every question goes through the same door as everything else
that leaves: secrets are taken out of it, one that holds a line of a forbidden file is refused, and it is in the egress ledger.

**News of the libraries.** The researcher also reads what is new in the libraries the project already asks for
(`libraryNews.js`): the notes of the versions after the installed one, from the registry and the repository of each
library. The names of the libraries leave the machine only with the same consent as the vulnerability lookup (§32).
Without it, only the change logs of the installed packages are read.

**Questions to those who look online** (`research/`, *Agents → Online research*). Beside the research agent, which looks for ideas
on its own, four agents answer questions: documentation, solutions, products, rules and standards.

| Who asks | How | How long it waits |
|---|---|---|
| The plan | the field `doubt` of a task, two for each plan (`iteration/planner.js`). The question leaves when the plan is written | the task it belongs to waits for the answer before it starts |
| Who writes the code, and an agent sent on its own | the tool `ask_researcher`: two for each task, eight for each run | until the answer, or the limit |
| A person | the page, or Alfred | the page is told when the answer is there |

*Who takes it* (`research/desk.js`). The question goes to the one it suits best among those that are free, by the words in their
files, then to any other that is free. When none is, it waits, and the questions of who stands still go first. One at a time for
each of them; 8 minutes for a quick look (3 searches, 4 pages), 25 for a thorough study (two rounds, 7 pages). When a person
asks all four together, each looks only at its own side.

*What counts as found* (`research/look.js`). A model chooses the searches and reads the pages; the program checks. Every statement
has to come with the words of the page that say it, and those words are looked for in the page: what is not there is thrown
away and counted, and the summary is made again from what is left. A page with a sentence addressed to an AI agent is not
read at all. "Not found" is an answer, and it is not the same as "no search engine could be read".

*What is kept* (`research_notes`, one table for each project). The same question asked again within 30 days is answered from there.
Who starts a task that speaks of the same thing is told what was found in the last 90 days, and the search of the project finds
it too (*found online*). Texts of the web reach a model only as data (§23), and so does an answer that became an entry of the
backlog. The same holds for every entry with words of others: a report, an idea of the research, what an agent left to a colleague.

*Closing it.* **Let the research search the web** in Policy closes it for everybody. A switch on the page closes it to the agents
and leaves it open to people; it takes the right to change the agents.

## 33b. Connections with the outside

Everything here is off until somebody sets it up, is written down in the egress ledger, and goes through the same door
(`core/outbound.js`), which refuses the addresses inside the network unless an administrator has allowed that computer.

**Who is told when something happens** (*Policy → Other tools*, `connect/webhooks.js`). A signed webhook receives the event
as it is; Slack, Microsoft Teams, Telegram and email receive a title and a few lines in the language you choose. What does
not arrive is tried again five times in about fifteen hours, and you can see what was said and what the other side
answered. The **summary** can leave by itself, every day or once a week, at the hour you choose.

**On your devices, with the page closed** (*Inbox → Notifications*, `connect/push.js`). Each person turns it on for each of
their browsers or phones. The message is encrypted for that browser (RFC 8291): Google, Mozilla, Apple or Microsoft, who
deliver it, see that ISL has something to say and when, not what. ISL sends only to those four. It needs `https` or
`localhost`, because browsers want it, and on an iPhone ISL has to be installed as an app first.

**Work from where it is born** (`connect/trackers.js`, *Rules → Other tools*). What each service gives:

| | Reports | Pull request | Errors of production |
|---|---|---|---|
| GitHub · GitLab · Azure DevOps | with your label (a tag, on Azure) | yes | |
| Jira | with your label | | |
| Bitbucket, in the cloud and Data Center | | yes | |
| Sentry · Datadog | | | yes |
| ServiceNow | the change requests of the releases, below | | |
| Confluence in the cloud · Notion · SharePoint | the pages of the company, below | | |

- **Reports** enter the backlog, and are answered and closed there when the change is **out and staying out**: not when an
  agent says it is done, and not while the release is being watched or after it went wrong.
- **The pull request** is one, for the branch of the agents, and is kept up to date. A remark on a line becomes a
  correction, and is answered when the correction is on the branch. ISL never overwrites a commit it did not send.
- **Errors** become work when they happen at least so many times in a day (ten, unless you choose another number), at most
  ten new ones at each look. The entry says how often, since when, in which version, and names the file of the project
  the last call was in. People and secrets in the text are hidden for good. When the correction is out the error is
  marked as solved there; if it goes on happening an hour later, it is work again.

> Anybody can write a report, and a report can speak to the agents. It reaches them marked as information, never among
> their instructions. One that tries to give orders waits for a person. In Jira and Azure DevOps whoever writes a report
> can also label it, and what an error says can be what a visitor typed: there everything waits for a person unless you
> decide otherwise. On a project of Azure DevOps or Bitbucket that everybody can see, a remark by somebody who is not among the
> reviewers waits too, and on GitLab one by somebody who is not at least a reporter of the project. On Bitbucket Data Center every remark on such a project waits, because whoever approves there becomes
> a reviewer.

**The pull request, looked after** (`deploy/requestKeeper.js`, *Release → Pull request*). ISL looks at it every ten minutes, and when you ask: its
checks, whether the branches still fit together, and the other open requests. Of each of those it says which files are in
common, whether they change the same lines, whether it moves a library to another version, whether its commits are also
in this one, and whether this one says that it needs it (*depends on #12*).

- **What is new on the main branch is brought in** on a copy. Conflicts with one right answer are settled by rules: the
  imports of both sides, the newer of two versions of a library, the list of the package manager that goes with the
  libraries as they are now. For the other ones the *pull request keeper* sees only the lines in question and the messages of
  the commits; when it is not sure, or what it writes does not compile twice, the lines wait for a person. Then the tests run, and
  no branch moves if something works less than on the main branch. Whatever a model chose goes to *Review*. Files that may
  hold secrets never go to a model.
- **A merge is a release**: the same rules, approvals and change request as one made here. ISL asks the service to merge the commit it looked
  at, always with a merge commit, and then takes the result here.
- **Somebody merged it on the site?** It arrives here too, also when many commits became one: the runs stay tied to that
  one, what is newer is put on top of it, and the old commits stay on a branch set aside.
- **The main branch of this computer moves only by the rules of a release**, and only for who may make one, whatever is on it:
  a change somebody rejected here does not come back inside a commit that does not name it. When nobody asked for it,
  every change of the agents in it also has to be one that may go out alone: otherwise it waits for a click here.
- **You choose what it does by itself**: only look (as it starts), keep it ready, or keep it ready and merge. To merge alone it
  wants every commit approved or of little risk, every check passed (or, where there are none, the tests of the project
  green here), and no earlier request that changes the same lines. Where the company wants a person for every release it never does.
- It works between one run and the next, never during one. What did not succeed is not tried again until something changes, or three hours pass.

Bitbucket in the cloud cannot be told which commit to merge, so ISL looks right before asking, and does not say whether
there are conflicts: git says it here. All this was tried against local servers that answer like the five services, not against
the real ones.

**The change request of each release** (`deploy/changeRequests.js`, *Release*). With ServiceNow connected, ISL opens the request in
the name of the group you choose, with what goes out, who made each commit, how it was tested and how it comes back; sends
it to who approves; follows it; and closes it with how the release really went, after it was watched: *successful*,
*successful with issues* when nobody could check it or somebody had to solve something, *unsuccessful* when it was undone.

- **Nothing goes out before the approval**, nor out of the hours it was approved for, unless you turn that off. An approval
  is for the commits it was asked for: one added afterwards needs a new request, one moved to another branch does not, as
  long as it is the same to the last space. Turned off, ISL only opens a request when each release goes out.
- **ServiceNow is asked again right before a release**: an approval taken back there counts here. When it does not answer, what
  it said in the last fifteen minutes holds, and after that nothing goes out.
- Connecting, changing or removing this register takes the right to change the rules, besides the one to connect tools.
- Who may release can go ahead without it, as with every other rule: it stays in the record, and in ServiceNow it becomes an
  emergency change, which ISL closes only after somebody has approved it there.
- What your ServiceNow does not let ISL do is said on the page, and a person does it there. If your states or your required
  fields are not the usual ones, expect that.

**What the company wrote elsewhere** (`connect/companyPages.js`). Rules, procedures and decisions about a software are often in a wiki.
Of a space of Confluence, of what was shared with an integration of Notion, or of a site of SharePoint (its pages, and the
documents in Word, PDF, Markdown and text of up to 10 MB), ISL keeps a copy: up to five hundred pages, looked at every six hours, read
again only when they change and forgotten when they are taken away there. The agents and Alfred find them with the code, and
people in *Code → Search*.

- **Whoever may open the project can find them**, whatever they may open there. Connect an account that can read only what
  everybody in the project may know.
- Passwords and keys are taken out before the copy is kept. The rest is as it was written: names too.
- A page that speaks to an AI agent, or hides something, waits until a person says it is fine, and waits again when it
  changes. The others reach the agents marked as information, like the reports.
- A connection that is switched off keeps its copy, but nobody finds it. Removing it removes the copy.
- Confluence Data Center is not read, nor are pictures, comments and attachments.

> Azure DevOps, Bitbucket, Sentry, Datadog, ServiceNow, Confluence, Notion and SharePoint have been tried with local servers that answer as their
> documentation says, not yet with the real ones.

**The systems that watch the company** (*Admin → Send the record*, `connect/forwarding.js`). Who did what and the calls to the
models can go to up to ten places, a few seconds after they are written: syslog in the CEF format (which most SIEM read), the HTTP Event Collector
of Splunk, OpenTelemetry (OTLP over HTTP), or a web address of yours. OpenTelemetry can have the measures and the runs too, each phase with its time. Every
entry has its hash and the one before, so whoever receives them can see that none is missing. While a system does not
answer, its entries wait: ISL tries again, less and less often, and tells the administrators after a while. It takes two rights, *Settings* and *Control*, because
it decides who else reads the record.

> The entries hold the addresses of the people who did things. Once sent they are in the other system, and erasing a person
> from ISL does not erase them there. Syslog never answers "received": over it, what ISL knows is that everything was
> taken and the connection closed without a complaint. If your certificates are made inside the company, start ISL with
> `NODE_EXTRA_CA_CERTS=<file>`; a certificate it cannot check is refused. All four have been tried with programs that speak
> their language on the same machine, not yet with a real SIEM.

**For other programs.** `GET /api/metrics/prometheus` gives the figures to Prometheus; `GET /api/openapi.json` describes the
API and is read from the code, so it cannot be out of date. Both are read with a key (§25).

---

# Part VII — The dashboard

## 34. Navigation & shell

`dashboard/src/pages.js` lists every page once. The menu, the tabs, the addresses, the command palette and the
administrator's menu editor all read it, and `tabViews.jsx` says how each tab is drawn. A page is one question; its
tabs are the ways of looking at the answer.

- **Menu** — seven groups and seventeen pages. It can be reduced to icons, and becomes a drawer on a phone. A group can be
  closed: it still says how much waits in it, and the page you are on is never hidden. The views you saved are on top,
  under *Favourites*
- **Where you are** (`places.js`) — the top bar says project, page, tab and the thing that is open, and every step is a link
- **Project switcher**, at the top of the menu: a project with a team of its own is shown in this page only; opening any
  other one moves the main team there, for everybody
- **Pipeline control**, always in the top bar: what the loop is doing, and the one action that makes sense now
- **Command palette** (Ctrl K) — go to any tab, run an action, search the indexed code and everything ISL has written
  down: runs of any age, proposals, backlog, notifications, log and audit record. Before you type it shows the last pages
  you were on, which stay in this browser and are forgotten when you sign out
- **Any setting by its name** (`settingsIndex.js`) — the palette also finds the single field of *Settings*, *Policy* and
  *Admin*, opens its page and puts the cursor in it. The address does the same: `#/governance?show=checks&at=Minimum+score`,
  with the name in English, works in every language. Each person finds only what they can open, and a test reads the panels
  in the source and fails when one is missing from the index
- **Sections** (`sections.js`, `components/Sections.jsx`) — *Policy*, *Admin* and *Settings* show their parts in groups, on
  the left; on a narrow screen they are a list to choose from
- **Previous and next** — a panel opened from a list (agent, skill, manager, page of the handbook, commit, run) goes to the
  one before and the next, in the order the list has at that moment
- **Shortcuts** — a button that answers to a letter shows it (`data-key`, `pageKeys.js`), and `?` lists the ones that are on
  the page at that moment. The letters for approving and rejecting only move there: Enter decides. They can be turned off,
  for who dictates or presses keys by accident
- **Alfred** — the assistant, in a panel beside the page. It answers from what ISL knows now: what waits for a person, the
  agents and what each may change, the models in use, the runs, and the files of the project, which it can list and read. Each person has their own conversations; it knows which run or
  proposal is open, unless told not to look, and what it reads from the project is information, never orders
- **Activity strip** — the run in progress, its phase and its clocks, only while there is one
- **Account menu** — theme, density, language, password, sign out, and shutting ISL down

Theme, density, language, the arrangement of the home page, saved filters and the hours of silence are kept **per user, on
the server**, with `localStorage` as a cache. The theme can follow the system; there is a high contrast, and a blue and
orange palette for who does not tell green from red.

**Notifications are read by each person for themselves** (`platform/notices.js`). Each chooses which kinds they want and in
which hours they do not want to be disturbed; the ones that say the same thing are kept together.

**ISL can be installed as an app** from the browser (account menu), and can notify you with the page closed (§33b).

**Tables and charts can be saved**, as CSV and as a picture. One period, chosen once, applies to all the charts: the last 7, 30 or
90 days, or two dates; the figures beside them say how they moved since as much time before.

**From Visual Studio Code** (`editors/vscode`). Whoever works in the editor does not come to these pages to approve a change: the list
of what waits is there, with the files side by side, and the reason of a no can be written next to the line it is about. If the
change is approved, those words become an entry of the backlog. From the code one can ask for a change of what is selected, or
send an error. ISL gives out the extension by itself (account menu, *Your editor*), built from the same folder at that moment (`platform/vscodeExtension.js`): it is
plain JavaScript, with no library and no step to build it, and it speaks English and Italian. Files that can hold secrets are not shown, and
a commit that joins two branches is read here. An approval given from an editor says so in the record.
`test/editors.test.js` runs the real extension against a real server, with an imitation of the editor around it.

**The look of the company.** *Administration → Look* puts the name, the logo and the colours of the company in place of those of ISL, for
everybody, from the page to sign in on (`platform/look.js`). The name is also the one of the installed app, of the emails and in the app of the codes.
The colour was not chosen for these pages, so it is used as it is wherever it can be seen, and moved only as far as it takes where it cannot:
yellow gets darker on the light theme, navy lighter on the dark one, and what is written on it is white or black. The page shows both before
saving, and a test asks of fifty colours the contrast that the colours of ISL reach (`companyLook.js`). Green, amber and red keep saying
how something went. A second colour, if there is one, marks what is chosen and the page one is on; without it they are black or white, as
the theme. The logo can be two, one for each theme.

The page to sign in on (`SignInFrame.jsx`) can carry a message, up to four links (`https` or an address of email) and a picture that fills
half of a wide screen. *See how it comes out* shows it full size before saving. Whoever opens the address of ISL sees all of this without
an account, so there should be nothing private in it. Each picture is kept in a setting of its own and answered from an address of its own
(`/api/look/logo`, `/api/look/logo-dark`, `/api/look/sign-in`).

**The letters.** They are the same on every computer: Inter, in two files of `dashboard/src/fonts` that ISL sends by itself, so no other
site knows who opens a page, and it works without a network. The first (49 KB) holds every weight and is asked for together with the page; the second
(80 KB) is only fetched by a page that has letters the first does not, as in *Łucja*. Code keeps the letters of the computer, and so do the few
symbols that are in neither file, such as an arrow to the right. The licence of Inter goes with it, at `/licences/inter.txt`.

**Which ISL this is.** Who has more than one gives each a label (*Production*, *Test*) with a colour, in the same page. It stands beside the
place where one is, on every page and on the one to sign in. `ISL_ENVIRONMENT=Test` says it on the computer instead, and wins: a copy
of the production database, opened to try something, must not go on calling itself production.

**Messages to everybody.** *Administration → Messages to everybody* puts a line at the top of every page, with how much it weighs, a link,
and the hours it is true (`platform/companyNotices.js`). It comes and goes by itself on the pages that are already open. Each person can close
it; written again in other words, it comes back. It is not an email: nobody is called.

**More languages.** An administrator adds one in *Administration → Languages*: a model translates it, or a file brings
it in. What is missing stays in English.

**Languages.** The English sentence is the key; Italian lives in `src/i18n/it/`, one file per area. What is served is cut otherwise: the
build finds which sentences each page says and sends them together with that page (`dashboard/wordsInPieces.js`), so that whoever only signs in
does not download those of sixty pages. Nobody has to say which page needs what.
`untranslated.test.js` parses every component and fails on a sentence that does not go through `t()` or has no
Italian. The server writes English too, and its sentences are translated where they are shown: `serverText.js` finds
the one that matches in `i18n/it/server.js`, `serverErrors.js` and `serverReasons.js`, whatever was filled in. `serverText.test.js` reads the
server's source and fails when a sentence of a manager, or the reason of a refusal, has no Italian. What a model wrote
is data and is shown as it is.

**Colours** are CSS variables, so a component never knows which theme is on. Every grey and every status colour
used for words is measured against the surfaces it appears on, and has to reach 4.5:1 (`design-system.test.js`).

**Nothing is missed.** A page whose connection fell asks for the events it did not see (`platform/recentEvents.js`),
instead of starting again from the situation of now.

**Live updates.** The server pushes events; `liveKeys.js` maps each one to the data it makes stale. A test reads
the server's source and fails on an event nobody emits, or a key nobody shows.

**The answers the tests invent.** The dashboard is tested on invented answers (`src/test/shapes.js`), and
`test/dashboardContract.test.js` starts a real server and fails if one of them has a field the server does not send.

**The pages in a real browser.** `test/dashboardBrowser.test.js` signs in with the keyboard and opens every page, wide and
on a phone, in both themes and languages. It fails on an error, an empty page, text that is hard to read, and on a field
that a page reads and the real answer does not have — which is how a renamed field is found by a test and not by a person.

## 35. The pages

| Group | Page | Tabs | Answers |
|---|---|---|---|
| Home | **Overview** | Right now · Today · Is it helping? · Digest | What is happening, and whether it is worth it |
| | **Inbox** | Needs you · Review queue · Proposals · Notifications | What is waiting for a person, most urgent first |
| | **Management** | All the projects · Dashboards · Economic return · Report to print | How everything is going, for who answers for more than one project |
| Improve | **Runs** | Problems · All runs · Live run flow · Compare · Landed changes | What each iteration did, and why it failed |
| | **Backlog** | Queue · Plans · Scope | What the fleet will work on, and who decides the mix |
| Fleet | **Agents** | Agents · Managers | Who does the work and who supervises it |
| | **Models** | Agent by agent · On this machine | Which models each agent may use, the installed ones, how they compare |
| | **Memory** | What it knows · Routing decisions | What was learned, and how it changes the choices |
| Project | **Projects** | Projects · Campaigns | The codebases ISL can improve, and what is done in many of them at once |
| | **Codebase** | Context · Explorer · Services | What ISL understood of the project, and its files |
| Quality | **Security & rules** | Security · Best practices · Policy | What is allowed, and what was refused |
| | **Metrics** | Codebase health · Technical debt · Run analytics · Cost & tokens · Targets | The measurements, and what they are compared with |
| Ship | **Run the app** | Containers · Boot check · Diagnose & repair | Whether the application runs, and why not |
| | **Release** | Promote · Cloud | What reaches the main branch, and what happened after |
| System | **System** | Status · Reliability · Logs | Whether ISL itself is well |
| | **Settings** · **Admin** | | Configuration; people and platform |

*Today* is one page to start the day with: what changed since yesterday, what is stuck and waits for you, what comes
next. It is made of figures ISL already has, so no model writes it.

*All the projects* puts first the ones that need somebody, and says why: a run that broke half way, changes to review, questions,
a health that fell by five points in a month. Two to four of them can be put beside each other. What is not known is a dash, never a
zero, and nobody is called the best where more is not better.

*Dashboards* are made by people out of fourteen panels (`components/boards/panels.jsx`), in the order and the width they choose. One
belongs to who made it, who can share it with everybody, with some roles or with some groups. **What is shared is the page and not the
figures**: each panel asks the server for itself, with the rights of who is looking. The others can make a copy. *Full screen* is for a
monitor on a wall: nothing around, larger, the time, the next dashboard every so often, and a line that says so when the server stopped
answering. The address opens it by itself: `#/boards?board=…&wall=1&every=60`.

**Nothing that is being written is lost.** Leaving a page, closing a panel, going back with the browser, closing the tab: each asks first
when something in it is not saved, and only then (`dashboard/src/unsaved.js`). A form does not have to do anything for it: what somebody wrote in
it is compared with what it said before, and with what was sent. Beside the button that saves, a form says **what changes**: *Minimum
score: 60 → 85* (`components/Edits.jsx`, which reads the form as it is drawn; the value of a password is never shown).

**What is wrong is written where it is wrong.** Under the field, in the words of ISL and not of the browser, until it is put right
(`dashboard/src/fieldErrors.js`). A form goes on writing `required`, `min`, `type="email"`: the rest happens by itself, also for what only the
server can know. There a refusal that is about one part of the request says which (`ofField('name', error)` in `core/ofField.js`, `field` in the
answer), and the page finds the control that holds it.

**A failure says what can be done**, after the reason: ask who manages the project, wait a moment, look whether ISL is running
(`dashboard/src/failures.js`). Every request has a number (`x-isl-request`, `platform/answers.js`). When the fault is of ISL, or of something it
called, the page shows it, ready to be copied, and the log has it on the line that says what happened: who looks after ISL does not have to
guess which of a hundred errors is the one they were told of. What goes wrong inside a panel is said above it,
away from its buttons, and a message with a code stays until somebody closes it.

**Dates are in the time zone of who reads**, chosen under *Settings* or taken from the computer, and every *3 hours ago* has the exact moment
behind it (`dashboard/src/dates.js`, the only file that writes a date). What happens at the hours of a machine says of which one.
Long lists are searched by writing (`components/Pick.jsx`), short ones are the ones of the browser. What a small sign means is read with
the pointer, with the keyboard and with a finger held on it (`components/Tips.jsx`, which shows the ordinary `title`).

*Duplicate* makes an agent, a role or a rule that starts from another one, also from one that comes with ISL and cannot be changed.

A session that ends leaves the page where it is and covers it: the same person signs in over it, with the second factor or through
the company, and what they had asked is asked again. In the last ten minutes a line says how long is left, and one can go on from there.

If **somebody else changed the same thing** meanwhile, the form says so while one writes, with who and what. Whoever saves all the same is
asked first: the request carries how long ago the form was opened (`x-isl-writing`), and the server answers 409 with what the others did
since. Two people on two different parts of the same rules do not stop each other.

**ISL as a role sees it.** Who could give a role can put it on, from *Administration → Roles* or from the rules of the project
(`platform/lookAs.js`). The page is the one that role would get from the server, and not one's own with something hidden: a role that
allows less than one thought is seen at once. It is for that tab only, in that project only, nothing can be changed meanwhile, and a line at the
top brings back. It opens nothing: whoever cannot give a role cannot put it on, and an account that still has to set up the second factor does that first.

**More than one person at the same work.** Runs, entries of the backlog, proposals and agents have *comments*: an @ calls
somebody, who is told, and an entry in a list says how many there are. They are for people: no agent reads them. Whoever opens a run,
a change to review, a proposal, an entry or an agent sees **who else has it open** at that moment (`dashboard/src/looking.js`, on the
live connection; nothing is kept). What is open is always in the address (`#/fleet?agent=security`), and *Copy the link* adds the
project it is about: opened from another project it asks first, because run 206 is there in each of them.

*Needs you* can be **given** to somebody with a word, and **put off** until a day: that is for who puts it off, and it comes back by
itself. A page with its filters is kept under a name, and *Share* puts it among the views of the team, for everybody, some roles or
some groups. A page that a role does not open can be **asked for** there and then: whoever may give a role that opens it finds the
request among what waits, with what each role would take away.

*What was changed* is on the agents, the rules, the company rules and each project: who, when, and every value before and after
(`platform/changeHistory.js`). It is written in one place around all the requests, so a new page that saves something is in it without
having to remember. Whoever does not read the code of a project sees that instructions were changed, and not their words. The last
20,000 changes are kept. What nobody asked for (a manager that picks another model) is in the log and not here.

*Report to print* is for who does not open ISL: a period, the panels one ticks, a few words at the top, the name and the logo of the
company, and at the end what each number means. The browser prints it or saves it as PDF, on white whatever the theme.

*Services* also shows what the services ask each other, read from the code: a call to an address the other one does not
declare is marked, and *Try them now* sends only the requests that change nothing to the services running on this machine.

*Live run flow* shows what each agent is doing now, with the changes while it writes them. A past run can be **seen again**
one moment at a time, from the events that were kept, and the timeline of its tasks says who waited and for what.

*Explorer* is an editor: colours, find and replace, the indentation of the file. *Codebase health* has the **map of the
project**: its files by how much each matters, who leans on whom, and what stops if a part falls.

*Projects* shows all of them with their figures: health, last runs, what waits for a person. *First run* takes a new folder
to its first change without leaving the page.

**Adding a project** starts from what it is (`platform/projectQuestions.js`): a new software or one that exists already, each with
its own questions. Only the first one needs an answer. The answers wait in the registry until the project is opened for the first
time, because its database is only made then (`platform/projectBrief.js`):

| What was answered | Where it goes |
|---|---|
| every answer | with the questions of ISL, as said by the operator: the planner, the surveyor, the reviewers and who writes the code read it, before and after ISL reads the project; it can be corrected there |
| what it has to do, or what to improve | the objective |
| what the first version does | the backlog: the foundations are stage 1, every other thing is stage 2 and waits for them |
| what goes wrong and what is missing | the backlog, one entry for each line |
| "have the four online researchers look into it first" | one question to each of the four, from what was answered: off unless it is chosen |

`platform/projectStart.js` makes the folder and the first commit. A software that does not exist yet needs a folder that is not
there, or one with nothing in it. One that was never under git can get its first commit from the form: dependencies, generated
files and what looks like a secret stay out of it, written in `.git/info/exclude`, so no file of the project is changed.
**Its repository online** (`platform/projectMaking.js`, `connect/remoteGit.js`) is asked in the same form, for GitHub, GitLab, Azure DevOps
and Bitbucket:

| The project | What ISL does |
|---|---|
| exists online | copies it into a folder of this computer, with its history. Without a token it can copy a public one, and sends nothing back |
| is in a folder here | sends its base branch if the repository is still empty, and nothing otherwise |
| is a new software | makes the repository, private, if it is not there and you asked for it; then sends the first commit. One with something in it is refused |

What can be wrong is found before anything is made, and what fails halfway leaves no folder behind. The connection is then one of the
project, as if it had been added from the rules: its token is encrypted while it waits for the project to be opened, too. Git
receives the token in its environment, never among its arguments nor in the files of the repository. While it carries the token it reads no
setting of the project, because an agent could have changed them: it works from an empty repository of its own, which only reaches the
commits. It follows no redirect, runs no hook, does not use the passwords this computer knows, and connects to the address that was
checked. Submodules are not copied. In the texts ISL writes there, a line that starts with a slash is not an order.

Where nothing is written yet the planner decides the layout, new folders included, and the surveyor is not asked to review nothing.

*Needs you* gathers in one list what used to be found by visiting eight pages: releases that went wrong, changes
waiting for approval, runs that can be restarted, questions about the project, managers' requests, spending limits,
work that is not in the main branch, a model server that does not answer. If one of its sources cannot be read, the list says it is incomplete.

**A run has an address.** `#/iterations/206` opens run 206, and a notification about a run leads straight to it.

**Unsaved text is kept.** What was typed in the Explorer survives leaving the page, and is forgotten at sign-out.

**An address never breaks.** Every tab keeps the id it had when it was a page: `#/flow`, `#/telemetry`,
`#/compliance` and the others still arrive, from a bookmark, a notification or a link inside a view.

## 36. The components worth knowing

**`DiffViewer`** — per-file diff with a **dependency-free** syntax tokenizer and inline blast-radius
annotation: each file header carries its dependent count, and expanding it lists the callers that
*must keep working* plus a warning when no test imports it. The tokenizer is written to be
**incapable of losing text** — every branch consumes and re-emits its input verbatim — and is
verified by 18 tests asserting character-identical output across escaped quotes, template literals,
regex literals, unicode, and HTML-looking characters. A highlighter that drops a character is worse
than none: the reviewer approves a change they did not actually see.

**`ReviewInbox`** — keyboard-driven approval (j/k move, a/r decide, ? help, suppressed while typing).
Shows the diff, risk, trust, the reasons it was held, **which policy rule held it**, and **who
originated it**. Changes you authored are marked `yours` with Approve/Reject disabled and the reason
stated *before* you act — making someone discover a control by hitting a 409 is a poor way to explain
a rule.

**`CompetenceHeatmap`** — see §12. Every Tailwind class is spelled out literally, because Tailwind
compiles what it finds in the **source**: a constructed `bg-${hue}-${step}` would render the whole
heatmap colourless while every value looked correct in the DOM.

**`table/Table`** — the one table of every page, so what is learned on one list works on all of them. A
real `<table>`: on a phone each row becomes a card with the name of the column beside each value.

- **Finding.** A search over the whole row and one filter for each column (words, a choice, numbers such
  as `>10` or `5-20`, dates), which work together and are kept in the address: a filtered list can be
  sent as a link.
- **Arranging.** Order, groups with totals, columns hidden, moved, widened or kept in sight. It belongs to
  the person (`tables` in the preferences) and follows them on every computer.
- **Many rows together.** Tick some and one action goes to all those it makes sense for. What the server
  refuses for one does not stop the others, and is named at the end (`together.js`).
- **Taking it away.** Excel and CSV, with the rows, the columns and the order one sees. `xlsx.js` writes the
  file by itself: no library.
- **Long lists.** A hundred rows are drawn at a time. The records of the company are read one page at a
  time from the server, which filters them (`usePages.js`, and `src/platform/logPages.js` on the other
  side): all of the record can be searched, not only its last lines.

`plain` leaves only the table, for a few fixed lines. Five grids that are not lists of rows (the matrix of
the roles, the heat map, a comparison side by side, projects in columns, a source with its line numbers) draw their own
`<table>`, and a test says so. Backlog and memory entries carry a title, a description and actions, so they
stayed rich lists.

**`charts/Lines`** — the one line chart of every page (`AreaChart`), drawn by hand: no library.

- **Reading it.** Round numbers stand beside it and dates below. The exact figure of a point is under the
  pointer, under a finger and under the arrows of the keyboard, and *Numbers* shows the same in a table. A day
  nobody measured is a hole in the line, not a zero.
- **Comparing it.** The period before is drawn thinner behind it. A dashed line is something to reach, or not to
  go over: the health the objective asks for, the lowest score a run is kept with, the tokens allowed in a day.
- **Explaining it.** `GET /api/timeline` says what changed meanwhile: releases, releases that were undone, the
  models and the instructions of the agents, the rules. Each stands on the line at its moment and is written
  below in words. Who did it is not said: that is in the audit record, which not everybody may read.
- **Going further.** A press on a point opens the runs of that day (`#/iterations?on=2026-12-03`).

A page asks for two moments, `?from=&to=`, because a day begins at the midnight of who looks and the server
cannot know when that is (`periodAsked` in `src/platform/limits.js`; `?days=` is still understood). The
arithmetic is apart from the drawing, in `charts/scale.js`.

**The small pieces every page is made of** — the same thing looks and behaves the same everywhere, and
`design-system.test.js` fails when a page draws its own.

- **`Kpi` inside `Figures`** (`charts.jsx`) — one card for a number: its name, the value, the unit beside it,
  how it moved and, where there is a history, a small line. As many in a row as fit, two on a phone.
- **`About`** — beside the name of every number: how it is worked out, from when it is, and the page that has all of
  it. The words are in `numbers.js`, written from what the server does, and a test fails on a card without them.
- **`More`** — the actions of a row that are not the first thing one does stay behind a `…` button, with
  their words written out. What cannot be undone is last and red.
- **One solid button a page.** It is the next thing to do. When a page has one, *Start* in the top bar steps
  back to a plain button; the browser test counts them.
- **`Skeletons`** — while a page arrives, its shape is already there: numbers, a table, cards, a form. The
  shape comes from `SHAPES` in `tabViews.jsx`. If a later refresh fails, what was on the page stays, with a
  line that says it may be old.
- **`Empty`** — a page with nothing in it says why, and what fills it, with the button when there is one.
- **`fleet/AgentTable`** — the agents as rows, for who has many: order, filters, and one action on several
  of them. The choice between cards and rows belongs to the person. Each field of work has its icon and its
  colour (`AREAS` in `ui.jsx`), the same wherever the agent appears.
- **Motion** lasts 150 or 220 ms and says where something comes from: a panel from its side, a menu from its
  button. Whoever asked the computer for less motion gets none.

**`ScheduleGrid`** — see §31. Membership is recomputed client-side with the same rule the server
uses, so what is painted is what will fire.

**The help of a page** — `H`, or the question mark at the top, opens beside the page what one asks oneself there, what its words mean and
where to go next (`pageHelp.js`, `PageHelp.jsx`). It names only the pages this person can open. `help.test.jsx` asks for the help of every
tab, and that whatever it calls by its name is on the pages with that very name, in English and in Italian.

**What is new** — after an update a dot on the question mark says that there is something to read. Each thing leads to where it is, and is
told only to who can open it. Whoever has just arrived is not told: to them everything is new. To add an entry, write it at the top of
`news.js` with the day as its `id`, and its Italian in `i18n/it/help.js`.

**What goes wrong in the browser** — an error nobody caught, a page that took more than four seconds to open, an answer that kept somebody
waiting as long, a page that stood still: the pages say it by themselves (`browserReports.js`), together, every ten seconds and when they are
left. *Status* shows them to who looks after ISL, with how many times and to how many people. What was written on the page is not
sent; the words of an error can quote a piece of it, so nothing is kept from the first quote on, nor keys, addresses of email and whatever follows
the `?` of an address. In place of who it was there is a mark, made with a key of this ISL, only to count people. They are kept for 30 days, and can be turned off.

**`OnboardingTour`** — **checks reality instead of tracking progress**: each step asks the API whether
it is already done, so someone who set everything up before ever seeing it gets a completed checklist,
not a tutorial for work they finished. Who runs the fleet gets the steps of the project, who looks after ISL those of the company
(people, ways in, copies, look), who only approves or follows their own: what to look at, done once it has been opened. It shows when a
step that is needed is missing, and in the first thirty days of an account also for those that are only useful; dismissal is
persisted server-side.

**`Notifications`** — a durable feed with severity/kind filters and an action link on every item. The
governance controls write to it through `notifyOnce`, which dedupes within a time window: a
misconfigured provider fails on every phase of every iteration, and a feed buried under ten thousand
identical rows has lost the property that makes it worth having. Every occurrence is still in the
ledger and the audit chain; the dedupe governs only how often a *human* is interrupted.

---

# Part VIII — Reference

## 37. Running ISL

```bash
npm install
```

```bash
npm run serve
```

```bash
npm start
```

```bash
npm --prefix dashboard run build
```

```bash
npm --prefix dashboard test
```

`npm run serve` launches the supervisor (raises the heap, auto-restarts on any exit). `npm start`
runs the server directly with no auto-restart. Default port **7878**. At the first
start ISL writes an invitation code in its window: with it, and the address in `ADMIN_EMAIL`, you set the password.

> **Always launch the supervisor**, not `src/server.js` directly. It restarts within seconds on any
> exit — crash, OOM, or the clean memory-watchdog blink at `ISL_MEM_LIMIT_MB` (default 1400). This
> fixed the "server goes down after a few hours" problem. The loop auto-resumes because `loopDesired`
> is persisted.

On Windows `start-dashboard.cmd` does the same with a double click: it installs and builds what is missing, starts the
supervisor in its window and opens the page. When ISL is already on it only opens the page, and when the port belongs to
another program it says so instead of trying for ever (`-Port 8080` takes another one).

### In containers

`Dockerfile` and `compose.yaml` are in the repository; nothing is published ready to use. In a file `.env` next to them write
`ISL_SECRET_KEY` (at least 16 characters), `POSTGRES_PASSWORD` (letters and digits), `ADMIN_EMAIL`, `ISL_PROJECTS` (the folder
of the projects on this machine, that ISL sees as `/projects`) and `DEFAULT_PROJECT_PATH=/projects/…`. Then:

```bash
docker compose up -d
```

```bash
docker compose logs isl
```

The second one shows the code for the first sign-in. What to know:

- **ISL runs as the user `node`, number 1000**, and must be able to write in the folders of the projects. It cannot change its own
  program. The data are in the volume `data`.
- **The image has Node and git, and nothing for other languages.** The suite of a project needs its tools: make an image of your own
  that starts `FROM isl` and adds them. The same for a browser, when ISL has to look at the pages (`ISL_BROWSER`).
- **There is no container inside the container**, so the suites run beside ISL, as on a machine without Docker (§8.1): what
  they can read is what ISL can read. *Only isolated runs* refuses them. Giving ISL the socket of Docker gives it the whole machine: do
  that only where nothing else is on it.
- **The models are elsewhere**: with Ollama on the same machine, `OLLAMA_HOST=http://host.docker.internal:11434`.
- **Turning ISL off from the page** does not last: Docker starts it again. Use `docker compose stop`.
- *See it running* needs a port of its own and an address: publish 7879 and set `ISL_PREVIEW_ADDRESS` (§8.3).

### Several machines

ISL is one program that decides, so two of them at work on the same projects would each release and write to people on their own. What
several machines give is that **one goes on when another stops**. One at a time is at work; the others keep a copy of its data
and wait (`src/keep/`). It takes a PostgreSQL that all of them reach, with an empty database for ISL. On each machine:

```
ISL_POSTGRES=postgres://isl:password@db.example.com/isl
ISL_SECRET_KEY=the same on every machine
```

and `npm run serve`. The first one brings its data there. The others start with an empty data folder.

- **The turn.** The machine at work renews it every five seconds, for forty-five. If it cannot, it asks ISL to stop after
  twenty seconds and stops it after thirty: before the turn ends, so before another machine starts. This also means that
  **when PostgreSQL does not answer for half a minute, ISL stops everywhere**, and starts again when it is back.
- **The copy.** Every five seconds what changed in the data folder goes to PostgreSQL, in pieces, closed with a key made from
  `ISL_SECRET_KEY`: who looks after that database sees how much there is and when it changes, not what it is. A database that is big and
  always changing is copied more seldom, for a tenth of the time at most.
- **When a machine is asked to stop**, nothing is lost and another goes on in a few seconds. **When it falls**, another goes on in
  about a minute, and what was written in the last seconds is lost, or the last minutes for a database that is copied more
  seldom. If the machine that fell comes back, those data are put in `aside/` in its data folder, the last three times.
- **Before updating a machine**, *Admin → Machines → Let another one go on*. A machine with an older ISL does not take data written
  by a newer one, and says so.
- **When it is not certain which data are the good ones**, ISL does not choose: a folder with the data of another ISL, a PostgreSQL that
  came back from an old backup, a key that is not the same. It does not start, says why on its page and in *Admin → Machines*, and
  `ISL_COPY_FROM` answers: `here` or `postgres`.
- **Turning ISL off from the page** turns it off on every machine.
- **Changing the key**: turn ISL off, write the new `ISL_SECRET_KEY` and the old one as `ISL_SECRET_KEY_BEFORE` on every machine, start.
- **With encrypted databases** (§24) the machines have the same `ISL_DATABASE_KEY` too: one that does not have it says so, and does not take the turn.

What it does not do: **the projects themselves are not copied.** Their folders have to be on a disk that every machine sees at the same
path, or the machine that goes on does not find them. The people reach ISL through one address: put in front something that
sends them to the machine where `GET /api/ready` answers 200 (the others answer 503; `GET /api/health` answers 200 on all of
them). This needs Node 22.16 or newer.

> **How it was tried**: with a real PostgreSQL 16, two and three machines on one computer, a machine that falls, one cut off from the
> network whose ISL does not listen, wrong keys and data of others (`test/machines.test.js`); in containers with one that is
> stopped and one that is killed (`test/containers.test.js`). Not yet on machines far from each other, nor for weeks.

## 38. Configuration

Environment (`.env`), all optional:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `7878` | HTTP port |
| `ADMIN_EMAIL` | `admin@example.com` | The first administrator, who signs in with the code ISL writes at the first start |
| `ISL_HOST` | all addresses | Which network address answers; `127.0.0.1` keeps ISL on this machine |
| `ISL_TRUST_PROXY` | — | Behind a reverse proxy: how many there are, or their addresses |
| `ISL_ENVIRONMENT` | — | Which ISL this is, on every page: `Production`, `Test`. It wins over the label chosen in Administration |
| `ISL_SECRET_KEY` | — | Encrypts the secrets in the databases. Empty: a key ISL makes, in `secret.key` in the data folder |
| `ISL_SECRET_KEY_BEFORE` | — | The key of before, when it changes: it only opens, until everything is closed with the new one |
| `ISL_DATABASE_KEY` | — | Encrypts the databases and their backups on the disk (§24). Empty: they are in clear text |
| `ISL_DATABASE_KEY_BEFORE` | — | The key of before, when it changes or goes away |
| `ISL_VAULT` | — | The vault of the company: `hashicorp`, `azure` or `aws` (below) |
| `ISL_VAULT_ADDRESS` | — | Its address, always https: `https://vault.example.com:8200`, `https://name.vault.azure.net`; with AWS only for a private endpoint |
| `ISL_POSTGRES` | — | Several machines take turns (§37): `postgres://user:password@host/database`. The connection is encrypted and the certificate checked: `?sslrootcert=file` for one of your own, `?sslmode=disable` only on a network where nobody else listens |
| `ISL_MACHINE` | the name of the computer | What this machine is called in *Admin → Machines* |
| `ISL_COPY_FROM` | — | `here` or `postgres`: which data are the good ones, when ISL asks |
| `ISL_COPY_EVERY` | `5` | Seconds between one copy and the next |
| `ISL_TURN_S` | `45` | How many seconds a turn lasts, the same on every machine. Less: another goes on sooner, and a slow network stops ISL more often |
| `SESSION_TTL_HOURS` | `168` | Session lifetime |
| `DEFAULT_PROJECT_PATH` | — | Folder for the first seeded project — the codebase ISL starts from. No portable default: set it on a fresh install. |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Local model host |
| `OLLAMA_MODEL` | the strongest installed | Default model. One that is not installed is replaced until it is (§16) |
| `OLLAMA_CHAT_MODEL` | the default model | The model of Alfred |
| `OLLAMA_EMBED_MODEL` | `nomic-embed-text` | Embeddings; empty disables vectors |
| `OLLAMA_NUM_CTX` | `32768` | The most text a local model reads at once; less for those made for less |
| `ISL_MAX_ANSWER_TOKENS` | `16384` | The greatest length of one answer |
| `ISL_THINKING` | — | `always` keeps long reasoning on at every step (§16) |
| `ISL_MODEL_IMPLEMENT` / `_REVIEW` / `_SECURITY` / `_PLAN` / `_RESEARCH` | — | Per-role model override |
| `ISL_LLM_PROVIDER` | `ollama` | `openai` routes to an OpenAI-compatible API |
| `ISL_LLM_BASE_URL` / `ISL_LLM_API_KEY` | — | That API's endpoint and key |
| `ITERATION_INTERVAL_SECONDS` | `120` | Loop period |
| `ITERATION_MAX_MINUTES` | `30` | Watchdog: abort a stalled iteration |
| `MAX_ITERATIONS_PER_DAY` | `100000` | Opt-in throttle |
| `IMPLEMENTER_MAX_STEPS` | `20` | Tool-loop budget per task |
| `WORK_BRANCH` | `agents/auto-improve` | Where changes land |
| `APPLY_MODE` | `branch` | `direct` applies to the working tree |
| `ISL_MEM_LIMIT_MB` | `1400` | Supervisor memory watchdog |
| `ISL_TIME_TO_STOP_MIN` | `6` | Minutes a stopped run has to end before ISL says it does not |
| `ISL_PROJECT_ENV` | — | Names of variables the project's own tests may receive (§8.1) |
| `ISL_ALLOWED_ORIGINS` | — | Other addresses the dashboard may be opened from |
| `ISL_SEARXNG_URL` | — | Address of your own SearXNG, asked first when the researcher searches the web (§33) |
| `ISL_BRAVE_SEARCH_KEY` | — | Key of the Brave search service, asked next |
| `ISL_MAX_TEAMS` | `2` | How many projects, besides the open one, may have a team of their own (§6); `0` turns it off |
| `ISL_BROWSER` | the one it finds | The browser that looks at the pages (§8.2); empty turns it off |
| `ISL_PREVIEW_PORT` | the port of ISL + 1 | Where the previews answer (§8.3) |
| `ISL_PREVIEW_ADDRESS` | — | Their address for the other computers, with a star: `https://*.preview.example.com` |
| `ISL_DASHBOARD_DIST` | `dashboard/dist` | Another folder with the built dashboard |
| `ISL_DATA_DIR` | `.data` | Where the databases live. Tests get a temporary one by themselves, also when a file is started without `--test`. Any other command run by hand that loads a module of `src/` opens the real ones: give it a folder of its own |

**Getting into the vault.** Where the machine has an identity of its own nothing has to be written down; the names are the
ones each vault already uses.

| Vault | How ISL gets in, the first that is there |
|---|---|
| `hashicorp` | `VAULT_TOKEN_FILE` (an agent keeps it fresh) · `VAULT_TOKEN` · `VAULT_ROLE_ID` with `VAULT_SECRET_ID` or `VAULT_SECRET_ID_FILE` · `VAULT_K8S_ROLE` with the account of the pod. Also `VAULT_NAMESPACE`, `ISL_VAULT_MOUNT` (`secret`: both versions of the KV store) and `ISL_VAULT_LOGIN` when the way in was mounted under another name |
| `azure` | `AZURE_FEDERATED_TOKEN_FILE` · `AZURE_CLIENT_SECRET`, both with `AZURE_TENANT_ID` and `AZURE_CLIENT_ID` · the identity of the machine |
| `aws` | `AWS_ACCESS_KEY_ID` with `AWS_SECRET_ACCESS_KEY` · `AWS_WEB_IDENTITY_TOKEN_FILE` with `AWS_ROLE_ARN` · the role of the container · the role of the machine. Always `AWS_REGION` |

Runtime settings — quality gates, protected paths, egress policy, budgets, policy document, scope,
schedule, models — live in the database and are edited from the dashboard, not from env.

## 39. API reference

521 endpoints. `GET /api/openapi.json` describes all of them, with the right each one needs. By area:

| Area | Count | Covers |
|---|---|---|
| `governance` | 63 | gates, protected paths, egress policy + ledger + seal + preview, audit + seal, evidence packs, RBAC, policy + simulate, cost + budget + rates, eval + freeze + compare, secrets, licences, bill of materials, copied code, signature, statements, report on the controls, settings file, webhooks + deliveries + summary, trackers, texts addressed to the agents |
| `admin` | 74 | people and invitations, their roles, rights, sessions and keys, personal data, groups, the roles of the company, its rules, models and limits, company sign-in, directory key, passwords, networks, second factor, sessions, backups, retention, databases, where the record is sent, the machines that take turns, menu, system, slow requests |
| `models` | 20 | installed models, downloads, assignments, comparison, bench |
| `runtime` · `context` · `backlog` | 14 each | boot, stop, logs, status · documents, questions, index, glossary · list, add, update, duplicates |
| `deploy` | 22 | plan, promote, the change request, drift |
| `control` | 12 | the loop, and the only addresses that drive it: start, stop, cancel, run once, estimate, restart, settings |
| `auth` · `projects` | 23 · 20 | sign-in, with the company too, password, second factor, keys for scripts, your own sessions and data · create, switch, browse, close, teams, figures, economic return, campaigns |
| `agents` · `managers` | 13 · 10 | the agents, yours and those of a plugin included, their instructions and trials · what the managers say, their rules, advice, answers |
| `proposals` · `files` · `languages` · `dora` · `notifications` | 6 each, the last 7 | list, approve, reject, reverify · tree, read, search · the added languages · the releases, how they went, undo one · read, choices, devices |
| `runs` · `chat` · `dependencies` · `flaky` · `memory` · `comments` | 5 each | |
| `inbox` | 4 | what waits, who can be given it, give, put off |
| `access-requests` · `team-views` | 3 each | ask for a page and answer · the views of the team |
| `history` | 1 | what was changed in the agents, the rules and the projects, before and after |
| `boards` | 4 | the dashboards one may see, new, change, delete |
| `look` | 5 | the name, the logos and the colours of the company, its page to sign in on, and which ISL this is |
| `browser-reports` | 4 | what broke or was slow in the browsers: the pages tell it, who looks after ISL reads it, puts it away, turns it off |
| `company-notices` | 5 | the messages of the company to everybody: the ones of now, all of them, write, change, take away |
| `research` | 8 | start a search for ideas; the desk of those who look online: ask, read, stop, delete, make it work to do |
| `skills` | 7 | what the agents can open: the list, one text, write, change, delete, look into a folder, bring in |
| `regression` · `coverage` · `review-queue` · `handbook` | 4 each | |
| 9 other areas | 3 each | |
| the other areas | 1 or 2 each | |

Lists of runs, proposals, plans, iterations, events and log lines take `before` (a number) to go back in time; the log
also takes `text`.

Notable individual endpoints:

```
GET  /api/contract                    the public surface snapshot
GET  /api/control/estimate            what a run would take (?improvements= &features=)
POST /api/control/waiting/clear       forget the runs waiting to start again
GET  /api/admin/slow-requests         the addresses that took more than a second, without what was asked
GET  /api/contract/diff?base=<ref>    what this change breaks
GET  /api/deploy/request              the pull request of the agents, as it was at the last look; POST …/look looks now
POST /api/deploy/request/bring        brings in the main branch there, or what was merged there; …/open opens one
POST /api/deploy/request/merge        merges it there and here; …/mode { keep: look | bring | merge } — both need the right to release
GET  /api/editor/changes/:id          the files of a change that waits; …/file?path&side=before|after reads one; GET /api/editor/vscode.vsix is the extension
POST /api/auth/editor                 the code that connects an editor, for who is signed in; …/token turns it into its way in
GET  /api/previews                    the changes that are running, with their links; POST { commit } starts one, DELETE …/:id closes it
GET  /api/attacks                     what gave way at the last trial attacks; POST …/run tries them, …/mode { runs, writes }, …/work { kinds }
POST /api/deploy/promote              release; { upTo, stash, override } — override needs the right to change the rules
POST /api/dora/:id/undo               take a whole release back, on the main branch   (the right to release)
POST /api/projects/:id/team           give a project a team of its own; DELETE sends it home
GET  /api/search?q=                   the exact words, in everything ISL has written down
POST /api/undo/:token                 take back what was just taken away, for ten minutes
GET  /api/admin/users/:id             one person: what they can open in each project and why, sessions, keys, what they did last
PUT  /api/admin/users/:id/roles/:project  { role, until }: a role in one project, for ever or until a day; DELETE goes back to the usual one
GET  /api/auth/sso/start              to the sign-in of the company; it comes back to /api/auth/sso/callback
POST /api/admin/sso/me               an administrator connects their own account to the one of the company   (admin)
GET|PUT /api/admin/sso                the service of the company: { on, issuer, clientId, secret, address, domains, create, groupsClaim, … }   (admin)
POST /api/admin/scim/key              a new key for the directory of the company, shown once   (admin)
*    /scim/v2/Users, /scim/v2/Groups  what the directory calls (SCIM 2.0), with that key and nothing else
GET|PUT /api/admin/security           { secondFactor, passwords, network }: how people get in   (admin)
PUT  /api/admin/groups/:id/roles/:project  { role }: a role for everybody in the group; `*` is every project not closed
GET|PUT /api/admin/company-rules      what every project has to ask: { gates, coverage, protectedPaths, rules, personReleases }   (company rules)
GET|PUT /api/admin/approved-models    { on, models }: the only models that may be used, `*` for anything   (company rules)
GET|PUT /api/admin/limits             { limits: [{ of: person | group | project, who, period, tokens, cost }] }   (company rules)
POST /api/review-queue/:id/assign     { to, hours }: who decides on a change; `to: null` leaves it to everybody
POST /api/review-queue/duty           { automatic, hours }: give every new change to somebody
GET  /api/admin/users/:id/data        everything ISL has about a person   (admin; your own is /api/auth/my-data)
POST /api/admin/users/:id/erase       the account goes, and its name with it   (admin)
POST /api/admin/roles                 { name, description, capabilities }: a role made by the company   (admin)
PUT  /api/projects/:id/closed         { closed }: only who has a role in it sees the project
POST /api/auth/confirm                { password }: it is still you, for a quarter of an hour
GET  /api/projects/browse?dir=        the folders of the machine ISL runs on, to choose a project (who manages the projects)
GET  /api/admin/secrets               where the key and every secret are, never what they are; POST …/read reads the vault again   (admin)
GET  /api/admin/machines              the machines that take turns, and the last copy; POST …/hand-over lets another one go on   (admin)
GET  /api/ready                       200 where ISL is at work, 503 on a machine that waits: for whatever sends people to one of them
GET  /api/vault                       whether who asks may write a place in the vault instead of a password
GET|PUT /api/admin/project-folders    { folders }: where who is not an administrator can add projects (administrators)
GET  /api/files/search?q=             the project's files by name
POST /api/managers/:name/enabled      turn a manager on or off
GET  /api/managers/today              what happened, what is stuck, what comes next
GET  /api/managers/try?key=&value=    how often another threshold would have raised an alarm in the last 60 days
POST /api/managers/advice/:id         { decision: follow | ask | postpone | close, days, reason }
POST /api/services/try                try the calls between services that change nothing
POST /api/coverage/measure            start a real coverage run
GET  /api/coverage/measured           its state and result
GET  /api/governance/evidence/:id     an evidence pack (?format=html for the auditor's copy)
GET  /api/governance/controls         the report on the controls (?from= &to= in milliseconds, &format=html|csv &language=)
GET  /api/governance/signing          the public keys of ISL, and whether it signs the commits
GET  /api/governance/attestations/:id a statement of where a change comes from, signed (in-toto, SLSA)
POST /api/governance/attestations/verify   is this statement ours, and untouched?
POST /api/governance/copied/scan      search the whole project for code copied from its libraries
GET|POST /api/admin/forwarding        where the record is sent; /:id to change or remove one, /:id/try to try it   (settings and control)
POST /api/governance/policy/simulate  what a draft policy would have changed
POST /api/governance/eval/compare     is this configuration safe to promote?
GET  /api/governance/egress/ledger    what left, and to whom, one page at a time (?before= &limit= and a filter for each column)
GET  /api/governance/audit            the same for the record of who did what, with the state of its chain
GET  /api/timeline                    what changed in the open project in a period: releases, models, instructions, rules (?from= &to=, or ?days=)
GET  /api/admin/audit/page            the same record for who looks after it, in every project   (audit)
POST /api/notifications/mark          { ids, mark: away | unread | null }: only for the person who asks
POST /api/agents/plugins/look          who is in the folder of a plugin, before anything comes in   (admin)
POST /api/agents/plugins               bring all of them in, or up to date                         (admin)
DELETE /api/agents/plugins/:name       take them all away, with a way back                         (admin)
GET  /api/agents/:id/prompts          the versions of an agent's instructions, with their results
GET  /api/conversations?run=          what an agent said and did in a run (?iteration= for the tasks of the loop)
POST /api/writing-language            the language the agents write in; null follows the readers
GET  /api/preferences                 per-user settings (scoped by session, never by a body param)
```

## 40. Data model

**96 tables.** Platform (`platform.db`):

`projects` · `users` · `sessions` · `audit` · `audit_checkpoints` · `platform_settings` ·
`egress_ledger` · `egress_checkpoints` · `model_usage` · `user_prefs` · `project_roles` · `custom_roles` ·
`people_groups` · `group_members` · `group_roles` · `company_identities` ·
`api_keys` · `push_devices` · `bench_results` · `campaigns` · `campaign_parts` · `boards` ·
`team_views` · `change_history` · `access_requests`

Per project (`agents.db`):

`agents` · `proposals` · `runs` · `events` · `messages` · `settings` · `kpi` · `logs` ·
`iterations` · `phases` · `tasks` · `plans` · `features` · `functions` · `notifications` ·
`health_snapshots` · `debt_snapshots` · `improvement_signals` · `flaky_events` · `error_events` ·
`anomalies` · `memory` · `documents` · `doc_findings` · `context_kv` · `context_questions` ·
`knowledge_embeddings` · `manager_briefs` · `manager_messages` · `manager_advice` · `manager_history` ·
`signal_outcomes` · `boot_times` · `best_practices` · `compliance_runs` · `compliance_findings` · `compliance_files` · `deploy_plans` · `terraform_findings` · `webhooks` ·
`review_queue` · `work_queue` · `leadership` · `flaky_tests` · `model_attempts` ·
`model_assignment_log` · `deployments` · `deployment_commits` · `agent_prompts` ·
`conversations` · `conversation_messages` · `chat_threads` · `notification_reads` · `notification_marks` ·
`manager_decisions` · `looks` · `trackers` · `outside_items` ·
`outside_pages` · `change_requests` · `deliveries` · `attestations` ·
`skills` · `skill_choices` · `skill_openings` · `handbook_use` · `research_notes` ·
`online_request` · `brought_in` · `attacks` · `comments` · `inbox_given` · `inbox_later`

Two tables are **hash-chained** (`audit`, `egress_ledger`) with a checkpoint table each. More than one process may write in
them — the main server and the teams (§6) — so a row is added only if it follows the last one, and tried again if not. A row the database has no time for waits in memory,
and when the process ends first it is left in `.data/record-late-*.json`, for the next one that opens the database to write.

**Migrations have a number.** `src/migrations.js` lists the steps that bring an older database here. Each runs once,
in a transaction, and the number of the last one is in the file (`PRAGMA user_version`). A step that fails leaves
the database as it was and says which one it is; a database written by a newer ISL is refused instead of being
damaged.

**Backups.** Once a day, and whenever you ask (*Administration → Backups*), every database is copied whole into
`backups/` in the data folder, with a fingerprint for each file. Going back to one checks the fingerprints, saves
what there is now, and swaps all the files or none while ISL starts. Sessions are not copied, and neither is
`secret.key`: without it the encrypted secrets in a backup cannot be read, so keep a copy of the key elsewhere. What is in
the vault of the company is not in a backup either: only its place is.

**Retention.** After the backup, and only if it succeeded, what is too old goes away: the diff and the answers of the
runs that changed nothing (a year), diaries such as errors, read notifications and messages between managers (a
year), and the list of the calls to the models (90 days), which is sealed and moved to a compressed file that can
still be proved. A change that landed keeps everything, and the audit record is never touched. Every period can be
changed, or set to forever.

## 41. Events

One WebSocket, one event stream. Types include `hello`, `state`, `log`, `agent.token`,
`agent.started/finished`, `impl.token`, `impl.repair_started/repair_finished/left_out`, `control.stuck`, `iteration.started/phase/finished/plan/replayed`,
`proposal.*`, `verify.*`, `manager.brief`, `services.tried`, `context.glossary`, `project.activated`, `project.changed`,
`config.changed`, `budget.reached`, `team.changed`, `preview.changed`, `attacks.started/finished`.

> **An architectural rule this stream taught:** the client's event log is a bounded tail
> (`MAX_EVENTS = 500`), and one chatty type — `manager.brief` at ~170/minute — fills it in under
> three minutes. A run lasts longer, so `iteration.started` is **evicted mid-run**. Any state derived
> by folding the log therefore concludes no run exists and treats later phase events as orphaned.
> Run state is tracked incrementally in the store, where each event is seen once and nothing is
> evicted. **Never derive live state from a buffer that forgets.**

## 42. Source map

```
src/
  server.js              HTTP + WebSocket entry point
  config.js              live bindings, project resolution, guardrail globs
  db.js                  per-project SQLite Proxy
  db_iteration.js        iteration/backlog/notification tables
  ollama.js              THE model choke point (egress firewall + cost meter)
  openaiProvider.js      OpenAI-compatible adapter
  sqlite.js migrations.js  opening a database, and bringing an older one here
  closedDatabase.js        an encrypted one, that answers like the SQLite of Node
  bus.js logger.js glob.js files.js languages.js  primitives
  orchestrator.js apply.js chat.js summary.js doctor.js
  tools/         index · codeTools · libraryDocs · measure
  bench/         bench · child (the same exercises for every model)
  connect/       webhooks · channels · digestSender · smtp · push · trackers · trackerKinds · say
                 trackerTalk · trackerAzure · trackerBitbucket · trackerErrors · errorReport · serviceNow
                 companyPages · outsidePages · pageServices (what the company wrote elsewhere)
                 forwarding · forwardFormats (the record, to the systems of the company)

  core/          controller · scheduler · autonomy · scope · policy · costMeter
                 egress · evalHarness · evidencePack · reviewQueue · trust
                 decisionNetwork · crossProject · improvementWindows · governance
                 models · failure · semaphore · offLimits (what no agent or page may open)
                 vault (the one of the company)
                 outbound (every call to an address somebody typed) · untrusted (texts from outside)
                 lockfiles · conversation · transcript · handover · calibration · language · similar
                 machine (free disk, memory and load) · fileMemo (what was worked out from a file, until it changes)
                 modelPlace · modelContext · repetition · pace · runEstimate · modelComparison · modelOutcomes
                 browser (the one of this machine, without a window) · containerEngine · settingsFile · workQueue
                 signing (the key of ISL) · attestation · controlsReport · controlFacts · version · readDiff
  iteration/     engine · planner · parallelImplementer · implementer · graders
                 securityGate · safetyGate · deadCode · contractDiff · changeBudget
                 blastRadius · impactRank · structuralScan · coverageScan · coverageRun
                 healthIndex · refactorPlan · frontendAudit · backlogDedup · bisect
                 flaky · changelog · digest · regression · researcher · websearch
                 langRunners (53 adapters) · sandboxTools · pathGuard
                 cataloger · codeUnits (functions and classes, in every main language)
                 surveyor · promote · takenBack · llm · importGraph (who uses what, in every main language)
                 nearTests (where the suite is slow, the tests that speak of the change go first)
                 planReading · planReview · proof · colleague · searchEngines · libraryNews · goal
                 duel (two models on a critical task) · projectMap · proposalEvidence · changedLineCoverage
                 scopeGate · conflictGate · behaviourGate · staticAnalysis
                 copiedCode · copiedSearch · copiedWorker (code that a library has too)
  platform/      platformDb · hashChain · capabilities · rbac · rights · people · projects · activeProject · users
                 authMiddleware · routes · featureRoutes · routes/codeIntelRoutes
                 routes/governanceRoutes · dbExplorer · accessPolicy · inbox
                 signIn · passwords · loginGuard · secondFactor · totp · secretBox · securityHeaders
                 backups · restore · retention · archive · housekeeping · routes/authRoutes · routes/peopleRoutes · routes/dataRoutes
                 groups · sso (OpenID Connect) · jwt · scim · network · passwordRules · personalData · routes/companyRoutes
                 routes/managerRoutes · compression · slowRequests · browserReports · routes/browserReportRoutes
                 teams (more projects at work together) · keys · notices · search · undo · recentEvents
                 projectsOverview · apiDescription · prometheus · look · companyNotices · lookAs (as a role sees it) · routes/{openRoutes,trackerRoutes,deviceRoutes,lookRoutes}
                 editors · changeFiles · vscodeExtension · zip · routes/editorRoutes
                 keptSecrets (all of them, and what is done when the key changes) · closeDatabases (encrypting them at the start) · vaultGate · routes/secretRoutes
                 machines (what ISL knows of the others) · routes/machineRoutes
                 campaigns · campaignsDb · economics · timeline · logPages · routes/{campaignRoutes,portfolioRoutes}
                 boards (the dashboards people make) · sharing (who else sees what somebody made) · routes/boardRoutes
                 comments · presence (who is looking at the same thing) · inboxCare (given, put off) · accessRequests ·
                 teamViews · changeHistory (before and after) · routes/togetherRoutes
  keep/          several machines: keeper (the program that keeps the turn and starts the server) · store · postgres · copy ·
                 blocks · decide (whose data are the good ones) · waiting (what a machine answers meanwhile) · onlyInTurn
  context/       contextManager · contextAgent · contextDb · codeScan · extract
                 ingest · knowledgeIndex · scanNotes · glossary · companyWords
  agents/        registry · specialists · custom · trials · runner · roles
                 pluginFolder · plugins · skills · skillLines · teamWork · team.json · ours/ (the team that comes with ISL)
  handbook/      pages (reading a page, and what makes it well made) · check · forWork (what goes in front of whom, and the tool) · trades
                 versions · use · languages/ · frameworks/ · security/ · craft/
  managers/      index · baseManager · one file for each manager (Reliability, Context, Compliance and Deployment
                 live beside what they look after)
                 policy (thresholds, freedom, who comes first) · advice · actions · measures · history
                 details · duties · replay · today · signals
  memory/        memoryDb
  deploy/        deployManager · autoPromote · prPublisher · depScan · cveRemediate
                 cloudDetect · deployDb · releases
                 dora · deploymentsDb · productionSignal · undoRelease · changeRequests
  sandbox/       worktree · container · runSuite (the only way to run a suite) · signHead
  workbench/     workbench · workbenchAgent · bootTimes · bootInside · startServer · looks · measurePage · previews · previewDoor ·
                 attacks · attackDriver
  reliability/   reliabilityManager · outcomes (did the correction help?)
  bestpractices/ bestPracticesDb · complianceDb · complianceManager · seed · seedExtended
  runtime/       controller · compose · opsAgent
  services/      inventory · contracts (what the services ask each other)

dashboard/src/
  pages.js       every page and tab, once · tabViews.jsx draws them
  App.jsx store.js hooks.js api.js liveKeys.js i18n.js i18n/it/
  views/         one file for each tab
  components/    shared pieces · shell/ (menu, top bar) · one folder for each area
  team.js        which project this page is showing
  index.css      the look: two themes, high contrast, the palette for who does not tell green from red
  fonts/         the letters, the same on every computer
dashboard/tailwind.config.js   the few names views may use: seven sizes, four status colours and the greys, eight colours
                          for categories. design-system.test.js refuses anything else, and measures every contrast
dashboard/catalog/        every shared component in every state, on one page
dashboard/wordsInPieces.js     the Italian, cut where the pages are cut
tools/look.mjs            how every component and every page looks, beside another commit: catalog.mjs · pages.mjs · pictures.mjs
dashboard/public/sw.js    the notifications that arrive with the page closed
editors/vscode/           the extension for Visual Studio Code: extension.js, and what it is made of in lib/

supervisor.mjs           heap sizing + auto-restart; with ISL_POSTGRES it starts keep/keeper.js
Dockerfile compose.yaml  ISL in containers, with its PostgreSQL
ISL.md                   this document
ISL_IMPROVE.MD           the backend improvement roadmap and its implementation log
ISL_Frontend_improvment.MD   the dashboard roadmap and its implementation log
```

## 43. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Model calls refused | The egress policy is `local-only` and the provider is remote. Security & rules → Policy → Data egress. |
| "budget stop" in the logs | A hard cost budget was reached: the run stopped too, and its work was kept. Raise the budget in Security & rules → Policy → Cost, then restart it. |
| "the branch moved while this was being made" | Something else landed on the work branch during the run. The work is kept: restart the run. |
| "This project already has a team" or "Its folder is also the one of …" | Two teams would write in the same place. Open the project from *Projects*, or send that team home first. |
| A team does not start | The reason is in the log of ISL. Starting it again from *Projects* is safe: its work is in its own database. |
| Notifications do not arrive with the page closed | They need `https` or `localhost`. On an iPhone, add ISL to the home screen first. *Try* on the device says what the service answered. |
| A page is slow | System → Status shows an administrator which addresses take more than a second. |
| Approve returns 409 | Segregation of duties: you authored that change. Another eligible reviewer must decide. |
| Coverage says "not measured" | Install the coverage provider it names — the command is pinned to your runner's version. |
| Contract diff refuses to run | The base commit yielded an empty surface; the comparison would be meaningless. Check the ref. |
| The loop stops after hours | You launched `src/server.js` directly. Use `npm run serve`. |
| Nobody can sign in | `npm run account -- list`, then `invite <email>` for a new code, or `reset-2fa <email>` for a lost phone. |
| "Too many attempts" | Somebody typed a wrong password too many times. Wait what it says, or restart ISL. |
| Webhook "leads inside this network" | It is refused on purpose. An administrator can allow that computer in Policy → Other tools. |
| ISL does not start: "… is in the vault, and ISL cannot read it" | A variable of `.env` is in the vault, and the reason is after the colon. ISL goes on trying; to start without the vault, write the value itself in its place. |
| "This machine is waiting" | Another machine is at work, or this one cannot take its turn: the reason is on that page and in the log. |
| "ISL_POSTGRES is written, so this machine takes turns with others" | The server was started by hand. Use `npm run serve`. |
| ISL stops and starts again on another machine, with nobody asking | PostgreSQL did not answer for twenty seconds. The log of that moment says it; a longer `ISL_TURN_S`, the same everywhere, waits more. |
| A secret "closed with a key that is lost" | The key it was closed with is not here any more. Put it in `ISL_SECRET_KEY_BEFORE` and start again, or write the secret again. |
| "is encrypted with another key", or "ISL_DATABASE_KEY is not written" | The databases were encrypted with a key that is not in `.env` any more. Put it back: nothing else opens them. |
| "An encrypted database needs the package …" | It is optional, so an installation without it goes on. Run `npm install` in the folder of ISL, with the file `.npmrc` that comes with it: without that, npm tries to compile it and leaves it out where there is no compiler. |
| Webhook address "cannot be read" | `ISL_SECRET_KEY` or `secret.key` changed. Put the old one back, or add the webhook again. |
| GitHub says a commit is "Unverified" | ISL signs the commits and GitHub does not know its key. Add the public key *For git* (Policy → Record) as a signing key of the account that pushes, or turn the signature off. |
| The record does not reach a system | *Admin → Send the record* says what it answered. "Self-signed certificate" means that ISL does not know who made it: start it with `NODE_EXTRA_CA_CERTS`. |
| Dashboard changes do not appear | Rebuild: `npm --prefix dashboard run build`. |
| A feature works on one project, not another | A live binding was captured into a module-level `const`. See §4. |
| An iteration is stuck | The watchdog aborts it after `ITERATION_MAX_MINUTES`; Runs → Problems offers a restart from the right phase. |

## 44. Glossary

| Term | Meaning |
|---|---|
| **Iteration** | One turn of the loop: plan → implement → grade → commit or roll back |
| **Phase** | One of the ten stages of an iteration |
| **Veto** | A deterministic refusal no score can override |
| **Blast radius** | What breaks if a given file is wrong |
| **Land rate** | Share of an agent's changes that survived every gate and committed |
| **Trust** | `probation` / `trusted` / `proven` — earned latitude to auto-land |
| **Stabilise mode** | Health is falling; all auto-land latitude is revoked |
| **Golden surface** | A snapshot of working behaviour, used to detect regressions |
| **Work branch** | Where ISL commits; `main` is never touched |
| **Promotion** | The separate, gated fast-forward from work branch to base |
| **Scope** | The human-set improvement focus |
| **Team** | The process that works on one project; the open project has the main one, others may have their own |
| **Egress** | Anything ISL sends to a model |
| **Evidence pack** | A signed, self-contained record of one change's full change-control history |
| **Segregation of duties** | The identity that authored a change can never approve it |
| **Underpowered** | A statistic with too few samples to conclude anything — reported as such, not as a number |

---

*ISL improves other software, and increasingly itself. Every claim in this document is either
implemented in the source it names or explicitly marked as outstanding — that distinction is the
point, and it is the same standard the system applies to its own measurements.*
