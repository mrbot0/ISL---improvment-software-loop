---
title: Apex
about: Salesforce triggers, classes and jobs that hold with 200 records, stay inside the limits and respect what the user may see.
language: apex
checked: 2026-12
versions: API 68 is Winter '27. Each class has its own version in its -meta.xml; from 67 (Summer '26) queries and DML run in user mode and a class without a declaration is with sharing, before it was the opposite.
---
Apex runs on machines shared with other customers: a transaction that passes a limit is stopped and undone, and that error cannot be caught.
Triggers get up to 200 records at a time. Nearly every fault is code written for one record, or code that forgets who is asking.

## How a trigger and its class are written
kind: idiom
when: trigger, Trigger.new, Trigger.oldMap, before insert, after update, handler, Map<Id, isChanged, sObject
```apex
Set<Id> accountIds = new Set<Id>();
for (Contact c : (List<Contact>) Trigger.new) {
    if (c.AccountId != null) { accountIds.add(c.AccountId); }
}
Map<Id, Account> accounts = new Map<Id, Account>([SELECT Id, Name FROM Account WHERE Id IN :accountIds]);
for (Contact c : (List<Contact>) Trigger.new) {
    Account a = accounts.get(c.AccountId);
    if (a != null) { c.Description = a.Name; }
}
```
- Collect, ask once, work: no SOQL, no DML, no call and no `Queueable` started inside a `for`, not in the methods it calls either.
- One trigger for each object, without logic, that calls a class. The order of several triggers on one object is not guaranteed.
- To change the record itself, `before`: no DML is needed. `after` for other records, or when the `Id` is needed.
- Do something only if the field changed: compare with `Trigger.oldMap.get(c.Id)`. Without it flows and triggers start each other again.
- Against repetition a static `Set<Id>` of the records already done, not a static Boolean: with 400 records the trigger runs twice in the same transaction, and the Boolean skips the second 200.
- No ids written in the code: record types by `getRecordTypeInfosByDeveloperName()`, settings in Custom Metadata.

