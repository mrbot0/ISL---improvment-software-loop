---
title: Threat modelling
about: Before or beside the code: what is worth protecting, where trust changes, what may go wrong, and how to turn each answer into a check and a test.
group: method
owasp: A06:2025
checked: 2026-12
---
A model of the threats is a page, not a document of fifty. It answers four questions: what are we building, what can go wrong, what do we do
about it, did we do it. It is worth something only if at the end the code has a check more, or a function less.

## When it is needed, and how large
kind: safe
when: design, architecture, new feature, plan, proposal, adr, rfc, threat model, trust boundary, data flow, integration, migration
- It is needed when one of these appears: a new kind of user, a new entrance, a new place where data are kept, a new supplier, money, files from outside, a model with tools, a change in who may do what.
- It is not needed for a change of the interface, or for a function like ten others: there it is enough that it follows the same checks.
- Size: a new function, half an hour and ten lines; a new service, half a day and one page. If it grows, cut the subject, not the depth.
- Do it when the design can still change: “we do not keep this datum” costs nothing before, and a migration afterwards.
- Keep it in the repository next to the code (`docs/threats/payments.md`), and change it in the same change that changes the design.

## Drawing what there is
kind: safe
when: data flow, diagram, trust boundary, actor, asset, architecture, docker-compose, third party, threat model
- Four things: who acts (people and programs), what works (processes), where it is kept (tables, files, caches, logs), what passes from one to the other.
- Read it from the code and from the configuration, not from the documents: routes, consumers, `docker-compose`, Terraform, network rules, list of the variables.
- Mark the borders of trust: each place where a datum goes from a hand that you control less to one that you control more. Browser to server, supplier to webhook, customer to customer, pipeline to production, text of strangers to a model.
- Write next to each arrow: with which identity, over which channel, who decides the content.
- The forgotten ones: backups, exports, analytics, the console of support, the scripts of the administrators, the old version, the environment for the tests.
- List what is worth something: data of people, money, credentials, the possibility of writing in the name of others, being available on the day that counts.

## What can go wrong
kind: danger
when: STRIDE, spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege, abuse case, threat, attacker
- For each arrow that crosses a border, six questions:
- Can somebody pretend to be another? (spoofing) Identity missing, copied, or taken from a field that the caller writes.
- Can they change what passes or what is kept? (tampering) Prices, states, files, messages without a signature.
- Can they deny having done it, and could we show it? (repudiation) Actions without a trace, traces that can be changed.
- Can they read what is not theirs? (information disclosure) Answers too wide, logs, errors, backups, times that differ.
- Can they stop the service, or make us spend? (denial of service) Everything that costs more to us than to them.
- Can they do more than they may? (elevation of privilege) Functions of others, roles that they write for themselves, orders that become code.
- Then two questions that the six do not contain: can they use a right function for a bad purpose (a thousand trial accounts, invitations as spam, refunds repeated)? What does somebody inside do, with good rights and bad intentions, or with a stolen account?
- Write sentences with a subject: “a customer changes `orderId` in the address and reads the invoice of another”. “Problems of authorisation” leads to nothing.

## Deciding and writing it down
kind: safe
when: mitigation, accept, risk, decision, control, requirement, owner, residual, backlog, priority
- For each sentence one answer out of four: take away the cause (the function, the datum), put a check, pass it to others (a payment service that keeps the cards), accept it, with a name and a date.
- Order: how easy it is for who wants to do it, by how much harm. Three steps are enough; false precision wastes time.
- A check is written as something that can be verified: “`GET /invoices/:id` answers 404 if the invoice does not belong to the organisation of the session”. Not “we shall handle permissions”.
- Look for the check that closes many: a function that loads only objects of the tenant is worth more than fifty conditions.
- One line for each threat: the sentence, the answer, where it is in the code, which test proves it, who accepted what remains.
```
T3  Customer reads the invoice of another by changing the id
    answer: query always with organisation from the session
    code: src/invoices/repository.ts, findForOrg
    test: invoices.access.test.ts "404 for the invoice of another organisation"
```

## From the threats to the tests
kind: check
when: abuse case, acceptance, threat, security test, regression
- Every threat with a check has a test with its name, that tries the abuse and expects the refusal. A line without a test has not been done.
- Take the check away and run the test: it must fail. Otherwise it was testing something else.
- At every incident, or finding of an audit, ask whether the sentence was in the list. If not, add it, and look for which question would have found it.
- When a change adds an entrance, a store or a supplier that is not in the drawing, the reviewer asks for the drawing to be updated.
- Once a year, or at a large change, read it again: accepted risks with a date that has passed go back on the table.

## Where the work is lost
kind: not
- Long lists copied from a book, equal for every project: they do not name a function or a table of this one.
- Attackers from films. Begin with the bored customer, the stolen password, the program that tries everybody, the error of a colleague.
- Threats against parts that others manage (the physical security of the cloud): one line, and on.
- The drawing perfect in every component and with no sentence below.
- “Encrypted” as an answer to everything: encryption does not stop who has the right to call the program.
