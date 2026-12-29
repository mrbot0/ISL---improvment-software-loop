---
title: Personal data
about: Names, addresses, health, position: how they leave a program by mistake, how to send and keep less, how to delete them for real.
group: data
cwe: 359, 200, 201, 212
owasp: A01:2025, API3:2023
checked: 2026-12
---
Most losses of personal data need no attack: the program sends more than the screen shows, keeps it longer than needed, copies it to places
nobody counts. Two questions for every field: who receives it, and when does it disappear.

## What goes wrong
kind: danger
- An answer with the whole object: the page shows a name, the JSON also has the date of birth, the telephone, the hash of the password. The browser hides nothing.
- Copies: search index, cache, queue, data warehouse, exports in a bucket, attachments of mails, backups, the laptop with a “small” dump of production. Each has its own rights and none has an end.
- Third parties: analytics, error trackers, session recorders, models. The address of the page alone can carry a mail address, or the name of an illness.
- Data that seem anonymous: date of birth, postcode and sex are enough to find most people. The plain hash of a telephone number is found by trying all the numbers.
- Severity: high for a list that can be read without rights or by changing an identifier; critical for health, documents, position, minors, or the whole archive. In the European Union a loss with risk for people has to be told to the authority within 72 hours.

## How to recognise it in the code
kind: signs
when: email, phone, birth, iban, tax_code, passport, ssn, gender, latitude, SELECT *, __all__, res.json(user, JSON.stringify(user, to_json, as_json, toArray, jsonify, ToListAsync, csv, analytics, gtag, identify(, send_default_pii, sendDefaultPii, setUser, faker, anonymize, soft delete, deleted_at
- An endpoint that returns the entity of the database: `res.json(user)`, `fields = "__all__"`, `render json: @user`, `return Ok(user)`, `$user->toArray()`. A column added tomorrow goes out by itself.
- Fields removed from a list of those forbidden (`delete user.password`, `except`): what is new is not on the list. The list has to be of what is allowed.
- The same object for the owner, for other users and for the administrator.
- Error messages or checks that confirm that somebody is registered: “this address already has an account”.
- Mail address, name or tax code in a URL, in the key of a cache, in the name of a file.
- `identify(user)` or `setUser({ email, name })` towards analytics or error trackers; `send_default_pii=True`; session recording without masks on the fields.
- Export or search without a limit, without a trace of who asked, or leaving a file at an address that can be guessed.
- `deleted_at` used as an answer to “delete my data”: the row is still there, whole.
- Data of real people in `fixtures/`, `seed`, tests, screenshots, or in the prompt of a model.

## The safe way
kind: safe
when: serializer, DTO, response_model, mask, redact, retention, erase, delete account, consent, pseudonym, anonymise, anonymize, privacy, GDPR, personal data
- A type for the answer with the fields named one by one, one type for each audience. The database is asked only for those columns.
- Show part of it: last four digits, `m…@example.com`. The entire value only on a separate request, with its own permission and its own trace.
- Do not ask for what is not used. A date of birth asked in order to know whether somebody is an adult becomes a yes or no.
- A time limit for each table, written in the code: a job that deletes, not an intention. Also for logs, exports, temporary files.
- Real deletion: a list of the places where a person is (tables, files, index, cache, suppliers), a job that goes through all of them and can be repeated, and for backups an end date, with the list of the deleted applied again after a restore.
- What has to stay for the law (invoices) loses the links to the rest.
- Pseudonyms: HMAC with a key kept apart, not a plain hash. They are still personal data.
- Test environments with invented data. If a copy of production is unavoidable, the replacement of the fields happens before it leaves production.
- To suppliers an internal identifier, never name and mail. What they receive is decided in one function, on the server.
- Photographs: remove the metadata (position, device) on upload.

### for: javascript, typescript
```ts
const PublicUser = z.object({ id: z.string(), displayName: z.string() }); // removes every other field
res.json(PublicUser.parse(await db.user.findUniqueOrThrow({ where: { id }, select: { id: true, displayName: true } })));
```
In Next.js and similar the props passed to a client component arrive whole in the page, also those never shown.

### for: python
FastAPI: `response_model=PublicUser` filters the output. Django REST: `fields = ["id", "display_name"]`, never `"__all__"` or `exclude`. Sentry: leave `send_default_pii` off and clean in `before_send`.

### for: java, kotlin, csharp
A `record` for the answer, not the entity with `@JsonIgnore` here and there. In EF Core `Select(u => new PublicUser(u.Id, u.DisplayName))` reads only those columns; in Spring Data a projection.

### for: php, ruby
Laravel: an API Resource with the fields named; `$hidden` is a list of the forbidden and forgets. Rails: a serializer with explicit attributes, or `as_json(only: [:id, :display_name])`.

### for: go, rust
A struct apart for the answer. `json:"-"` or `#[serde(skip_serializing)]` on secrets as a second wall, not in place of it.

### for: sql, plsql, tsql
Views with the allowed columns, and rights on the views, not on the tables. `GRANT SELECT (id, display_name)` for the account of the reports.

## How to prove it
kind: check
- A test that compares the exact set of keys of the answer: `expect(Object.keys(body).sort()).toEqual(['displayName', 'id'])`. When somebody adds a field, the test asks whether it is meant.
- The same answer asked by the owner, by another user, by nobody: three different expectations.
- Create a person with values that are easy to find (`zz-marker@example.com`), use the program for a minute, delete the account, then search for the marker in the database, files, index, cache, logs. Nothing should come back.
- Look at the requests of the browser towards other hosts while the marker is on the screen: it must not be in addresses or bodies.
- The job of the deletion is run twice, and stopped half way: at the end the result is the same.

## What looks like it and is not
kind: not
- Data the person made public on purpose: name of the author, profile. Position and mail are not in this group unless they chose it.
- An internal identifier in the logs: it is needed, and by itself says nothing to who is outside.
- A business address such as `info@company.com`. That of an employee with name and surname is personal.
- Invented data in the tests: check that the domains are reserved (`example.com`, `.test`) and the telephone numbers not real.
