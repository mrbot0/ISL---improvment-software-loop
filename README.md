# ISL — Improvement Software Loop

**An autonomous system that improves other people's code and refuses to break what it touches.**

Point it at a directory of code — any language, any layout — and ISL reads it, decides what is worth
changing, writes the change in an isolated sandbox, puts it through a battery of checks, and commits it
**only if it passes all of them** — on a branch of its own, `agents/auto-improve`. Your main branch moves
when you promote that work, not before.

Version **2.0.0** · Node ≥ 22.5 · six production dependencies (`express`, `ws`,
`dotenv`, `diff`, `pdf-parse`, `mammoth`) · native SQLite, no ORM.

**In a hurry?** Go to [Startup](#startup). How every part works, in detail: [ISL.md](ISL.md).

[The problem](#the-problem-it-solves) · [One iteration](#how-one-iteration-works) · [Agents](#the-agents) ·
[Managers](#the-agent-managers) · [Projects](#multi-project) · [Dashboard](#the-dashboard) ·
[Connections](#what-it-can-talk-to) · [Startup](#startup) · [Looking after it](#looking-after-it) ·
[Configuration](#configuration) · [Tests](#tests) · [License](#license)

---

## The problem it solves

A language model can write a plausible change. It cannot tell whether the change works.

The difference between an assistant that suggests and a system you can leave running comes down to
one thing: what happens when the change is wrong **and looks right**. ISL is built around that
question. Every check described below exists because a specific defect got through, reached users,
and was reconstructed afterwards.

A few examples, all real and documented in the code:

| What got through | Why nothing stopped it |
|---|---|
| A file that does not compile | review is weighted 0.2 → the total stayed around 80 against a threshold of 60 |
| An entirely red test suite | tests are weighted 0.15 → total 83 |
| A search bar made unusable | the reviewer gave it **95 out of 100** |
| A field added to a schema with no migration | it compiles, the tests pass, the service starts |

From that comes the principle holding everything up: **a model's judgement is not a guarantee.**
Wherever a check can be mechanical, it is mechanical.

---

## How one iteration works

Ten phases, in sequence, inside a separate git worktree:

```
catalog → survey → plan → implement → review → security → regression → test → workbench → finalize
```

**`catalog`** catalogues the code as it really is: files, functions, complexity, hot spots.
**`survey`** looks for work worth doing, starting from evidence — real TODOs at real line numbers,
empty `catch` blocks, files with no tests, service-to-service seams with no timeout.
**`plan`** turns that evidence into small, verifiable tasks, each one declaring the files it touches.
**`implement`** runs the tasks (see *Working in parallel*), then asks whoever made a mistake to correct it. What stays
wrong is left out, and the good work goes on without it.
**`review` · `security` · `regression` · `test`** judge the result from four different angles.
**`workbench`** is the phase that earns its place: it **actually starts the application** and rejects
the change if it no longer boots — the failure every unit test in the world sails past untouched.
**`finalize`** decides: commit to the work branch, or roll back.

### The gates

At the end the change meets a set of **deterministic vetoes**. None of them asks a model for an opinion:

`parse` (the file does not compile) · `test` (it broke a suite that used to pass) · `regression` (it
removed something public) · `security` · `scope` (an identifier that is used and bound nowhere) ·
`conflict` (unresolved merge markers) · `schema` (a field with no migration) · `intent` (the diff
does not match the task title) · `behaviour` · `dead-code` · `coverage` · `duplicate-member` (a class that defines a
method twice) · tests that notice no mistake (if you turn that on) · the application no longer starting · and the operator's own rules: paths no agent may touch, and a test
with every change if you ask for it.

Two phases do ask a model for a mark, review and security. They read the whole diff, part by part, and the worst part
counts. If another installed model of similar size can do it, whoever wrote the change does not judge it. And **no answer
is no mark**: when the model is down the work is kept and waits for a review; it never lands on an assumed score.

Before the review mark, **specialist reviewers** can read the change too, if you have brought some in: up to two, chosen by
what the change is about. They give points, never a mark, and every point has to quote a line of the diff or it is thrown away.

Next to them, the **per-dimension floors**. A weighted average answers *"how good is this overall"*;
committing is a different question: *"is there anything that disqualifies it on its own"*. An average
dilutes by construction — that is why a file that would not compile scored 80. A dimension below its
floor disqualifies the change whatever the total says, and the floors are configurable without
touching code.

---

## The agents

Twenty-one specialists, [a team of 83](#the-team-that-comes-with-isl), and the ones you add. They are not
separate processes: they are **the personas the implementer puts on** depending on the task, each with its
own objective, its own file scope and its own leaning toward strictness.

| Agent | What it looks for |
|---|---|
| 🛡️ **Security Auditor** | Authorization holes, injection, unvalidated input, exposed data |
| 🧪 **Test Engineer** | Coverage on untested branches, above all errors and edge cases |
| ⚡ **Performance Engineer** | N+1 queries, missing indexes, unbounded fetches, needless re-renders |
| 🧹 **Code Quality** | Duplication, dead code, error handling, naming |
| ♿ **Frontend / A11y** | Accessibility: names, keyboard reachability, focus, contrast |
| 🔗 **Services / Integration** | The seams between services: contracts, timeouts, retries, behaviour under failure |
| 🔧 **Workbench** | That the application starts, serves and builds — not that it passes tests |
| 🛟 **Resilience Engineer** | Timeouts, retries, idempotency, graceful degradation |
| 📋 **Compliance Engineer** | Best-practice violations, per language |
| 📚 **Documentation Engineer** | Documentation that has stopped matching the code |
| 🏗️ **Infrastructure Engineer** | IaC, containers and CI kept in line with the code |
| 🧱 **Refactoring Engineer** | Module boundaries, shared logic, coupling |
| 🎨 **UX Engineer** | Usability, consistency, loading and empty states |
| 🗄️ **Database Engineer** | Migrations, indexes and queries: the schema and the code that uses it agree |
| 📦 **Dependency Keeper** | One library at a time to a newer version, after reading what changed |
| 📈 **Observability Engineer** | Logs, measures and traces where a failure would be silent today |
| 🌍 **Translation Engineer** | Texts fixed in the code, missing entries, plurals, dates and numbers |
| 🔏 **Privacy Engineer** | Personal data collected without a reason, kept too long, or in the logs |
| 🔌 **API Engineer** | Clear contracts, consistent errors, a description that matches |
| ⬆️ **Upgrade Engineer** | A new major version of a framework, in steps that can be tried |
| 🐞 **Debugger** | An error you paste: finds the cause, shows it with a test, corrects it |

Each one gets, in its prompt: the project profile, the rules it must not break, the risks already
recorded for that area, and **the standing rules** — lessons drawn from defects that reached users
after crossing an entirely green pipeline.

### The team that comes with ISL

Beside those twenty-one, every project has a whole team: **[Agentic Virtual Team](https://github.com/mrbot0/ClaudeDev)**, an
MIT plugin for [Claude Code](https://claude.com/claude-code), whose 83 agents and their skills are inside ISL. There is
nothing to bring in: they are there when a project is opened. What each one does is read from the tools it has:

| Role | Who | What it does here |
|---|---|---|
| **Writes** | has a tool that edits files | Gets tasks from the plan, when the work is about what it knows |
| **Reviews** | says it reviews, and cannot write | Reads the changes it knows about, before the mark |
| **Advises** | everybody else | Reads the plan before anybody starts, when it is about what it knows, and answers the questions of its colleagues |

Where they come into the work:

- **The plan** names only the ones the work is about, eight at most. Terraform files call the one that writes Terraform.
- **Before the code is written**, the adviser closest to the plan reads it. What it says goes to the second reader of the
  plan, who checks it against the code.
- **Before the mark**, up to two reviewers read the change.
- **Every manager has some of them**, chooses their models, and offers the one that can look into what it has just told you.
- **The twenty-one of ISL open their guides**: the Security Auditor the one on threat modeling, the Database Engineer the one
  on your engine.

They do not go looking for work on their own, so they add no rounds. They do add calls: one for each plan and up to two for
each change. Both numbers are in *Security & rules → Policy*, and 0 turns them off. *Metrics → Cost & tokens* shows the rest.

Agents have no shell here, and the scripts of the skills are not run. One whose trade is to run something, such as a scan or
a release, reads the code, says what it sees, and says what no tool has checked. Their instructions are written in
Italian; the language they answer in is the one you choose.

You can rewrite, switch off or delete any of them. One you deleted stays away, and one you rewrote keeps your words when a
new version of ISL brings a different team.

<details>
<summary><b>24 that write</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **API engineer** | REST, gRPC, GraphQL and event endpoints built from a contract | Services | `induction-method` · `api-engineering` |
| **Backend engineer** | Services, business logic and data access, test first | Services | `backend-engineering` · `induction-method` |
| **CI pipeline engineer** | Pipelines for GitHub Actions, GitLab CI, Azure Pipelines and Bitbucket | Deployment | `ci-pipeline` |
| **Cloud platform engineer** | AWS, GCP and Azure: services, least-privilege access, networking, SDK code | Deployment | `cloud-platform` · `induction-method` |
| **Code porting** | Moves code to another language, module by module, keeping its behaviour | Implementation | `code-porting` · `induction-method` |
| **Container orchestration** | Container images, Kubernetes manifests and Helm charts that are safe and repeatable | Deployment | `containers-k8s` |
| **Data engineer** | Data pipelines, reversible migrations, data quality checks | Data | `data-engineering` · `induction-method` |
| **Database porting** | Moves a database to another engine: types, dialect, procedures, data | Data | `database-porting` · `induction-method` |
| **Debugging RCA** | The root cause of a bug, shown by a failing test before it is explained | Reliability | `root-cause-analysis` · `tdd-cycle` |
| **Dependency manager** | Lockfiles, licences and vulnerabilities of the libraries, and their updates | Security | `dependency-management` |
| **Dev environment** | A development environment anybody can recreate: devcontainer, pinned tools | Workbench | `dev-environment` |
| **E2E quality** | Integration, contract and end-to-end tests without a browser | Quality | `e2e-integration-testing` |
| **Frontend engineer** | Web interfaces inside the design system, accessible from the start | Implementation | `frontend-engineering` · `induction-method` |
| **Git branch conflict** | Merge, rebase and cherry-pick conflicts; backports | Reviews | `branch-conflicts` |
| **Infrastructure provisioning** | Terraform or equivalent, one environment at a time | Deployment | `infrastructure-as-code` |
| **Integration engineer** | Third-party APIs, queues, webhooks, payments, identity | Services | `integration-engineering` · `induction-method` |
| **Mobile engineer** | iOS, Android and cross-platform apps: offline, permissions, safe storage | Implementation | `mobile-engineering` · `induction-method` |
| **Observability SRE** | Logs, metrics, traces, service goals and alert rules | Reliability | `observability-sre` |
| **Platform porting** | Moves software to another system, processor or cloud | Workbench | `platform-porting` · `induction-method` |
| **Playwright test** | Browser tests written from the acceptance criteria | Quality | `playwright-testing` |
| **Prototyping** | Throwaway prototypes, to confirm what is wanted | Implementation | `prototyping` |
| **Refactoring synthesizer** | Turns the approved remarks of a review into one small patch | Implementation | `patch-synthesis` |
| **Security engineer** | Sign-in, permissions, sessions, encryption and secrets, tested with abuse cases | Security | `security-engineering` · `induction-method` |
| **Technical writer** | Manuals, installation guides, release notes | Context | `technical-writing` |

</details>

<details>
<summary><b>18 that review the changes of the others</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **Accessibility UX** | WCAG 2.2 AA: semantics, keyboard, focus, screen readers | Implementation | `review-accessibility` |
| **Architecture design pattern** | Layers, import cycles, SOLID, code smells | Implementation | `review-architecture` · `overengineering-guardrails` |
| **Best practice idiomatic** | The idioms of the language and the rules of the team | Compliance | `review-best-practices` · `practice-brief` |
| **CI/CD release** | Pipelines, Dockerfiles, Terraform, version numbers, release notes | Deployment | `review-cicd` |
| **Compliance regulatory** | Personal and payment data against GDPR, HIPAA and similar rules | Compliance | `review-compliance` |
| **Data encoding format** | Text encodings, numeric precision, JSON, Protobuf, Avro, Parquet | Data | `review-data-encoding` |
| **Database optimizer** | N+1 queries, bad plans, indexes, locks, unsafe migrations | Data | `review-database` |
| **Doc API contract** | Breaking changes, and contracts that no longer match the routes | Services | `doc-api-sync` |
| **Induction algorithmic** | Loops and recursion: invariants, base cases, termination, complexity | Throughput | `induction-method` · `overengineering-guardrails` · `review-algorithms` |
| **Integration dependencies** | Timeouts, retries and limits of clients, queues and libraries | Services | `review-integrations` |
| **Knowledge security** | Known vulnerabilities in the exact versions that are locked | Security | `review-known-vulnerabilities` |
| **Language interoperability** | The two sides of FFI, JNI, cgo, WebAssembly and native bindings | Services | `review-interop` |
| **Legacy modernization** | Deprecated APIs, old versions, technical debt | Compliance | `review-legacy` |
| **Localization** | Fixed texts, dates, numbers, currencies, right-to-left | Implementation | `review-localization` |
| **Performance profiling** | Processor, memory, input/output and cache on the busy paths | Throughput | `review-performance` |
| **Resource concurrency** | Leaks, races, deadlocks, blocking calls in async code | Throughput | `review-concurrency` |
| **Security SAST** | OWASP Top 10 and CWE, from where data enters to where it does harm | Security | `review-security-sast` |
| **Testing regression** | Whether what changed is covered by tests that mean something | Quality | `regression-testing` |

</details>

<details>
<summary><b>41 that advise</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **Acceptance traceability** | From each requirement to its code and its test | Quality | `acceptance-traceability` |
| **API design** | API contracts before the code: errors, versions, pagination | Services | `api-design` |
| **Architecture lead** | Plans the architecture, and fixes the contracts others share | Implementation | `lead-planning` |
| **Architecture modeling** | Two or three different architectures, compared and scored | Implementation | `architecture-design` · `overengineering-guardrails` |
| **Cloud cost FinOps** | What the infrastructure costs, and where to save | Costs | `finops` |
| **Context knowledge** | Collects what is known about the project, and hands out the part needed | Context | `context-intake` · `context-pack` · `untrusted-content` |
| **Decision scribe** | The decisions taken, and a summary for who was not there | Knowledge | `decision-journal` |
| **Delivery lead** | The order of the steps of a release | Deployment | `lead-planning` |
| **Deployment orchestrator** | Blue/green and canary releases, and when to go back | Deployment | `deployment-strategy` |
| **Development lead** | Development in waves of tasks | Implementation | `lead-planning` · `wave-execution` |
| **Devils advocate** | The strongest objections to an important decision | Risk | `devils-advocate` |
| **Document ingestion** | Reads PDF, Word, Excel, slides and mail with exact references | Context | `document-ingestion` · `untrusted-content` |
| **Document synthesis** | Digests the sources, with contradictions and open questions | Context | `document-synthesis` · `untrusted-content` |
| **Domain modeling** | Entities, invariants and boundaries of the domain | Data | `domain-modeling` |
| **Dynamic security testing** | Security scans of a running application in a test environment | Security | `dynamic-security-testing` |
| **Engineering manager** | Which flow a request needs, and who takes part | Director | `orchestrate-flow` · `team-scheduler` |
| **Feature research** | What the system does today, and which functions are missing | Director | `feature-research` · `untrusted-content` |
| **IaC architect** | The structure of infrastructure as code: modules, state, environments | Deployment | `iac-architecture` |
| **Incident response** | Runbooks, timelines, and postmortems without blame | Operations | `incident-response` |
| **Knowledge curator** | Latest versions, deprecations and end-of-life dates | Knowledge | `external-knowledge` · `untrusted-content` |
| **Lessons learned** | Turns mistakes into lessons backed by evidence | Knowledge | `lessons-learned` |
| **Mail archive analyst** | Key, open and closed points in a folder of saved mail | Context | `mail-analysis` · `untrusted-content` |
| **Model budget meta** | What a run costs in tokens against its budget | Costs | `budget-control` |
| **Oversight monitor** | Whether the leads respect limits, gates and approvals | Reviews | `oversight` |
| **Port equivalence verifier** | Whether the old and the new version behave the same | Workbench | `port-equivalence` |
| **Porting lead** | The order in which to move a system elsewhere | Implementation | `lead-planning` |
| **PR git ops** | Title, text and checklist of a pull request | Deployment | `pr-gitops` |
| **Product lead** | Plans how the requirements are collected | Director | `lead-planning` |
| **Project reporter** | Status updates in plain language | Director | `project-reporting` |
| **Quality lead** | Who should review what, and in which order to fix it | Quality | `lead-planning` · `reviewer-routing` |
| **Requirements elicitation** | The right questions, and requirements that can be checked | Director | `requirements-elicitation` |
| **Requirements quality** | Ambiguities, gaps and contradictions in the requirements | Director | `requirements-quality` |
| **Risk register** | The risks, how likely they are, and the plan B | Risk | `risk-register` |
| **Supply chain security** | Bills of materials, signatures, provenance, licences | Security | `supply-chain` |
| **Support triage** | Sorts what users report: bugs, requests, questions | Operations | `support-triage` · `untrusted-content` |
| **Team evaluator** | How well agents and models are doing | Insights | `team-evaluation` |
| **Technology advisor** | Compares technologies on support, security, cost and lock-in | Knowledge | `technology-advisory` · `untrusted-content` |
| **Test data** | Invented data that looks real, edge cases included | Quality | `test-data` |
| **Threat modeling** | Threats to the architecture, before the code | Security | `threat-modeling` |
| **UX design** | User flows, wireframes and the design system | Implementation | `ux-design` · `frontend-libraries` |
| **Wave planner** | Splits an architecture into tasks of the right size | Implementation | `wave-planning` · `overengineering-guardrails` |

</details>

<details>
<summary><b>What becomes of the 117 skills</b></summary>

| Skills | What happens to them |
|---|---|
| **88**, in the tables above | Come in with the agents that use them |
| **11** more: `contract-first` · `deterministic-checks` · `ingest-docs` · `mcp-usage` · `new-project` · `porting-plan` · `release-gate` · `requirements-gate` · `user-checkpoint` · `wave-exit-gate` · `web-research-policy` | Come in too: an agent whose text names one can open it while it works |
| **4**: `coordination-board` · `dev-tracking` · `review-protocol` · `team-protocol` | Left out: how that team works together, which here is the job of ISL |
| **14**: `browser` · `business` · `calibrate` · `feature` · `fix` · `local-mode` · `mail` · `port` · `release` · `resume` · `review` · `rulings` · `status` · `studio` | Left out: made for a person inside Claude Code, where they start or steer the work of that team |

</details>

**Another plugin** can come in from its folder: *Agents → Agents of a plugin*, for an administrator. The folder is only read:
nothing in it is changed, and none of its programs is run. Its knowledge comes in, and its way of working together does not.
Details: [ISL.md](ISL.md), section 10.

### Working in parallel without stepping on each other

Tasks that declare no files in common are grouped into **waves** and run together, each in its own
worktree. But the absence of file collisions is not enough: A can change a function's signature in
`a.js` while B calls it from `b.js` — no collision, each one passes its own checks, the combination
is broken.

Two things close that gap. First, a task can **declare an order**: `dependsOn` names other tasks that
must land before it, so "add the helper" runs before "use the helper" even though the two touch
different files. Cycles, self-dependencies and references to a task that is not in the batch are
broken deterministically and reported — a task silently dropped by a scheduler is worse than an
error. Second, waves are formed by **importance**, so a security fix opens the plan instead of
queueing behind cosmetic work, with a bounded slip so nothing starves and a guard that keeps the
reordered plan only when it is no longer than the plan order.

Then, between one wave and the next:

- the agents receive **what actually changed** — which exports appeared, disappeared or changed
  signature — not just the titles of the other tasks;
- the deterministic gates run on the accumulator and the defect is **attributed to the wave that
  introduced it**: the failure says *"introduced in wave 2 by task 3"*, not *"iteration rolled
  back"*;
- where the analysis cannot look, it **says so** instead of keeping quiet. An empty list next to a
  changed file reads as "nothing changed", which is the opposite of the truth.

---

## The agent managers

Eighteen supervisors that watch the system while it works. They do not write code: each keeps an eye
on one dimension, they alert each other, and what they find reaches the agents.

| Manager | Domain |
|---|---|
| **Quality** | Verification, review and iteration quality |
| **Throughput** | Fleet speed and cost |
| **Risk** | Severity and security exposure |
| **Insights** | Which agents are effective, where the work concentrates |
| **Operations** | Runtime health and control |
| **Services** | Integration between services, and contracts |
| **Workbench** | Local execution and startup health |
| **Implementation** | Iteration pipeline and backlog flow |
| **Director** | Critical tasks and triage |
| **Compliance** | Best-practice conformance, across every language |
| **Context** | Project context and documentation |
| **Deployment** | Release strategy and infrastructure drift |
| **Reliability** | Agent errors, anomalies, self-improvement |
| **Costs** | On which day a budget will end at this pace |
| **Security** | Vulnerabilities, licences, outgoing data, and where a secret is — never which |
| **Reviews** | What waits for a decision, and who can take it |
| **Knowledge** | Lessons that repeat or contradict each other |
| **Data** | Migrations with the same number, or changed after their release |

### How they communicate

Four channels, each with a precise reason to exist.

**To the agents.** When a manager finds something, it lands in shared memory, indexed by area, and
from there in the prompts of the planner, the implementer and the graders. A risk on an area reaches
whoever works on that area.

**Between agents.** While it works, an agent may put one question to a colleague, who answers with the code in front
of them. What it sees and must not repair itself goes into the backlog, with the name of the agent it is meant for.

**Between managers.** Each has an inbox: messages from peers arrive with their content, not as a bare
notification. The subscription lives in the base class, not in the individual subclasses — a channel
every manager has to remember to wire up is a channel half of them do not wire up.

**The context that changes the meaning.** When a manager raises an alarm, its brief carries what the
others are reporting. *"The tests are failing"* means something different when Workbench is saying
the application does not start at all: in that case there is nothing in the tests to repair.

### You can read how they got there

Every conversation of the last 150 is kept word for word: what an agent was told, what it asked for, what it decided.
Open it from the agent, or from the task of a run. Its instructions have versions, each with how the work done under
it ended, so a rewrite that made things worse is undone with a click. And when an agent says "90% sure", ISL shows
how often that turned out to be true.

### They choose the models

Each agent has one manager that answers for it, and every manager has some. That manager picks its model among the ones
installed at that moment, from how each has done on that agent's work. It never chooses a model that runs on somebody else's computer
by itself, and a model you pin stays pinned.

### Their advice can be followed with a button

An advice stays until it is no longer true. You can have it done, put it off, or refuse it with a reason the manager
remembers, and the card says how many of those you followed were enough. When it is something ISL cannot do for you, the
button sends the agent that knows most about it to look. You choose from which number each manager
raises its voice, after seeing how often that number would have done so in the last 60 days; whether it only watches,
proposes or acts by itself on what can be undone; and who comes first when two of them disagree. *Overview → Today* puts
what they know on one page: what happened, what is stuck, what comes next.

---

## Multi-project

A project registry in `platform.db`. **Every project has its own database** under
`.data/projects/<id>/`, with its own detected layout (root, base branch, product directories) and its
own agents. You switch the active project from the dashboard, without restarting.

**More projects can work together.** Give another project a team of its own from *Projects*: it is a second process, started
and kept alive by ISL, with its own loop. The page keeps the project in its address, so two tabs can show two projects.
Two besides the open one, unless `ISL_MAX_TEAMS` says otherwise: all of them share the models of your computer.

No product name is hard-coded in the prompts: whatever the system knows about a project, it read from
that project.

---

## The dashboard

React + Vite behind a login, in English, Italian and the languages you add, dark and light, from a phone to a large
screen. It can be installed as an app, and tell you things with the page closed. Fifteen pages,
each with one question to answer:

- **Overview** — what is happening right now, and whether it is helping
- **Inbox** — everything that waits for a person, in one list, most urgent first
- **Runs** and **Backlog** — what each iteration did, why it failed, what comes next
- **Agents** and **Memory** — who does the work, with which model, and what was learned
- **Projects** and **Codebase** — the codebases, and what ISL understood of them
- **Security & rules** and **Metrics** — what is allowed, and the measurements
- **Run the app** and **Release** — whether the application runs, and what reaches the main branch
- **System**, **Settings**, **Admin** — whether ISL itself is well, and its configuration

From here you start and stop the loop, promote commits, repair a dirty working tree — and **shut ISL
down entirely**: the server exits with a code the supervisor recognizes as an intentional shutdown
and exits in turn, instead of restarting it.

What a person may do depends on their role in the project (viewer, operator, approver, owner, auditor), and it is
checked by the server on every request, not only hidden in the page.

### It looks at the pages too

When a change touches an interface built with Vite, ISL opens the pages you chose in the Edge, Chrome or Chromium of the
machine, without a window, before and after. An empty page stops the run; you see the two pictures side by side.

---

## What it can talk to

All of it is off until you set it up, and everything that leaves is written in a ledger:

- **GitHub, GitLab, Jira** — reports with your label enter the backlog, and are answered and closed when the change is
  released. On GitHub, one pull request for the branch of the agents: a remark on a line becomes a correction
- **Slack, Microsoft Teams, Telegram, email, signed webhooks** — what happened, tried again when it does not arrive, and a
  summary every day or every week
- **Your browser and your phone** — notifications with the page closed, encrypted for the device that receives them
- **Scripts and build servers** — keys that can only read, make the work go, or release, and never approve; figures for
  Prometheus; a description of the API at `/api/openapi.json`
- **Another project** — its settings in one file, and its bill of materials in CycloneDX

---

## Where the tests of your project run

The suites ISL runs are code an agent has just written. With Docker or Podman running they go in a container with
the network off, when an image that fits is already on the machine; otherwise they run on the machine, and *System*
says so. *Only isolated runs* refuses the second case. Details and limits: [ISL.md](ISL.md), section 8.1.

---

## Requirements

- **Node ≥ 22.5** (it uses `node:sqlite`, the native module)
- A local model served by **[Ollama](https://ollama.com)**, or any OpenAI-compatible endpoint
- Git
- Optional: Edge, Chrome or Chromium to look at the pages; Docker or Podman to run the suites in a container

## Startup

```bash
npm run setup              # the packages of the server and of the dashboard
cp .env.example .env       # then set DEFAULT_PROJECT_PATH, ADMIN_EMAIL and OLLAMA_MODEL
npm run doctor             # is everything it needs there? It tries, it does not guess
npm run dashboard:build
npm run serve              # the same as: node supervisor.mjs
```

Then open `http://localhost:7878`. At the first start ISL writes an **invitation code** in its window, and in
`.data/first-sign-in.txt`: choose *I have an invitation code*, and set the password of `ADMIN_EMAIL` with it.

Nothing starts working by itself: the loop is off until you start it from the page, or set `ITERATION_AUTOSTART=true`.

**Always start `supervisor.mjs`**, never `src/server.js` directly: the supervisor raises the heap and
restarts the server within seconds of a crash or an out-of-memory. The only exit it does not restart
is a shutdown requested by the operator.

On Windows `start-dashboard.cmd` installs, builds and opens the page with a double click. It does not use the supervisor:
good for a look, not for leaving ISL at work.

## Looking after it

**Before an update, copy `.data/`** with ISL stopped. It holds every database, and `secret.key`, which opens the secrets
inside them. An older ISL refuses a database written by a newer one, so that copy is also the way back.

```bash
git pull
npm run setup
npm run dashboard:build    # the page is served out of dashboard/dist
npm run serve
```

**Backups.** ISL copies its databases once a day, and whenever you ask, from *Admin → Backups*, where you can also go back
to one. `secret.key` is left out on purpose: keep a copy of it somewhere else.

**Nobody can sign in any more?** From the computer ISL runs on:

```bash
npm run account -- list
npm run account -- invite <email>       # forget the password: a new code to choose another one
npm run account -- reset-2fa <email>    # turn the second factor off
```

## Configuration

The keys live in `.env.example`, with comments. The ones that matter most:

- **`DEFAULT_PROJECT_PATH`** — the directory of the code to improve. Without it, ISL starts on itself.
- **`ISL_HOST`** — which network address answers. Empty means all of them; `127.0.0.1` keeps ISL on
  this machine, which is right for a control plane that executes code and writes commits unless
  other people have to reach it.
- **`OLLAMA_MODEL`** — the model used until a manager or you choose another one for an agent.
- **`ISL_LLM_PROVIDER=openai`**, with `ISL_LLM_BASE_URL` and `ISL_LLM_API_KEY` — an OpenAI-compatible service instead of
  Ollama. The code of your project then leaves your computer, within the limits of the egress rules.
- **`WORK_BRANCH`** — where the work that passes is committed. `agents/auto-improve` if you say nothing.

ISL **must not be exposed on a public network**. See [SECURITY.md](SECURITY.md).

## Tests

```bash
npm test                      # Node's test runner, no dependencies
npm --prefix dashboard test   # Vitest
npm run test:all              # both
```

GitHub runs them on every pull request: the server on Linux and Windows with Node 22 and 24, and the dashboard in a real
browser.

A few deserve a mention, because they do not check functions but **properties that would be lost
without anything failing**:

- `scopeGate.test.js` — the exact shape that made a search bar unusable in production with a review
  score of 95 out of 100
- `composeSafety.test.js` — reads the source and fails if a compose command carries `-v`. That flag
  wipes the database volume and, unlike everything else, has no undo
- `standingRules.test.js` — that the standing rules stay generic: it takes the active project's name
  from the configuration, so it holds for whatever product ISL is governing
- `dashboardContract.test.js` — starts a real server and compares it with the answers the dashboard's tests
  invent, because those tests used to stay green over pages that read fields nobody sent
- `dashboardBrowser.test.js` — opens every page in a real browser, wide and on a phone, in both themes and languages. It is
  skipped where there is no browser
- `accessPolicy.test.js` — that every route has a line saying who may use it
- `pluginAgents.test.js` — that an agent brought in from a plugin gets only the tools of its role, and that nothing outside
  its folder is read
- `builtInTeam.test.js` — that every agent of the team has a manager and guides that open, is called only for work it knows,
  and is never sent on rounds
- `glob.test.js` — that no pattern for file names, however badly written, can stop ISL
- `parseCheck.test.js` — that a broken `.js` module is caught in a project that does not declare its type, where
  `node --check` answers that it is fine
- `serverText.test.js` (dashboard) — that every sentence the server writes for a person exists in both languages
- `floorBreaches.test.js` — that an **unmeasured** dimension is not mistaken for a failed one: a
  skipped phase must not roll back a run

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) ·
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

**GNU Affero General Public License v3.0** — full text in [LICENSE](LICENSE).

You are free to use, study, modify and redistribute ISL. If you modify it and make it available to
others — even just by running it as a service reachable over a network, without distributing a copy
— you must offer its users the source of your version. That is the clause separating the AGPL from
the GPL (section 13), and it is deliberate: ISL is a control plane used through a web interface, and
without that clause anyone could offer it as a closed service and give nothing back.

    ISL — Improvement Software Loop
    Copyright (C) 2026  mrbot0

    This program is free software: you can redistribute it and/or modify it under the terms of
    the GNU Affero General Public License as published by the Free Software Foundation, either
    version 3 of the License, or (at your option) any later version.

    This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
    without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
    See the GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License along with this
    program. If not, see <https://www.gnu.org/licenses/>.
