# Security

## What ISL is, from a security point of view

ISL is a **control plane that executes code**. To do its work it opens git worktrees, runs commands
and test suites, calls a local LLM, starts and restarts containers, writes commits and — if autonomy
is enabled — promotes them. Whoever obtains an authenticated session on ISL is not "reading a
dashboard": in practice they obtain **code execution on the machine hosting it**, with the
permissions of the user who started the process, and write access to the configured repositories.

Keep that in mind while reading everything that follows.

## Do not expose it on a public network

**ISL is designed to run locally, or on a network you trust.** It is not a multi-tenant application
hardened for the Internet, and it must not be put on a public address.

The two things to fix before anything else:

1. **Set `ISL_HOST=127.0.0.1`** unless other machines have to open it. Without it ISL answers on every
   network address of the machine. (Earlier versions told you to change `AUTH_SECRET`: nothing ever used
   it, and it is gone. A session is a random 256-bit token, and the database holds only its SHA-256.)

2. **Turn on the second factor for administrators** (*Administration → Users → Second factor*). An account that can
   run code on your machine should not depend on one password.

The first administrator (`ADMIN_EMAIL`) has no password until somebody sets it with the invitation code that ISL
writes in its window and in `.data/first-sign-in.txt`. Knowing the address is not enough. (In earlier versions it
was: the first person to sign in became the administrator.) Treat the code as a password until you have used it.

Beyond that:

- With `ISL_HOST=127.0.0.1`, if you need to reach it from outside, put it behind a reverse
  proxy with TLS and its own authentication, or inside a VPN. Do not open port `7878` to the
  Internet; the WebSocket is gated like the `/api/*` routes, but the same reasoning applies.
- Behind a proxy, set `ISL_TRUST_PROXY`: otherwise all the people behind it count as one when ISL slows down
  whoever is guessing passwords.
- **If people sign in with the company**, whoever controls that service decides who they are here. It cannot make an
  administrator, and an administrator keeps a password for the day it does not answer. Say that its addresses can be trusted
  only if nobody can choose their own there: with an address somebody could take the account that has it.
- **The key of the directory (SCIM)** makes, suspends and deletes ordinary accounts, and fills the groups it brought. Keep it
  only there. It never touches an administrator, never gives a role, and does not reopen an account that somebody suspended in ISL.
- **The company's rules** (*Admin → Company rules*) are a right of their own. Whoever has it decides what every project asks
  as a minimum, and can also lower that minimum: give it to who answers for all of them, and to nobody else.
- **Hiding people and customers** from models on other machines works on what has a shape (addresses, telephones, cards,
  accounts, tax codes) and on the names you write. The name of a person in a sentence goes out as it is. If that cannot
  happen, keep the models on your machines.
- **A list of networks** is a second lock, not the first: it does not replace TLS, a VPN or the second factor.
- **The signature of ISL** proves that a pack, a report or a statement came from this installation and was not changed after.
  It does not prove that the machine was not tampered with: whoever has the databases and `secret.key` can sign as ISL. If
  that may have happened, make a new key (*Policy → Record*) and tell who checks the signatures: what was signed with the
  old one still checks as valid, whoever signed it.
- **Sending the record out** (*Admin → Send the record*) gives another system the addresses of your people and what they did.
  Erasing somebody from ISL does not erase them there. Use an encrypted address (`https`, `syslog+tls`): the page warns
  you when it is not, and then the key can be read on the way too.
- `.data/secret.key` opens what is encrypted in the databases: the key ISL signs with, the addresses and keys of webhooks and of
  the systems that receive the record, the secret of the company
  sign-in, the tokens of the trackers, the password of the mail server and the second factors. It is not in the backups, on purpose. Whoever has both the databases and the key reads everything.
- Without `ISL_DATABASE_KEY` everything else in the databases is in clear text on the disk: people, plans, code, the record. With it, the
  databases and their backups are encrypted (AES-256); the pictures of the pages, the log and the code of the projects are not, so encrypt the
  disk too where it can be taken away.
- The keys for scripts act as the person who made them, never with more than they may do, and never to approve, change a rule
  or touch an account. Give each program its own, for as little as it needs, and take away the ones nobody uses.
