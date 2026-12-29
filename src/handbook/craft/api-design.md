---
title: API design
about: Interfaces others build on: methods, errors, lists, types in JSON, safe writes, and how to change them without breaking who uses them.
checked: 2026-12
---
An API is a promise to programs you cannot see or repair. What looks like an internal detail (the order of a list, the text of an
error, a field that is never null) becomes part of the promise on the day somebody relies on it.

## Methods, paths and codes
kind: web
when: GET, POST, PUT, PATCH, DELETE, router, route, endpoint, controller, @RequestMapping, app.get, app.post, status, REST, 201, 204
- `GET` changes nothing: browsers, proxies and robots call it at will. `PUT` and `DELETE` twice leave the same state as once. `POST` promises nothing, `PATCH` neither.
- A search with a large or private filter: `POST /orders/search`, or the method `QUERY` (RFC 10008, June 2026: safe, repeatable, with a body). Check first that framework, proxy and firewall let it pass.
- Paths are nouns in the plural, at most two levels: `/customers/42/orders`. What is truly an action is a sub-resource: `POST /orders/42/cancellation`.
- 201 with `Location` when something was created; 202 with the address where the state can be read, when the work goes on for more than a few seconds; 204 without a body.
- 400 cannot be read, 422 is read and refused by a rule (choose one use and keep it); 401 who are you, 403 not allowed, 404 also for “exists but is not yours”; 409 against the present state; 412 the version has changed; 429 too many.
- `PATCH` with `application/merge-patch+json`: a missing field stays as it is, `null` deletes it. The code must tell the two apart; most deserialisers do not by default.
- `PUT` replaces the whole: a client that does not know a new field erases it. For partial changes offer `PATCH`.

