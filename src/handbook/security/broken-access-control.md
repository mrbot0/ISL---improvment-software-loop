---
title: Broken access control on objects
about: IDOR and BOLA, an identifier from a request that opens the data of somebody else. How to find it, where the check belongs, how to prove it.
group: access
cwe: 639, 862, 863, 284, 200
owasp: A01:2025, API1:2023, API3:2023
checked: 2026-12
---
The most frequent serious fault of web applications, and one that no scanner sees: the code is correct, well typed and tested, and only
the question “is this one theirs?” is missing. It is found by reading each entrance and asking who the row belongs to.

## What goes wrong
kind: danger
- A signed-in person changes the number in `/invoices/1042` and reads, changes or deletes an invoice of somebody else. A program goes through all of them in an hour.
- Reading is not the only case: a comment added to the order of another, a file attached, an address of delivery changed, a member removed from a team.
- Identifiers that cannot be guessed (UUID) slow it down and do not cure it: they travel in links, logs, mails, in the answers of other calls, in the history of the browser.
- Data that leaves without being shown: the API sends the whole object and the page hides some fields.
- The indirect way: the object is checked, its child is not. `/projects/7/files/99` where 7 is mine and 99 belongs to project 8.
- Severity: high; critical when it writes, when it concerns money, health or credentials, when it needs no account, or when it crosses from one customer to another.