- The tokens of the services you connect (GitHub, GitLab, Azure DevOps, Bitbucket, Jira, Sentry, Datadog, ServiceNow, Confluence, Notion, SharePoint) and the password
  of the mail server are encrypted in the databases and never shown again. Give each token only that project. A report can
  be written by anybody: it reaches the agents marked as
  information, one that gives orders waits for a person, and so does everything from Jira, Azure DevOps, Sentry and Datadog
  unless you decide otherwise. An error of production can hold what a visitor typed, or who they are: people are hidden
  before it is kept, but a name in a sentence is not recognised.
- The pages of Confluence, Notion and SharePoint are copied into the database of the project, and whoever may open the project
  can find them, also those they could not open there: what the account of the connection can read decides. Keys and passwords
  are taken out, names are not. If the models are outside, what the agents find there goes to them as the code does.
- Notifications with the page closed pass through Google, Mozilla, Apple or Microsoft, encrypted for the browser that
  receives them: they see when ISL has something to say, not what.
- A project with a team of its own (ISL.md, section 6) is a second process on `127.0.0.1`. It answers only to who has the key
  made when it was started, which is not written anywhere. Another program running as the same user is not kept out: as
  for everything else here, that user is the boundary.
- The browser that looks at the pages opens code an agent has just written. It keeps its own sandbox, starts from an empty
  profile and reaches only those pages. The pictures go only to models of the same machine.
- The agents read files and web pages that other people wrote, and a sentence in there can be addressed to them.
  They are told that it is data, and *Security* lists what looks like an order. This makes the attack harder, not
  impossible: the gates, the protected paths and your review are what stands behind it.
- The questions left to the agents that look online go to a search engine, and the pages they open see the address of this
  machine. Keys, passwords and lines of forbidden files are taken out before; the name of a customer written in a question is
  not recognised. One switch in Policy closes the web to all of them, another on their page closes it to the agents only.
- `.data/` holds the platform and project databases: users, sessions, audit trail, backlog, and the
  indexed content and documents of the target projects. It is in `.gitignore`, and it must not be
  published or copied elsewhere without thinking it through.
- The same goes for `.env`: it can hold the key of a model provider, and the paths to your repositories.
- Treat target projects as code ISL can modify: point it at a checkout you can inspect and restore,
  not at the only copy of something.

## Reporting a vulnerability

**Do not open a public issue for a vulnerability.**

Use the repository's private channel — **GitHub Security Advisories**:

👉 [Report a vulnerability privately](https://github.com/mrbot0/ISL---improvment-software-loop/security/advisories/new)

(From the repository: **Security** tab → **Report a vulnerability**.) The report stays visible only
to you and to the people maintaining the project, until an advisory is published.

There is no dedicated email address: the channel above is the only private route for reports.

A report is more useful if it includes:

- the version or commit of ISL;
- which component is involved (auth and sessions, `/api/*` routes, WebSocket, sandbox and
  worktrees, container runtime, dashboard, knowledge index…);
- the steps to reproduce, and the impact that follows from them;
- whether you needed an authenticated session, and with which role (`admin`, `user`, `viewer`).

What we can say about timing, without promising what we cannot keep: ISL is maintained in spare
time, there is no on-call rotation, and **there are no guaranteed response times**. Reports are read
and, as far as possible, addressed in order of severity. There is no bug bounty program and there
are no rewards.

### Disclosure

We prefer coordinated disclosure: report privately, and we agree on when to publish. If you would
rather publish on your own, that is your choice — we only ask that you tell us, so that the people
using ISL can be warned at the same time as the publication. Credit for the discovery is
acknowledged in the advisory, if you want it.

## Covered versions

The project has a single active line of development: **the latest commit on the default branch**.
There are no maintenance branches and no backports to earlier versions. A security fix lands there.

## What is not a vulnerability

Some behaviours are by design, and reporting them as flaws will not lead to a fix:

- **The agents execute code.** The iteration engine runs the target project's builds, tests and
  commands inside a sandbox: that is its job, not an escalation.
- **An administrator can make ISL execute code.** The `admin` role configures the projects and the
  runtime; by definition it has the power described at the top of this page.
- **The instance is not hardened for public exposure.** A problem whose premise is that ISL was put
  on a public network against what is written here is documented — it is not a new report.

What does remain useful and welcome, for example: bypassing authentication or the WebSocket gate,
escalating role (a `viewer` or `user` obtaining `admin` capabilities), escaping the sandbox toward
paths the active project does not cover, reading one project's data from a session that has no
access to it, getting commands executed through content ISL only *reads* (documents, diffs, model
output), or a secret that ends up in the logs, in API responses or in a commit.