## Limits
kind: performance
when: SOQL, for (, Limits., LimitException, Too many SOQL queries, CPU time, heap, QueryLocator, aggregate, LIMIT, non-selective
- In a synchronous transaction: 100 queries, 50000 rows read, 150 DML statements, 10000 rows written, 10 seconds of CPU, 100 calls outside. Asynchronous: 200 queries, 60 seconds of CPU.
- Heap: 10 MB and 25 MB asynchronous from Winter '27; 6 and 12 before. `for (List<Order> part : [SELECT …])` reads 200 at a time and does not hold them all.
- The limits are shared by all that runs in the transaction: triggers, flows, code of others. Packages with a certificate have some of their own.
- Counting in the database: `SELECT AccountId, COUNT(Id) n FROM Contact GROUP BY AccountId`. The records that are grouped still count in the 50000.
- On objects with more than 200000 records, a query in a trigger must be selective: the condition on an indexed field (`Id`, `Name`, lookups, external ids), without `!=` and without `%` at the head of `LIKE`.
- Two loops one inside the other on lists are the usual reason for the CPU limit: a `Map` by key.
- `Limits.getQueries()` in the log shows how far you are; do not write code that stops near the limit and says nothing.

## Errors
kind: errors
when: try, catch, DmlException, Database.insert, SaveResult, addError, AuraHandledException, Savepoint, rollback, QueryException, allOrNone
- `record.addError('…')` in a trigger refuses that record with a message, and with `allOrNone` false the others pass. An exception stops all 200.
- `Database.update(records, false)` raises nothing: go through the `SaveResult` and write down those with `isSuccess() == false`. Without this loop the errors are lost.
- `Account a = [SELECT …]` raises `QueryException` when there is no row: take a list and test `isEmpty()`.
- `System.LimitException` cannot be caught. An empty `catch` leaves half the data written: what was done in the transaction stays if the exception does not go out.
- `Savepoint sp = Database.setSavepoint(); … Database.rollback(sp);` when there are several steps. It counts as DML, and after it a call outside is refused unless `Database.releaseSavepoint` was used.
- For LWC: `AuraHandledException` with a text for people; the detail goes in a log object or a platform event, which stays also after a rollback (`Publish Immediately`).

## Asynchronous work and calls outside
kind: concurrency
when: @future, Queueable, Batchable, Schedulable, HttpRequest, callout, System.enqueueJob, FOR UPDATE, Finalizer, EventBus, UNABLE_TO_LOCK_ROW
- `Queueable`, not `@future`: it takes objects, returns the id of the job, can start another one. For calls outside, `implements Database.AllowsCallouts`.
- From a queueable or a batch only one child can be started: one job with all the ids, not one for each record.
- A call outside after a DML in the same transaction gives “uncommitted work pending”: first the call, then the writing, or a queueable.
- `HttpRequest.setTimeout` up to 120000; the default is 10 seconds, and 120 seconds for all the calls together. The other side may have done the work although the answer was lost: send a key that makes repetition harmless.
- `System.attachFinalizer` runs also after a limit error: the place where to write it down and start again.
- Batch: `Database.getQueryLocator` up to 50 million records, each `execute` with its own limits. Fields keep their value among the pieces only with `Database.Stateful`.
- Two jobs on children of the same parent lock each other (`UNABLE_TO_LOCK_ROW`): sort by parent. `FOR UPDATE` before read and write on a counter.
- `User` and ordinary objects in the same transaction give `MIXED_DML_OPERATION`: one of the two in another transaction.

## Who may see and change
kind: security
when: with sharing, without sharing, inherited sharing, WITH USER_MODE, AccessLevel, as user, stripInaccessible, @AuraEnabled, @RestResource, WITH SECURITY_ENFORCED, Database.query, escapeSingleQuotes, global
- Write it, whatever the version: `with sharing` on the class, `WITH USER_MODE` in the query, `insert as user records` or `AccessLevel.USER_MODE`. Then moving the class to another version changes nothing.
- `with sharing` covers records only, not fields and objects. User mode covers all three.
- Up to version 66 what is not said runs in system mode: every field of every record, for everybody. From 67 `WITH SECURITY_ENFORCED` no longer compiles: `WITH USER_MODE`.
- System mode is needed at times: a small class `without sharing`, with `WITH SYSTEM_MODE` and a comment that says why.
- `@AuraEnabled` and `@RestResource` methods can be called by hand by who has the class, guests of a site too, with any id: check on the server, whatever the page hides.
- `Database.query('… \'' + x + '\'')` is an injection: `Database.queryWithBinds(q, new Map<String, Object>{ 'x' => x }, AccessLevel.USER_MODE)`. `String.escapeSingleQuotes` helps only between quotes. Names of fields from a list, or `Schema.describeSObjects`.
- Keys and addresses in Named Credentials, never in the code or in a custom setting that everybody reads.
- Visualforce: no `escape="false"`, `{!JSENCODE(x)}` in scripts.

## Tests
kind: testing
when: @IsTest, Test.startTest, Test.stopTest, System.runAs, Assert.areEqual, @TestSetup, HttpCalloutMock, SeeAllData, coverage
- The 75% of coverage is for the release and proves nothing: each test has an `Assert` on the result, read again with a query.
- Always one with 200 records or more, one with a user of few rights in `System.runAs`, one that must be refused.
- `Test.startTest()` gives new limits, `Test.stopTest()` runs the asynchronous work that was started in between.
- Calls outside need `Test.setMock(HttpCalloutMock.class, new M())`.
- No `SeeAllData=true`: data from `@TestSetup` or a factory class.
- `sf project deploy start --dry-run --test-level RunLocalTests` before the release, and `sf code-analyzer run` for queries in loops and missing checks.

## Where people go wrong
kind: pitfalls
- `==` between texts ignores capital letters, `equals` and the keys of a `Map<String, …>` do not.
- An `Id` compared as text: 15 and 18 characters are different. Use the type `Id`.
- `Datetime.now()` is an instant, `Date.today()` the day of the user who runs it: a job runs as somebody else.
- `Integer / Integer` cuts the decimals. Amounts are `Decimal`, with `setScale(2, RoundingMode.HALF_UP)`.
- A field not named in the query raises when it is read: “SObject row was retrieved via SOQL without querying the requested field”.
- A `Boolean` variable begins as `null`, not `false`, and an `if` on it raises. For values that may be missing `?.` and, from version 60, `??`.
- Static variables live for the transaction, not for the session, and are not shared with the job started.
- Removed classes stay in the org: `destructiveChanges.xml`.