## How to recognise it in the code
kind: signs
when: findById, findUnique, findByPk, findOne, get_object_or_404, objects.get, session.get, getReferenceById, FindAsync, params.id, req.params, :id, {id}, @PathVariable, Model.find, find(params, findOrFail, db.First, SELECT, DELETE FROM, signed_url, getSignedUrl, userId, owner_id, downloadFile
- A search by primary key alone with an identifier of the request, and no other condition with the current user, team or customer.
- The identity taken from the request: `req.body.userId`, `?user_id=`, `X-User-Id`, a hidden field. It must come from the session or from the verified token.
- The check done and its result not used: `canRead(user, doc)` without `if`, a missing `await` in front of an asynchronous check (a promise is always true), an `if` that logs and goes on.
- Check and use on different values: the identifier in the path is checked, the one in the body is used.
- One verb protected and the others not: `GET` checks the owner, `PATCH`, `DELETE`, the export in CSV, the list and the search do not.
- Side doors to the same data: resolvers of GraphQL (`node(id)` first), WebSocket rooms, background jobs that receive an identifier, webhooks, old versions of the API, mobile endpoints, addresses of files on a public bucket.
- Lists of identifiers (`ids: [1,2,3]`) where only the first, or their number, is checked.
- Answers with the whole entity (`res.json(user)`), with password hash, tokens, internal notes.
- Comments such as “the interface does not show it” or “only admins know this address”.

## Where the check belongs
kind: safe
when: authorize, permission, policy, ability, owner, ownerId, tenantId, scope, where, findFirst, current_user, req.user, SecurityContext, can(, visible
- Put the owner in the query: search by identifier and by who may see it. What is not theirs is not found, and no line can forget the comparison that comes after.
- When the rule is richer than “owner” (shared with, member of the team, role), one function or policy for each action, called by all the entrances: page, API, job, export.
- Refuse by default: a new route without a declared rule must not start, or must answer 403. Look at how the project already does it and follow that; do not write a second system.
- On writes, repeat the condition in the `UPDATE` and in the `DELETE` and look at how many rows were touched: between reading and writing the row may have changed hands.
- Check every identifier of the request, the ones inside the body as well: who moves a task into a list needs rights on the list of arrival.
- Children are searched through the parent: file 99 among those of project 7.
- Answer 404 when the person must not know that the object exists, 403 when they already see it and may not do this. The same text and the same time for “missing” and “not yours”.
- Send a view made of listed fields, never the entity.
- Write refusals in the log, with person and object, and raise an alarm for many in a row.

### for: javascript, typescript
```ts
const invoice = await prisma.invoice.findFirst({ where: { id, accountId: session.accountId } });
if (!invoice) throw new NotFound();
const { count } = await prisma.invoice.updateMany({ where: { id, accountId: session.accountId }, data });
if (count !== 1) throw new NotFound();
```
`findUnique({ where: { id } })` followed by nothing is the usual hole. A Server Action and a Route Handler of Next.js are public addresses: the check goes inside them, not in the page that shows the button nor only in `proxy`/`middleware`. In GraphQL the check is in the resolver of the object or in the data layer. An undefined value in a `where` of Prisma means “no condition”: refuse a session without account first, or switch on the preview feature `strictUndefinedChecks`.

### for: python
```python
invoice = get_object_or_404(Invoice.objects.filter(account=request.user.account), pk=pk)          # Django
invoice = session.scalar(select(Invoice).where(Invoice.id == id, Invoice.account_id == me.account_id))   # SQLAlchemy
```
Django REST Framework: `get_queryset()` that starts from the user, not `queryset = Invoice.objects.all()`. `has_object_permission` runs only through `get_object()`: not on lists, nor on objects searched by hand, where `self.check_object_permissions(request, obj)` is needed. FastAPI: the dependency returns the object already checked, not only the user.

### for: java, kotlin, scala, groovy
```java
Invoice inv = invoices.findByIdAndAccountId(id, principal.accountId()).orElseThrow(NotFoundException::new);
```
`@PreAuthorize("@access.canRead(#id, authentication)")` needs `@EnableMethodSecurity`, and does not run when a method calls another of the same object. `@PostAuthorize` comes too late for something that writes. `getReferenceById` checks nothing. `@AuthenticationPrincipal` for the person, never a `@RequestParam`.

### for: csharp, fsharp, vbnet
```csharp
var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id && i.AccountId == user.AccountId);
if (invoice is null) return NotFound();
```
`[Authorize]` says that there is a person, not that the object is theirs. For richer rules `IAuthorizationService.AuthorizeAsync(User, invoice, "CanEdit")`, and look at `Succeeded`. `FindAsync(id)` alone is the sign to search for.

### for: go
```go
err := db.QueryRowContext(ctx, `SELECT total FROM invoices WHERE id = $1 AND account_id = $2`, id, who.AccountID).Scan(&total)
if errors.Is(err, sql.ErrNoRows) { http.NotFound(w, r); return }
```
The `return` after the refusal is the thing most often forgotten: without it the handler goes on. The person is read from the context, with a type of key of your own, put there by the function that verified the token.

### for: php
```php
$invoice = $request->user()->account->invoices()->findOrFail($id);   // Laravel
Gate::authorize('update', $invoice);
```
Automatic binding of the model (`Invoice $invoice`) loads any row: it needs `scopeBindings()` for children, or a policy. `authorizeResource` covers the usual methods of a resource controller, not those added. Symfony: `denyAccessUnlessGranted('EDIT', $invoice)` with a voter.

### for: ruby
```ruby
invoice = current_account.invoices.find(params[:id])
```
Not `Invoice.find(params[:id])`. Pundit: `after_action :verify_authorized` and `verify_policy_scoped` show what was forgotten. CanCanCan: `load_and_authorize_resource`, and check actions with other names.

### for: sql, prisma, graphql
Policies in the database (row level security) are a second wall that also covers a forgotten query. The first remains in the application, where one knows why an action is refused.

## How to look for it
kind: check
when: audit, review, route, controller, endpoint, api, permission, IDOR
- Make the list of the entrances: routes, resolvers, actions, consumers of queues, sockets. For each one that receives an identifier write: who may, where it is checked, on which value. The empty lines are the findings.
- Compare similar entrances: if nine out of ten call `requireOwner`, the tenth is probably the hole.
- Follow each foreign key in the bodies: `teamId`, `folderId`, `parentId`, `assigneeId`.
- Look at who creates, too: an object made with an `ownerId` of the request belongs to somebody else from the start.
- Look at the files: a direct address to the storage must be signed, short, and given only after the check.

## How to prove it
kind: check
when: test, security, access, permission, 403, 404, owner
- Two people, A and B, with their own data, in the tests of the project. For each entrance: A asks for the object of B and gets 404 or 403, and the database has not changed. Then A asks for their own and gets it: without this second test, a route that refuses everybody looks safe.
- For each verb: GET, POST, PUT, PATCH, DELETE, and the export, the list, the search and the count.
- Without a session, with an expired one, with the account of a disabled person, with somebody who left the team yesterday.
- Child of another parent: `/projects/{of A}/files/{of B}` gives 404. A list `ids` with one of B among those of A changes nothing.
- A test that goes through all the registered routes and fails if one has no declared rule: it finds the routes written tomorrow.
- When you repair, start from the shared function or from the query, and look for the same omission in the other entrances of that resource: it is rarely alone.

## What looks like it and is not
kind: not
- Data public by design: the catalogue, a published profile, a price list. Look for how the project says so.
- A search by identifier alone where the check comes right after and stops the code. Correct; propose the condition in the query as the sturdier form.
- Identifiers that come from the session, from the token or from a row already checked, and not from the request.
- Tools of the administrators that read everything: check that the entrance to them is protected and that the access leaves a trace.
- A framework that filters by itself (global scope, row level security): check that it is active on this path, then go on.
