---
title: Severity and reporting
about: How serious a finding is, CVSS 4.0 in practice, how to write it so that it gets repaired, and how to recognise false alarms.
group: method
checked: 2026-12
---
Severity serves to decide the order of the work. If everything is high, nothing is. It is judged on the program as it is used, not on the name of
the fault: the same missing check is critical on the invoices and nothing on a page that is already public.

## Judging the severity
kind: safe
when: severity, critical, impact, likelihood, exploitability, priority, risk, urgent, finding
- Three questions, in this order. Who can do it: anybody on the network, whoever has an account, only a collaborator, only who has the machine? What do they get: one datum, those of all, writing, commands? What else is needed: a click of the victim, a particular configuration, a lucky moment?
- Critical: anybody, without an account or with a free one, takes data of all, runs code, moves money, becomes administrator. Stop and repair now.
- High: an ordinary account reads or changes what belongs to others; credentials that are still valid come out; anybody can stop the service with a few requests.
- Medium: it takes the victim's participation or a condition that is not usual; the harm is limited to one person or to data of little weight.
- Low: it helps another fault, or it is a wall missing behind one that holds.
- Goes up: data of health, minors, payments; many customers in one system; no trace of the use; the fault is easy to find by a program.
- Goes down: the part is not reachable from outside (verified, not supposed), the datum is already public, another check stops it. Write which one, with the line.
- Two small faults that join make a third: judge the chain, and say it.
- If in doubt between two levels, write both, with the fact that would decide.

## CVSS 4.0 in practice
kind: safe
when: CVSS, CVSS:4.0, CVSS:3.1, base score, vector, AV:N, PR:N, UI:N, VC:H, EPSS, KEV, CVE
- The vector is worth more than the number: it says why. Always write it whole.
- `AV` from where: `N` network, `A` same network, `L` on the machine (also a file that the victim opens), `P` with the hands on it. `AC:H` only if a protection has to be overcome; `AT:P` if a condition of the environment is needed, that who attacks does not choose (a race, an option not usual).
- `PR` rights needed before: `N`, `L`, `H`. An account that anybody can open alone is still `L`, or `N` if it is opened within the attack. `UI`: `N`; `P` if ordinary use is enough (opening a page); `A` if the victim has to do something particular.
- `VC` `VI` `VA`: loss of confidentiality, integrity, availability in the vulnerable system. `SC` `SI` `SA`: in the others that are hit from there. For a script in the page (XSS) the browser of the victim is the second.
- Levels: low from 0.1, medium from 4.0, high from 7.0, critical from 9.0.
- Usual cases, all with `AC:L/AT:N`:
```
SQL injection without account   AV:N PR:N UI:N VC:H VI:H VA:H SC:N SI:N SA:N   9.3
the same with an account        AV:N PR:L UI:N VC:H VI:H VA:H SC:N SI:N SA:N   8.7
reads the data of others        AV:N PR:L UI:N VC:H VI:N VA:N SC:N SI:N SA:N   7.1
reflected XSS                   AV:N PR:N UI:A VC:N VI:N VA:N SC:L SI:L SA:N   5.1
```
- Do not mix with 3.1: `S:C` and `UI:R` do not exist any more, and the numbers cannot be compared. Calculate with the official calculator or with a library, not by heart.
- It measures how serious the fault is, not how urgent. For urgency: is it already used (catalogue KEV of CISA, `E:A`), is it probable (EPSS), is the part exposed, how much does the repair cost.
- Faults of business and of privacy fit badly in it: for those, words.

## Writing the finding
kind: safe
when: finding, report, advisory, remediation, recommendation, reproduce, audit
- Title: who, what, where. “An authenticated customer reads the invoices of other customers through `GET /api/invoices/:id`”. Not “IDOR”.
- In order: what happens (two sentences), severity with the reason, where (file and line), how to reproduce it, why the code does it, how to repair it, how to prove the repair, what else has the same fault.
- Steps that a colleague repeats without asking anything: version, account, request, answer obtained, answer expected. Better a test that fails.
- Values harmless and invented. No data of real people, no secret copied in full: first characters and where it is.
- One finding for each cause, not for each place: ten queries joined by the same function are one, with ten lines.
- The repair is a change of a few lines in the style of the project, not “validate the input”. If there are two, say which one you would choose.
- Write what was not verified, and what was looked at without finding anything: whoever reads must know how far the silence goes.
- Plain words. No accusation of who wrote the code, no fear.

## False alarms
kind: not
when: false positive, scanner, sast, codeql, semgrep, suppress, nosec, unreachable
- Before writing, look for the reason why it is not true: is the value constant, converted, chosen from a list; does the framework escape it; does a check higher up refuse it; does anybody call that function?
- Open the files that would answer, and quote the line. “Probably it is checked elsewhere” is not an answer in either direction.
- Results of tools: judge them one by one, starting with the rule that makes the most noise. A rule wrong nine times in ten is to be adjusted or switched off for that folder, with the reason.
- Silence one result on its line, with the code of the rule and the reason (`# nosec B603 - fixed list of arguments`), never the whole file. A suppression without a reason is itself something to look at.
- A true fault that somebody calls false because “nobody would do it”: whoever attacks does exactly that. What counts is whether it can be done.
- The same finding again after a refusal needs a new fact, not other words.

## Closing it
kind: check
when: fix, verify, closed, regression, retest, resolved, accepted risk, exception, deadline
- Repeat the steps of the finding on the repaired version, with the same harmless values: refused. Then the variants: another method, another road, another coding, the brothers listed.
- The test stays in the project, and fails if the repair is removed: try it.
- What worked before still works: normal values, and the edges of normal ones (apostrophes, accents, long names, empty lists).
- Accepted and not repaired: who decided, why, until when, what would change the decision. Without a date it is forgotten.
- Usual times, if the project has none: critical at once, high within a week, medium within the month or two, low when that code is touched.
