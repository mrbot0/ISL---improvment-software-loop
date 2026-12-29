---
title: Delivery and infrastructure
about: Pipelines, ways to release, going back, feature switches, infrastructure as code, containers, and what to check before and after.
checked: 2026-12
---
Small releases done often are safer than large ones, because one knows what has changed and going back is cheap. The faults are
nearly always in what is not in the code: configuration, order of the steps, old and new running together, data that cannot go back.

## The pipeline
kind: tooling
when: ci, github actions, workflow, gitlab-ci, jenkins, pipeline, runs-on, uses:, deploy, build, artifact, cache, secrets, permissions
- Build once, and bring the same artefact (by its hash) through every environment. Built again for production, it is another program. What differs between environments is only configuration, given at the start.
- Quick and likely to fail goes first: format, types, unit tests, then build, integration, screens. Under ten minutes until the answer to who wrote it.
- Actions, images and tools by exact version: actions by the full hash of the commit, images by digest. A label can be moved by who owns it.
- Rights of the job as small as possible: in GitHub `permissions: contents: read` at the top, and more only in the job that needs it. No secrets to jobs started from a fork; never run the code of a fork inside `pull_request_target`.
- To enter the cloud use short identities (OIDC), not keys kept for years.
- Values from outside (title of the pull request, name of the branch) are passed as variables of the environment and not pasted into `run:`.
- One release at a time for each environment (`concurrency`), a time limit for each job.
- Do not pass a red test by repeating it until it is green: write down which one, and repair it.
- The way by hand must exist and be tried: one day the pipeline is what does not work.

## Ways to release
kind: idiom
when: rolling, blue-green, canary, deploy, release, replicas, maxUnavailable, traffic, rollout, version, weight, argo, staging
- In every way without a stop the old and the new version live together for minutes or days: same database, same queues, same cache, same sessions, pages of the browser still open with the old code. Each change must work with both.
- Rolling, one copy after the other: the usual one, costs nothing, goes back slowly. Blue-green, two complete sets and a switch of the traffic: goes back in seconds, double cost for a time. Canary, a small share first: finds what tests do not see, but needs enough traffic to compare.
- Canary: 1, 10, 50, 100 per cent, with a wait at each step at least as long as the slowest effect (a job, an expiry, a peak). Compare it with an equal group of the old version at the same time, not with yesterday.
- The comparison is done by a machine, on errors, slowness and a number of the business, and stops by itself.
- New pieces of a web page ask for files with new names: keep the old files for some days, or open pages break.
- Messages: first release who reads the new form, then who writes it.
- Release and opening to users are two things: the first is technical and can be done at any time, the second is a switch.

## Going back
kind: errors
when: rollback, revert, previous, undo, restore, backup, migration, down, hotfix, incident, redeploy
- Before each release know in one sentence how to go back, who decides, by which sign, and how long it takes. More than ten minutes is too long.
- Going back means putting the previous artefact in service. It must still be there, with its configuration: also the configuration has versions.
- The database does not go back: for that the previous version has to work with the new schema. Add first, remove some releases later. A script “down” that deletes a column also deletes what has been written since.
- What cannot be taken back: sent mail, payments, published messages, data in a new form, deleted things. Put these behind a switch and begin with few.
- During an incident go back first and understand later. Repairing forward only if it is one line, already tried, and quicker.
- Going back is tried on quiet days, otherwise it is only an intention. The same for backups: count only the ones restored at least once, with the time it took.

