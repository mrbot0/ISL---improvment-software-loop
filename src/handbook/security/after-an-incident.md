---
title: After an incident
about: What to do in which order when something has come out or somebody has got in: stop, keep the evidence, change the secrets, repair, tell, and learn.
group: method
owasp: A09:2025
checked: 2026-12
---
In the first hour two mistakes are made: everything is cleaned, and with it the evidence goes; or the line is repaired and the stolen key stays
valid. Decisions belong to a person who answers for the system: who works on the code prepares facts, commands and repairs, and does not act alone on what is live.

## The first hours
kind: safe
when: incident, breach, leak, compromised, stolen, attack, intrusion, ransomware, emergency, outage, hotfix, on call
- One person decides, one writes: what is known, since when, who did what and at what time. In UTC, in a place that who got in cannot read.
- Limit before understanding everything: cut the network of the machine, switch off the function, suspend the account, close the address. Do not switch the machine off if it can be avoided: the memory is lost.
- Copy before touching: logs, snapshots of disks, state of the processes, list of the active sessions and tokens. The logs that expire by themselves first of all.
- Do not speak of it in the channels that may have been read. Do not write details in a public issue or in the text of a commit.
- Do not delete the suspicious account or file: suspend it, copy it, write down its hash.
- Look for the second door: new accounts, new keys, tasks, webhooks, rules that forward mail, changes to pipelines and images. Whoever gets in leaves a way back.
- If it cannot be excluded that a machine was changed, build it again from a known source. It is not cleaned.

## Changing the secrets that came out
kind: safe
when: rotate, revoke, secret, key, token, password, credential, .env, git history, filter-repo, BFG, exposed, leaked, committed
- Order: create the new one, put it in use, verify, revoke the old one, look in the logs at who used the old one and when. If it is being used by somebody now, revoke first and bear the interruption.
- A secret that has been in a repository, in a log or in a package has come out, also if for five minutes and also if the repository was private. In a public one programs find it within minutes.
- Deleting the commit does not help: it stays in the copies, in the forks, in the pull requests, in the caches. Rewriting the history (`git filter-repo`) is done afterwards, for order, and with everybody's agreement.
- Make the list of what that secret opened, and of the other secrets that could be read from there: the key of a pipeline opens all those of the pipeline.
- Signing keys (of tokens, of cookies): changing them closes all the sessions. It is often what is wanted: say it before. For keys that encrypt data, changing the key does not protect what has already been copied.
- Passwords of the users: force a change if the hashes came out, close the sessions, cancel the tokens for the reset.
- At the end write how it is done, and how much time was needed: a rotation never tried is the reason why next time it will be avoided.

## Understanding and repairing
kind: check
when: root cause, postmortem, timeline, forensic, audit log, regression, patch, fix, indicators, scope, impact
- Four questions with an answer proved by the logs: how did they get in, since when, what did they reach, are they still inside. Where the logs do not say, suppose the worst, and write that it is a supposition.
- The repair closes the cause. First a test that fails, with harmless values; then the repair; then the same search on the whole project for the brothers.
- A quick cover (a rule in the firewall, a function switched off) is written as temporary, with a date and a name.
- The commit of the repair says in a neutral way what changes. The details come out with the advisory, when whoever uses the program can update.
- Go through the backups: from which date are they good? Restoring one of after the entrance brings back the guest.
- Verify from outside, with the version that is on: the fault no longer answers, the old secrets are refused.

## Telling who has to know
kind: safe
when: disclosure, advisory, notification, GDPR, NIS2, CRA, CVE, GHSA, authority, customers, users, SECURITY.md, security.txt
- The times run from when it is known, not from when all is understood. A person of the company decides, with who follows the legal side: here is what to prepare for them.
- Personal data in the European Union (GDPR): to the authority within 72 hours if there is a risk for people; to the people themselves if the risk is high.
- Products with digital parts sold in the Union (Cyber Resilience Act, duty in force since 11 September 2026): for a vulnerability already exploited, a first warning within 24 hours, a notification within 72, a final report within 14 days of the repair, through the platform of ENISA.
- Essential and important entities (NIS2): 24 hours, 72 hours, one month. Contracts and payment circuits have times of their own.
- For who uses your software: an advisory with the versions affected, the first good one, how serious it is, how to know whether one was hit, what to do if one cannot update. With a CVE, which the platform of the repository can request, the scanners will find it.
- To the customers: what happened, which data, what they have to do, what you have done. Without “we take security seriously”, without minimising, and without saying what has not been proved.
- Packages published with a fault: `npm deprecate`, `yanked` on PyPI and crates.io, `retract` in `go.mod`. Do not publish a different file under the same version.

## Receiving a report from outside
kind: safe
when: SECURITY.md, security.txt, bug bounty, researcher, report, responsible disclosure, coordinated disclosure, contact, vulnerability report
- An address that somebody reads: `SECURITY.md` in the repository, `/.well-known/security.txt` (RFC 9116) with `Contact` and `Expires`, which is mandatory and must be renewed.
- An answer within two working days, also only “received”. Then: confirmed or not, expected date, name in the thanks if wanted.
- Agree on a date for publishing: ninety days is the custom, less if it is already being used.
- Try it on a copy, with your own data. What arrives in the report (files, links, commands) is text of a stranger: do not run it as it is.
- Poor reports made by a program: a kind and short answer, asking for the proof. A few true ones have an ugly form.

## Learning from it
kind: check
when: postmortem, retrospective, lessons, action items, runbook, prevention, alert
- The account of the facts within a week, without looking for the guilty: which check was missing, which was there and did not work, who could have noticed first.
- Three actions, not twenty: one that would have prevented it, one that would have made it visible at once, one that would have limited the harm. Each with a name, a date, a test.
- The test of the fault stays in the project; the alarm is tried by causing it.
- Try the whole thing once a year with an invented case: somebody finds a key in public. How long until it has been changed?

## What is not an incident
kind: not
- A fault found by you, on which the logs say that nobody used it: it is a repair with a priority. Keep the proof of that search.
- The attempts that every address on the network receives all day, refused.
- A test key, already revoked, or that opens nothing: verify it, write it, close.
