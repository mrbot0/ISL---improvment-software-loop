# ISL — Improvement Software Loop

**An autonomous system that improves other people's code and refuses to break what it touches.**

Point it at a directory of code — any language, any layout — and ISL reads it, decides what is worth
changing, writes the change in an isolated sandbox, puts it through a battery of checks, and commits it
**only if it passes all of them** — on a branch of its own, `agents/auto-improve`. Your main branch moves
when you promote that work, not before.

Version **2.0.0** · Node ≥ 22.5 · six production dependencies (`express`, `ws`,
`dotenv`, `diff`, `pdf-parse`, `mammoth`), and one more only for encrypted databases · native SQLite, no ORM.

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

Twenty-one specialists, [a team of 88](#the-team-that-comes-with-isl), and the ones you add. They are not
separate processes: they are **the personas the implementer puts on** depending on the task, each with its
own objective, its own file scope and its own leaning toward strictness.

| Agent | What it looks for |
|---|---|
| 🛡️ **Security Auditor** | Authorization holes, injection, unvalidated input, exposed data |
| 🧪 **Test Engineer** | Untested branches, errors and edge cases, and the points where two parts meet |
| ⚡ **Performance Engineer** | N+1 queries, missing indexes, unbounded fetches, needless re-renders |
| 🧹 **Code Quality** | Duplication, dead code, error handling, naming |
| ♿ **Frontend / A11y** | Components and pages everybody can use: names, keyboard, focus, contrast |
| 🔗 **Services / Integration** | Outside APIs, queues and webhooks: contracts, timeouts, retries, behaviour under failure |
| 🔧 **Workbench** | That the application starts, serves and builds on any machine — not that it passes tests |
| 🛟 **Resilience Engineer** | Timeouts, retries, idempotency, graceful degradation |
| 📋 **Compliance Engineer** | Best-practice violations, per language |
| 📚 **Documentation Engineer** | Documents that match the code, manuals, installation guides, release notes |
| 🏗️ **Infrastructure Engineer** | Terraform, containers, Kubernetes and pipelines, in line with the code |
| 🧱 **Refactoring Engineer** | Module boundaries, shared logic, coupling |
| 🎨 **UX Engineer** | Usability, consistency, loading and empty states |
| 🗄️ **Database Engineer** | Migrations, indexes and queries: the schema and the code that uses it agree |
| 📦 **Dependency Keeper** | One library at a time to a newer version, after reading what changed; licences and origin |
| 📈 **Observability Engineer** | Logs, measures and traces where a failure would be silent today |
| 🌍 **Translation Engineer** | Texts fixed in the code, missing entries, plurals, dates and numbers |
| 🔏 **Privacy Engineer** | Personal data collected without a reason, kept too long, or in the logs |
| 🔌 **API Engineer** | Clear contracts, consistent errors, a description that matches |
| ⬆️ **Upgrade Engineer** | A new major version of a framework, in steps that can be tried |
| 🐞 **Debugger** | An error you paste: finds the cause, shows it with a test, corrects it |

Each one gets, in its prompt: the project profile, the rules it must not break, the risks already
recorded for that area, and **the standing rules** — lessons drawn from defects that reached users
after crossing an entirely green pipeline.

### The four that look online

What a model remembers is old, and sometimes invented. When an agent has a doubt about something outside the project, it leaves
the question to one of four that look for the answer online: the one that knows that kind of thing best among those that are
free. The answer comes back with the words of the page that say it, and the program checks that those words are in the page:
what has no proof is thrown away, and you are told how much it was.

- **The plan** can say what it does not know. The question leaves at once, and the task starts with the answer.
- **Who writes the code**, and every agent you send on its own, can ask while it works, twice at most.
- **You** ask from *Agents → Online research*, or through Alfred: one of them, or all four together when an application starts
  from nothing.

The answers stay in the project. The same question is not looked for twice in a month, and who starts a piece of work that
speaks of it is told what is already known. Searching the web can be switched off in *Security & rules → Policy*.

### The team that comes with ISL

Beside those twenty-one, every project has a team of 88, and no two of them do the same work:

- **42 were written for ISL**, for work nobody did: payments, search, background jobs, language models, data of one customer
  that must not reach another, and so on. Four of them [look online](#the-four-that-look-online) for all the others. Each one is a file in [`src/agents/ours`](src/agents/ours);
- **46 come from [Agentic Virtual Team](https://github.com/mrbot0/ClaudeDev)**, an MIT plugin for
  [Claude Code](https://claude.com/claude-code), with their skills. The plugin has 37 more: they did what an agent or a manager of ISL
  already does, so [they stay out](#whose-work-is-done-here-already), and their guides go to who does that work.

There is nothing to bring in: they are there when a project is opened. Each has one role:

| Role | Who | What it does here |
|---|---|---|
| **Writes** | 33 agents | Gets tasks from the plan, when the work is about what it knows |
| **Reviews** | 27 agents | Reads the changes it knows about, before the mark. It cannot write |
| **Advises** | 23 agents | Reads the plan before anybody starts, when it is about what it knows, and answers the questions of its colleagues |
| **Looks online** | 4 agents | Answers the questions the others and you leave to them, with the page each answer comes from. It cannot write |
| **Joins** | 1 agent | Looks after the pull request, and settles the lines changed on both sides |

Where they come into the work:

- **The plan** names only the ones the work is about, eight at most. A file in `checkout/` calls the one that knows payments.
- **Before the code is written**, the adviser closest to the plan reads it. What it says goes to the second reader of the
  plan, who checks it against the code.
- **Before the mark**, up to two reviewers read the change. They take turns; where the change touches security, one of the two
  places is kept for who looks at that.
- **Every manager has some of them**, chooses their models, and offers the one that can look into what it has just told you.
- **The twenty-one of ISL open the guides of the plugin**: the Security Auditor the one on threat modeling, the Database
  Engineer the one on your engine.

They do not go looking for work on their own, so they add no rounds. They do add calls: one for each plan and up to two for
each change. Both numbers are in *Security & rules → Policy*, and 0 turns them off. *Metrics → Cost & tokens* shows the rest.

Agents have no shell here, and the scripts of the skills are not run. One whose trade is to run something, such as a scan or
a release, reads the code, says what it sees, and says what no tool has checked. The instructions of the ones of the plugin
are written in Italian; the language they answer in is the one you choose.

You can rewrite, switch off or delete any of them. One you deleted stays away, and one you rewrote keeps your words when a
new version of ISL brings a different team.

<details>
<summary><b>The 41 written for ISL</b></summary>

| Agent | Its trade | Role | Manager |
|---|---|---|---|
| **AI engineer** | Features built on a language model: prompts, answers that are checked, limits, cost and a way out when it fails | Writes | Implementation |
| **Audit trail engineer** | Who did what, when and from where: a record that cannot be changed, for the actions that matter | Writes | Compliance |
| **Build engineer** | Builds and checks that take less time and give the same result every time, on every machine | Writes | Workbench |
| **Charts engineer** | Dashboards and charts that tell the truth: the right form, clear scales, and the number behind each point | Writes | Implementation |
| **Command line engineer** | Commands and scripts people run by hand: clear help, safe to repeat, honest exit codes, no surprises | Writes | Workbench |
| **Design system keeper** | One button, one spacing, one colour for the same meaning: tokens and shared components, used everywhere | Writes | Implementation |
| **Feature flags engineer** | New things behind a switch: turned on for a few first, turned off without a release, and removed when done | Writes | Deployment |
| **Files engineer** | Uploads, images and documents: what is accepted, where it is kept, who may read it and when it goes | Writes | Services |
| **First steps engineer** | The first ten minutes of a new person: from an empty program to something useful, with help where it is needed | Writes | Context |
| **Forms engineer** | Forms that can be finished: clear rules, errors beside the field, long ones in steps, nothing lost on the way | Writes | Implementation |
| **Import and export engineer** | Data in and out in bulk: spreadsheets, CSV, long exports, with every wrong row explained | Writes | Data |
| **Jobs engineer** | Work done in the background: queues, timers and nightly jobs that finish once, and are missed when they do not | Writes | Operations |
| **Notifications engineer** | Messages that leave the program: mail, push, SMS and in-app notices, sent once, to who wants them | Writes | Services |
| **Offline engineer** | Working without a network: what is kept on the device, what waits to be sent, and who wins when two changed it | Writes | Implementation |
| **Payments engineer** | Money that moves: charges, refunds, subscriptions, invoices, and the notices of the payment provider | Writes | Services |
| **Product analytics engineer** | Knowing what people really use: few events with clear names, no personal data, and an answer to a question | Writes | Insights |
| **Realtime engineer** | Screens that update by themselves: sockets, event streams, presence, and what happens when the line drops | Writes | Services |
| **Search engineer** | Finding things: what is indexed, how results are ordered, filters, typing mistakes and other languages | Writes | Data |
| **Search visibility engineer** | Public pages that search engines and link previews read well: titles, addresses, structure and site map | Writes | Implementation |
| **Settings engineer** | Settings read in one place, checked at the start, documented, and the same names everywhere they are given | Writes | Workbench |
| **Types engineer** | Types that say the truth: no more escapes, data from outside checked at the door, impossible states impossible | Writes | Compliance |
| **Undo and recovery engineer** | Mistakes that can be taken back: undo, a bin, drafts, and a clear word where there is no way back | Writes | Reliability |
| **Unstable tests engineer** | Tests that sometimes fail with nothing changed: finds why and corrects the cause, not the symptom | Writes | Quality |
| **AI safety reviewer** | Text from outside that reaches a language model, and what the model is then allowed to do | Reviews | Security |
| **Browsers and devices reviewer** | What works on the computer of who wrote it and not elsewhere: older browsers, phones, touch, zoom, print | Reviews | Quality |
| **Caches reviewer** | Answers kept to go faster: when they become old, who cleans them, and who could see those of another | Reviews | Throughput |
| **Customer separation reviewer** | Programs with many customers: no query, cache, file or job may cross from one to another | Reviews | Risk |
| **Interface words reviewer** | Buttons, errors and messages in words people understand, that say what happened and what to do now | Reviews | Context |
| **Money and time reviewer** | Amounts, currencies, taxes, dates, time zones and deadlines: the sums that are wrong once in a while | Reviews | Data |
| **Page loading reviewer** | What a page costs before it can be used: weight, order of loading, jumps, and work done at every key pressed | Reviews | Throughput |
| **Release compatibility reviewer** | The minutes when the old and the new version run together: data, messages and sessions both must understand | Reviews | Deployment |
| **States reviewer** | Things that go through states, an order, a request, a job: no impossible jump, none left half way | Reviews | Quality |
| **AI rules adviser** | Features that decide or write with a model: what people must be told, who can object, and what must be kept | Advises | Compliance |
| **Backup and restore adviser** | Whether the data could really come back: what is copied, how old it would be, and who has ever tried | Advises | Operations |
| **Experiments adviser** | Before building on an opinion: the smallest trial that could show it is wrong, and what would count as an answer | Advises | Insights |
| **Growth adviser** | What happens with ten times the people or the data: the first thing that fills up, and the limit to put there | Advises | Throughput |
| **Roles and rights adviser** | Who may do what: roles people understand, rights checked in one place, and what happens when somebody leaves | Advises | Security |
| **Documentation researcher** | How a library, a language or a service really behaves in the version in use, and its known defects | Looks online | Knowledge |
| **Product researcher** | Similar products and their users: what they offer, what people expect, what they complain about | Looks online | Knowledge |
| **Rules and standards researcher** | What laws, standards and formats require: privacy, accessibility, security, payments, protocols | Looks online | Knowledge |
| **Solutions researcher** | How others have built the same thing: open projects, architectures, comparisons, and what it cost them | Looks online | Knowledge |

</details>

<details>
<summary><b>Of the plugin: 10 that write</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **Backend engineer** | Services, business logic and data access, written test first | Services | `backend-engineering` · `induction-method` |
| **Cloud platform engineer** | AWS, Google Cloud and Azure: services, permissions, networks, and the code that uses them | Deployment | `cloud-platform` · `induction-method` |
| **Code porting** | Moves code to another language, one module at a time, and shows that it behaves the same | Implementation | `code-porting` · `induction-method` |
| **Data engineer** | Data pipelines, migrations that can be taken back, and checks on the quality of the data | Data | `data-engineering` · `induction-method` |
| **Database porting** | Moves a database to another engine: types, dialect, procedures and data | Data | `database-porting` · `induction-method` |
| **Git branch conflict** | Conflicts of a merge or a rebase, and corrections taken to older versions | Reviews | `branch-conflicts` |
| **Mobile engineer** | Apps for iOS and Android: permissions, safe storage, work without a network | Implementation | `mobile-engineering` · `induction-method` |
| **Platform porting** | Moves the program to another system, processor or cloud | Workbench | `platform-porting` · `induction-method` |
| **Playwright test** | Tests in a real browser, written from what was asked for | Quality | `playwright-testing` |
| **Prototyping** | Prototypes to throw away, to understand what is really wanted | Implementation | `prototyping` |

</details>

<details>
<summary><b>Of the plugin: 18 that review the changes of the others</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **Accessibility UX** | Whether everybody can use the page: structure, keyboard, focus, screen readers (WCAG 2.2 AA) | Implementation | `review-accessibility` |
| **Architecture design pattern** | Layers, circular imports, responsibilities in the wrong place, needless structure | Implementation | `review-architecture` · `overengineering-guardrails` |
| **Best practice idiomatic** | The good habits of the language, and the rules of the team | Compliance | `review-best-practices` · `practice-brief` |
| **CI/CD release** | Changes to pipelines, container files, infrastructure, version numbers and release notes | Deployment | `review-cicd` |
| **Compliance regulatory** | Personal, health and payment data against the rules: GDPR, HIPAA, PCI DSS | Compliance | `review-compliance` |
| **Data encoding format** | Encodings of text, precision of numbers, and formats such as JSON, Protobuf, Avro and Parquet | Data | `review-data-encoding` |
| **Database optimizer** | Repeated queries, missing indexes, locks, and migrations that are not safe on real data | Data | `review-database` |
| **Doc API contract** | Changes that break who uses an API, and descriptions that no longer match it | Services | `doc-api-sync` |
| **Induction algorithmic** | Loops and recursion: whether they end, are right at the edges, and how they grow | Throughput | `induction-method` · `overengineering-guardrails` · `review-algorithms` |
| **Integration dependencies** | Time limits, repetitions and errors in clients, queues and libraries | Services | `review-integrations` |
| **Knowledge security** | Known vulnerabilities in the exact versions this project has locked | Security | `review-known-vulnerabilities` |
| **Language interoperability** | The two sides where one language calls another: FFI, JNI, cgo, WebAssembly | Services | `review-interop` |
| **Legacy modernization** | Functions on their way out, old versions, and debt that is growing | Compliance | `review-legacy` |
| **Localization** | Texts fixed in the code, dates, numbers, currencies, and languages written from right to left | Implementation | `review-localization` |
| **Performance profiling** | Processor, memory, disk and network on the paths that are used most | Throughput | `review-performance` |
| **Resource concurrency** | Things opened and never closed, races, deadlocks, and waits that stop everybody | Throughput | `review-concurrency` |
| **Security SAST** | From where data enters to where it can do harm: injections, access, secrets (OWASP, CWE) | Security | `review-security-sast` |
| **Testing regression** | Whether what changed is covered by tests that would notice a mistake | Quality | `regression-testing` |

</details>

<details>
<summary><b>Of the plugin: 18 that advise</b></summary>

| Agent | Its trade | Manager | Skills it brings |
|---|---|---|---|
| **API design** | The contract of an API before its code: names, errors, versions, pages of results | Services | `api-design` |
| **Acceptance traceability** | From each request to its code and to the test that proves it | Quality | `acceptance-traceability` |
| **Architecture modeling** | Two or three ways to build something, compared, with the one to choose and why | Implementation | `architecture-design` · `overengineering-guardrails` |
| **Cloud cost FinOps** | What the infrastructure costs, and where it can cost less | Costs | `finops` |
| **Deployment orchestrator** | Releases to a few first, and when to go back | Deployment | `deployment-strategy` |
| **Devils advocate** | The strongest reasons against an important decision, before it is taken | Risk | `devils-advocate` |
| **Domain modeling** | The things the program is about, what must always be true of them, and where each belongs | Data | `domain-modeling` |
| **Dynamic security testing** | What to try against the running application, in a test environment | Security | `dynamic-security-testing` |
| **IaC architect** | How infrastructure as code is divided: modules, state, environments | Deployment | `iac-architecture` |
| **Incident response** | What to do when something is down, and what to learn from it without blaming anybody | Operations | `incident-response` |
| **Mail archive analyst** | The key points, open and closed, in a folder of saved mail | Context | `mail-analysis` · `untrusted-content` |
| **Requirements elicitation** | The questions to ask before building, and requests that can be checked | Director | `requirements-elicitation` |
| **Requirements quality** | What is vague, missing or contradictory in a request | Director | `requirements-quality` |
| **Support triage** | Sorts what users report: faults, requests, questions, and how urgent they are | Operations | `support-triage` · `untrusted-content` |
| **Technology advisor** | Compares technologies and versions: support, security, cost, and how hard it is to leave | Knowledge | `technology-advisory` · `untrusted-content` |
| **Test data** | Invented data that looks real, with the edge cases and nobody’s personal details | Quality | `test-data` |
| **Threat modeling** | How somebody could attack a design, before it becomes code | Security | `threat-modeling` |
| **UX design** | The path of a person through the pages, sketches of the screens, and the pieces to use | Implementation | `ux-design` · `frontend-libraries` |

</details>

#### Whose work is done here already

Two agents that do the same thing do not do it twice as well: the plan does not know whom to choose, and each learns half of
it. These 37 of the plugin are not brought in. A project that had them loses them when it is opened, and their open work goes to
who does it now; one you rewrote stays.

<details>
<summary><b>Who does it here</b></summary>

| Who does it here | Whose work it was |
|---|---|
| **Director manager** | Engineering manager · Product lead · Project reporter · Feature research |
| **Implementation manager** | Development lead · Wave planner · Refactoring synthesizer |
| **Architecture modeling** | Architecture lead |
| **Quality manager** | Quality lead |
| **Deployment manager** | Delivery lead · PR git ops |
| **Reviews manager** | Oversight monitor |
| **Costs manager** | Model budget meta |
| **Insights manager** | Team evaluator |
| **Risk manager** | Risk register |
| **Knowledge manager** | Decision scribe · Lessons learned |
| **Context manager** | Context knowledge · Document ingestion · Document synthesis |
| **Frontend / A11y** | Frontend engineer |
| **API Engineer** | API engineer |
| **Services / Integration** | Integration engineer |
| **Security Auditor** | Security engineer |
| **Debugger** | Debugging RCA |
| **Dependency Keeper** | Dependency manager · Supply chain security |
| **Observability Engineer** | Observability SRE |
| **Documentation Engineer** | Technical writer |
| **Test Engineer** | E2E quality |
| **Infrastructure Engineer** | Infrastructure provisioning · Container orchestration · CI pipeline engineer |
| **Workbench** | Dev environment |
| **Technology advisor** | Knowledge curator |
| **Code porting** | Porting lead · Port equivalence verifier |

</details>

<details>
<summary><b>What becomes of the 117 skills of the plugin</b></summary>

| Skills | What happens to them |
|---|---|
| **51**, in the tables above | Come in with the agents that use them |
| **22** more: `api-engineering` · `ci-pipeline` · `containers-k8s` · `contract-first` · `dependency-management` · `dev-environment` · `document-synthesis` · `e2e-integration-testing` · `external-knowledge` · `frontend-engineering` · `infrastructure-as-code` · `integration-engineering` · `observability-sre` · `port-equivalence` · `porting-plan` · `pr-gitops` · `release-gate` · `root-cause-analysis` · `security-engineering` · `supply-chain` · `tdd-cycle` · `technical-writing` | Come in too: an agent, of the plugin or of ISL, opens them as a guide while it works |
| **44** others | Left out: how that team works together, which here is the job of ISL, or commands for a person inside Claude Code |

</details>

### Skills

A skill is something an agent should know and does not need at every step: how amounts are rounded here, how a release is done.
Each agent reads one line about its skills and opens the one it needs while it works. *Agents → Skills* shows all of them, with
the text, who has each one and how many times it was opened. There you can:

- give a skill to an agent, take it away, or switch it off for everybody;
- **write your own**, once, and give it to who needs it;
- bring in the ones you already have: a folder with a `SKILL.md`, as Claude Code writes them. You choose which ones, and you are
  shown any sentence that looks like an order to an agent. Their programs are never run.

**Another plugin** can come in from its folder: *Agents → Agents of a plugin*, for an administrator. The folder is only read:
nothing in it is changed, and none of its programs is run. Its knowledge comes in, and its way of working together does not.
Details: [ISL.md](ISL.md), section 10.

### The handbook

What the agents know about programming languages, frameworks, databases, security and their own trade is written in a handbook that
comes with ISL: 189 pages. When an agent starts, ISL puts in front of it the parts that fit the work: the language of
the files, the versions your project declares, its trade, and the weaknesses the code shows signs of. The rest it opens while it works. The agent for
security also gets the list of the 84 pages about weaknesses, from injection and access control to supply chains and programs with a
model inside.

*Agents → Handbook* shows every page, searches them as the agents do, and says which ones were read in your project and by whom. There you also choose
how much of it the agents read before they start: with a small local model, less leaves more room for the code. To write or change a page, see
[ISL.md](ISL.md), section 10.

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

### They choose the models, among the ones you allow

Each agent has one manager that answers for it, and every manager has some. That manager picks its model among the ones
installed at that moment, from how each has done on that agent's work. It never chooses a model that runs on somebody else's computer
by itself.

*Models* in the menu lists every agent with the model it uses now. For one of them, or for many together, you can say that it
may use **any** model, **only some**, or **always the same one**. What is not in the list is never used for that agent, not
even for a second attempt after a mistake.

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

**A new software, or one to improve.** Whoever adds a project says which of the two it is and answers a few questions: what it
has to do, what must never happen, what goes wrong today. A software that does not exist yet gets its folder, a README and a
first commit, and its work in the right order: the foundations first, then each thing of the first version. One that was never
under git gets its first commit, with dependencies, generated files and secrets left out. The answers become the objective and
the first entries of the backlog, and who plans, writes and reviews reads them from the first run. If you want, the four online
researchers look into it before anybody starts.

**With its repository online.** The same form connects the project to GitHub, GitLab, Azure DevOps or Bitbucket. A software that
exists there is copied to this computer, with its history; a new one can have a private repository made for it, and gets its
first commit there. From then on the changes of the agents go to a branch of their own, with a pull request. A public repository
can be copied without a token.

**More projects can work together.** Give another project a team of its own from *Projects*: it is a second process, started
and kept alive by ISL, with its own loop. The page keeps the project in its address, so two tabs can show two projects.
Two besides the open one, unless `ISL_MAX_TEAMS` says otherwise: all of them share the models of your computer.

**One piece of work in many projects.** A campaign gives the same entry to all the projects you choose, follows each one, and
undoes it everywhere if you change your mind. The parts can also be **one change made together**: each project is told what
the one before did, and they are released all or none. If one cannot go out, the ones that did come back.

No product name is hard-coded in the prompts: whatever the system knows about a project, it read from
that project.

---

## The dashboard

React + Vite behind a login, in English, Italian and the languages you add, with the name, the logo, the colours and the
sign-in page of your company if you like, dark and light, from a phone to a large screen. Every page explains itself (`H`), and an update says
what is new. It can be installed as an app, and tell you things with the page closed. Fifteen pages,
each with one question to answer:

- **Overview** — what is happening right now, and whether it is helping
- **Inbox** — everything that waits for a person, in one list, most urgent first
- **Runs** and **Backlog** — what each iteration did, why it failed, what comes next
- **Agents** and **Memory** — who does the work, with which model, and what was learned
- **Projects** and **Codebase** — the codebases, the same work done in many of them, what it gave back in hours and money,
  and what ISL understood of them
- **Security & rules** and **Metrics** — what is allowed, and the measurements
- **Run the app** and **Release** — whether the application runs, and what reaches the main branch
- **System**, **Settings**, **Admin** — whether ISL itself is well, and its configuration

From here you start and stop the loop, promote commits, repair a dirty working tree — and **shut ISL
down entirely**: the server exits with a code the supervisor recognizes as an intentional shutdown
and exits in turn, instead of restarting it.

### Who may do what

What a person may do depends on their role in the project, and it is checked by the server on every request, not only hidden
in the page.

- **Five roles are ready**: viewer, operator, approver, owner, and an auditor who verifies everything without reading the code
- **A company makes its own**, by copying one and ticking among 22 things: a release manager who releases and does not
  change the rules, somebody who steers the work and approves nothing
- **A role can end by itself** on a day you choose, and is good for one project
- **A project can be closed**: only who has a role in it knows it is there
- **Looking after ISL can be shared** without making administrators: people, projects, data, settings, control, the company's rules, one by one
- **The page of a person** says what they can open and why, where they are signed in, their keys and what they did last
- **A group can have a role**, and whoever is in it has it: in one project or in all of them
- **A role can be tried on**: ISL is shown as that role sees it, for that tab only, and nothing can be changed meanwhile
- Nobody gives more than they have, and changing who may do what asks for the password again

### In a company

- **People sign in with the account they already have** at work: Microsoft Entra ID, Google Workspace, Okta, Keycloak and the
  others that speak OpenID Connect. SAML is not supported
- **The directory of the company makes and closes the accounts** (SCIM 2.0): who leaves is out without anybody remembering
- **The groups of the company become roles** here, as an administrator decides
- **ISL can answer only to the company's network**, and passwords can follow the company's rules
- **Everybody can have a copy of what ISL knows about them**, and be erased from it (GDPR)
- **Rules for every project, written once**: the checks, the closed files, the approvals, a person for every release. A
  project can only be stricter
- **Only the models the company approved**, for every project and every agent
- **A limit for a person, a group or a project**, in tokens or in money, for a day or a month
- **Each change to review has a person and a day**, and a substitute when they are away or late
- **Who starts a change does not approve it**, as long as somebody else could
- **Messages to everybody** at the top of every page, for the hours you choose, and a label that says whether this ISL is the real
  one or the one for trying things
- **What somebody is writing is not lost**: leaving a page asks first, a session that ends is taken up again over the page, and who
  saves over somebody else is told
- **An error says where and what to do**: under the field it is about, with the remedy, and with a code that whoever looks after ISL
  finds in the log beside what happened. Dates are in the time zone of who reads them
- **What ISL gave back, in hours and money**, with the figures of your company, and the **technical debt** area by area
- **People and customers are hidden** from the models on other machines: addresses, telephones, cards, accounts and the
  names you write become made-up ones, and come back in the answer

- **A report for who audits you**: ISO 27001, SOC 2, NIS2 and the AI Act, control by control, with what ISL can prove and
  what only you can show. It is evidence, not a certification
- **Each change says where it comes from**, in a signed statement (SLSA, in-toto), and so do the evidence and the reports
- **ISL attacks a copy of the application that is running**, says what gave way and has it fixed: values that end up in a query or in
  a page, files that can be downloaded, addresses that ask nobody who they are
- **Code copied from somebody else is found**, with its licence, in each change and in the whole project
- **Passwords and keys stay in your vault**: HashiCorp Vault, Azure Key Vault or AWS Secrets Manager. ISL keeps where a secret
  is, not what it is, and the key that opens its databases can be there too
- **The databases can be encrypted on the disk** with a key of the company, and their backups with them
- **The record goes to your SIEM** as it is written: syslog, Splunk, OpenTelemetry or an address of yours
- **When the machine ISL runs on stops, another one goes on** within about a minute, with the same people, projects and record. Their
  data are kept in your PostgreSQL, closed with your key

The company sign-in, the directory and the vaults have been tried with pretend services, not yet with a real one: try them
with yours before you count on them.

### It looks at the pages too

When a change touches an interface built with Vite, ISL opens the pages you chose in the Edge, Chrome or Chromium of the
machine, without a window, before and after. An empty page stops the run; you see the two pictures side by side.

And you can use a change before you accept it: **See it running** starts the application with that change, in a copy of its own, and
gives you a link. Three at a time; each closes by itself when nobody uses it.

---

## What it can talk to

All of it is off until you set it up, and everything that leaves is written in a ledger:

- **GitHub, GitLab, Azure DevOps, Jira** — reports with your label enter the backlog, and are answered and closed when the
  change is released
- **GitHub, GitLab, Azure DevOps, Bitbucket** — one pull request for the branch of the agents: a remark on a line becomes a
  correction. ISL can keep it ready, by bringing in what others merged and settling the conflicts, and merge it when the
  checks passed and nothing is in the way: you choose how much it does by itself
- **Sentry, Datadog** — errors of the running application that happen often enough become work, with the file they are in.
  After each release their number says whether it went well, and if you want ISL undoes a bad one by itself
- **ServiceNow** — each release has its change request: ISL opens it, waits for the approval if you want, and closes it with
  how the release went
- **Confluence, Notion, SharePoint** — what the company wrote about its software: the agents and Alfred find it with the code
- **Slack, Microsoft Teams, Telegram, email, signed webhooks** — what happened, tried again when it does not arrive, and a
  summary every day or every week
- **Visual Studio Code** — the changes that wait for you, side by side: approve them, reject them with the reason next to the
  line, or ask for a new one from the code you are reading. The extension is in your account menu, *Your editor*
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
cp .env.example .env       # then set DEFAULT_PROJECT_PATH and ADMIN_EMAIL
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

On Windows a double click on `start-dashboard.cmd` does all of it: it installs, builds, starts the supervisor and opens the page. If
ISL is already on it only opens the page. ISL stays on as long as that window is open; Ctrl+C there turns it off.

### In containers, and on more than one machine

`docker compose up -d` builds ISL and starts it with a PostgreSQL beside it, once a file `.env` has the key, the password of
the database and the folder of your projects: `compose.yaml` says which lines to write. The image is not published anywhere yet, and has
Node and git only: the tools your projects are tested with are added on top of it.

With `ISL_POSTGRES` and the same `ISL_SECRET_KEY` on two machines or more, one works and the others are ready to go on. The folders of the
projects have to be on a disk that all of them see. How it works, what is lost when a machine falls, and what has not been tried yet:
[ISL.md](ISL.md), section 37.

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
to one. `secret.key` is left out on purpose: keep a copy of it somewhere else, or keep the key in the vault of the
company (*Admin → Passwords and keys* says where each secret is). With `ISL_DATABASE_KEY` the databases are encrypted on the disk, and the
backups with them: without that key nothing opens any more, so keep a copy of it away from this machine.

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
- **`ISL_PREVIEW_ADDRESS`** — the address of the changes you open with *See it running*, for who is not at this computer. Without
  it, their links work only here.
- **`OLLAMA_MODEL`** — the model used until a manager or you choose another one for an agent. Without it, the strongest one
  installed; and when the one you name is not installed, the strongest one works in its place, and ISL says so.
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
- `lookOfPages.test.js` — that comparing the pages of two versions finds the one that changed and the one that broke, and nothing else
- `accessPolicy.test.js` — that every route has a line saying who may use it
- `pluginAgents.test.js` — that an agent brought in from a plugin gets only the tools of its role, and that nothing outside
  its folder is read
- `builtInTeam.test.js` — that every agent of the team has a manager and guides that open, is called only for work it knows,
  and is never sent on rounds
- `skills.test.js` — that an agent opens only the skills it has, that one written by somebody else is read as information, and
  that bringing in a folder again keeps your words
- `handbook.test.js` — that every page is well made, that every language ISL reads has one, that the known weaknesses are
  covered, and that what goes in front of an agent fits and is about its work
- `roles.test.js` — that nobody gives more than they may do themselves, that a role ends on its day, that a closed project
  is not even named to the others, and that every thing that can be allowed is really asked for by some route
- `company.test.js` — that a sign-in signed by somebody else, meant for another program, too old or used twice is refused, and
  that neither the company nor its directory can make an administrator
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

The dashboard is written in [Inter](https://github.com/rsms/inter), copyright The Inter Project Authors, under the SIL Open
Font License 1.1: its text is in [dashboard/public/licences/inter.txt](dashboard/public/licences/inter.txt).