## Errors a program can use
kind: errors
when: error, exception, ProblemDetails, problem+json, handler, @ExceptionHandler, status(400, message, code, validation, HTTPException
- One form in the whole API. The standard one is `application/problem+json` (RFC 9457): `type`, `title`, `status`, `detail`, `instance`, and fields of your own.
- A `code` that never changes (`insufficient_funds`) for programs, a sentence for people. Clients that have to compare sentences break when you correct a comma.
- For wrong input give all the errors together, each with the path of its field: `{"field": "lines[2].quantity", "code": "min", "min": 1}`.
- Never 200 with `"success": false` inside: retries, monitors and caches believe the code.
- Say whether trying again helps: 503 and 429 with `Retry-After`; a wrong value never does.
- Give the identifier of the request, so that it can be found in the logs. Do not give stack traces, SQL, paths, names of internal machines.
- Framework errors must have the same form: body too large, unknown path, wrong content type, expired token. Those are usually forgotten and answer with an HTML page.

## Lists
kind: web
when: page, limit, offset, cursor, pagination, sort, filter, total, count, findAll, list, per_page, next
- Every list has a limit from the first day: 20 to 50 by default, a maximum of 100 to 200 that the server enforces. Adding it later breaks the clients that read everything.
- Pages by cursor (an opaque string that holds the last key) for data that grow or change. With `offset`, one new row shifts all the pages, elements are lost or doubled, and page 5000 reads all the rows before it.
- The order needs a unique last key: `created_at, id`. With equal dates and no second key, elements jump between pages.
- Answer with an object and not with a bare array: `{"items": [...], "next": "…"}`. A bare array has no room for anything more.
- The exact total can cost more than the page. Give it on request, or “more than 10,000”.
- Filters and sort fields come from a closed list, and each has its index. An unknown filter is an error and not something to ignore: otherwise a misspelled one returns everything.

## Changing without breaking
kind: versions
when: version, v1, v2, deprecated, Deprecation, Sunset, breaking, openapi, swagger, schema, required, enum, contract
- Safe: a new endpoint, a new optional field in a request, a new field in an answer, if it has always been said that unknown fields are to be ignored.
- Breaks: removing or renaming; a new required field; a stricter check; another type, unit or format; `null` where there was none; another default, order, code of error or limit; a slower answer than the time limit of the client.
- A new value in an enumeration of an answer breaks clients that list all the cases. Say from the start that new values can come, and what to do with them.
- To rename: add the new one, fill both, move the clients, measure that nobody reads the old, remove. It takes months, not one release.
- A new version only for what cannot be done this way, and for the whole API: ten endpoints with ten versions are not usable. Two versions alive at once are the most a team can keep.
- Announce with the headers `Deprecation` (RFC 9745) and `Sunset` (RFC 8594), with a date, and with a message to who still calls: you know them from the logs by their key.
- Let a tool compare the schema with the one of the main branch at every change: `oasdiff` for OpenAPI, `buf breaking` for Protobuf, GraphQL Inspector for GraphQL.

## Writes that can be repeated
kind: web
when: Idempotency-Key, If-Match, ETag, retry, bulk, batch, webhook, async, job, 409, 412, version, signature
- The connection can fall after the work is done and before the answer. For each `POST` that creates, pays or sends accept an `Idempotency-Key` (a draft of the IETF still in December 2026, but in wide use), kept with the first answer for at least a day.
- Two people editing the same thing: `ETag` in the answer, `If-Match` in the write, 412 if it has changed, 428 if the header is missing. Without it the second erases the first.
- A write on many elements says the outcome of each, in the same order, or is all or nothing. Say which one; a single 400 for 500 elements helps nobody.
- Work longer than some ten seconds: 202, a job with a state, and a result that expires.
- Webhooks: signature over the body and the time, an identifier for the event, order not promised, repeated with growing pauses for a day or more. Send little and let the receiver read the present state.

## Types in JSON
kind: types
when: id, amount, price, date, timestamp, int64, long, bigint, enum, null, JSON, serializer, currency, camelCase, snake_case, boolean
- Identifiers are strings, also when they are numbers inside: over 9,007,199,254,740,991 JavaScript changes the last digits in silence.
- Money is a whole number of the smallest unit with its currency, or a decimal in a string: `{"amount": "12.50", "currency": "EUR"}`. Never a bare floating number.
- Instants in RFC 3339 with `Z` or an offset. A birthday or a day of delivery is only a date, `2026-03-01`, without an hour.
- The unit is in the name: `timeout_ms`, `weight_grams`, `size_bytes`.
- Absent, `null` and empty say three things. Decide what each means and write it in the schema.
- A boolean soon needs a third value: `state: "active"` in place of `is_active: true`.
- One way of writing names in the whole API. The names are those of the business, not of the columns: the table can then change.

## GraphQL, gRPC and events
kind: web
when: graphql, resolver, DataLoader, proto, protobuf, grpc, rpc, message, event, topic, avro, asyncapi, schema registry, stub
- GraphQL: each relation inside a list is a query for each element until a `DataLoader` gathers them. Limit depth, number of elements and cost, not only the number of requests: one request can ask for everything.
- GraphQL: a non-null field that fails erases its parent too. Mark as non-null only what cannot fail alone. Expected refusals are types of the result, not entries in `errors`.
- Permissions are checked where the data are read, not on the first field: the same object is reached by many ways.
- Protobuf: a number of a field is for ever. When removing write `reserved 4; reserved "name";`. The first value of an enum is `…_UNSPECIFIED = 0`. Do not change a type.
- gRPC: every call has a deadline. `UNAVAILABLE` can be repeated, `INVALID_ARGUMENT` and `FAILED_PRECONDITION` not.
- Events: a name in the past (`order.paid`), an identifier, the time at which it happened, the version of the schema. Only additions. Who receives must stand duplicates and disorder.

## Limits and permissions
kind: security
when: auth, authorize, permission, owner, tenant, role, body, bind, spread, limit, api key, token, mass assignment
- For each identifier in a request ask whether this caller may see this object, not only whether the caller is signed in. It is the first of the faults of APIs.
- Copy only the fields a client may write. An object of the database filled from the whole body lets anybody set `role` or `owner_id`.
- Answer with the fields listed one by one. Turning an entity into JSON publishes the next column that somebody adds.
- Limit everything: size of the body, length of arrays, page size, duration, calls for each key. No secrets in addresses: they end in logs.

## Not a finding
kind: pitfalls
- A `POST` for an action, a path with a verb, 200 in place of 201: if the API does it everywhere, being the same everywhere is worth more than theory.
- Missing links between resources, missing versions on an API with a single client that is released together with it.
- Changing a field “because it is ugly” in an API that is in use: the cost is for others. Propose it for the next major version.