## Feature switches
kind: idiom
when: feature flag, feature_flag, isEnabled, toggle, launchdarkly, unleash, openfeature, flag, experiment, rollout, variant, kill switch
- Four kinds with different lives: to release (days or weeks), to experiment (weeks), to switch off in trouble (for ever, few), to give a function to some customers (for ever, and it is a permission). Do not use one for the other.
- Default value safe and written in the code, for when the service of the switches does not answer: the program must start and work without it.
- Ask once at the start of the request and pass the answer on. Asked twice it can change half way.
- The share of users is decided from a hash of the user and of the name of the switch: the same person always sees the same, and different switches do not hit the same ones.
- Test both ways, at least the one on and the one of today. Switches that depend on each other multiply the cases: avoid them.
- Each has an owner and a date of end, and a check that complains after it. When it is done, take away the switch and the dead branch in the same week. Never use an old name again for something else.
- It does not hide: what the browser receives can be read there. Rights are checked by the server.
- A migration of the database is not covered by a switch.

## Infrastructure as code
kind: tooling
when: terraform, tofu, resource, provider, module, tfstate, pulumi, cloudformation, bicep, helm, ansible, kubectl, plan, apply, backend
- The state is remote, locked while in use, with versions and encrypted: it contains passwords in clear text. Never in git.
- Read the plan line by line, above all `destroy` and `must be replaced`: a changed name, zone or type can delete a database and make an empty one. Apply that very plan that was read (`plan -out`, then `apply` of the file).
- `prevent_destroy` and the protection of the supplier on databases, disks, buckets, keys.
- Renaming or moving into a module: a block `moved`, otherwise it is deletion and creation.
- One state for each environment and for each part with its own rhythm. One for all makes every change dangerous and slow.
- Fixed versions of providers and modules, and the lock file committed.
- What is changed by hand in the console is lost or fought over at the next run: compare every night, and bring it back into the code.
- Roles with named actions and resources, no `*` for both. Networks closed by default; `0.0.0.0/0` only on the public door, never on databases or SSH.
- Labels for owner, environment and cost on everything; limits and alarms on spending.

## Containers and Kubernetes
kind: resources
when: Dockerfile, FROM, docker, compose, kubernetes, deployment.yaml, livenessProbe, resources, limits, requests, ENTRYPOINT, CMD, USER, latest, HPA
- Two stages: one builds, the other has only what runs. A small base, by digest, rebuilt every week for its repairs. A user that is not root, a file system for reading only if possible.
- Order of the layers: first the list of dependencies and their installation, then the code. A `.dockerignore` with `.git`, `node_modules`, `.env`.
- Secrets never in `ARG`, `ENV` or a layer, also if a later one deletes them: `RUN --mount=type=secret`.
- `CMD ["node", "server.js"]` and not the form with the shell: otherwise SIGTERM does not reach the program, and each stop waits for the limit (10 seconds in Docker, 30 in Kubernetes) and cuts requests. As process number 1 it also needs a handler of its own for the signal, or `docker run --init`.
- Memory: request equal to limit, measured with a margin. Processor: a request always; a limit slows the program down in bursts also when the machine is free, and is seen as a bad p99.
- “Alive” does not look at the database, “ready” does with care, slow starts have their own probe.
- At least two copies, on different machines, and a `PodDisruptionBudget` that allows one to go.
- Never `latest`: one does not know what runs, nor what to go back to.

## Before and after
kind: testing
when: checklist, smoke, release, deploy, verify, monitor, health, post-deploy, go live, launch, staging, production
- Before: tests green on this very artefact; migration tried on a copy with real size, with its time; new variables and secrets already present in each environment; the way back known; who is there to look.
- Right after: the version that answers is the expected one on all copies; a real path of the user done by a machine; errors, slowness and the number of the business for 15 to 30 minutes against the hour before.
- Mark the release on the panels: most questions later begin with “since when”.
- Release when there is somebody for the next hours, not before a peak or a holiday. If one is afraid of every release, the remedy is smaller ones and not fewer.
- Measure four things: how often, how long from the commit to the users, how many releases do harm, how long to put it right.
- A test environment is never like production in data, load, rights and partners: what depends on these is tried in production with few users.
- Not a finding: no blue-green for an internal tool that can stop for a minute, no Kubernetes for a single program, a manual approval that the law or the team wants.
