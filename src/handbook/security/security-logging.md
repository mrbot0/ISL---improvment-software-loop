---
title: Security logging
about: Which events of security must leave a trace, with what inside, where the trace is kept, and who is warned.
group: data
cwe: 778, 223, 117, 779
owasp: A09:2025
checked: 2026-12
---
Without a trace nobody knows that something is happening, and afterwards nobody can say what was taken. The usual fault is not that there
are no logs: it is that there are millions of lines about requests, and none says who changed a permission.

## What goes wrong
kind: danger
- An attack of days (thousands of passwords tried, one account that reads all the others) passes unseen, because refusals are not written, or are written and nobody looks.
- After the incident the questions are always the same: which account, from where, since when, which data. If one cannot be answered, everything has to be considered lost, and everybody has to be told.
- Whoever gets in cleans up: a log kept only on the machine that was attacked is worth little.
- The log becomes the fault: text of the user written as it is creates false lines; passwords and tokens end up in it; one request that writes ten thousand lines fills the disk.
- Severity: usually medium by itself. High where a law or a contract asks for the trace (payments, health, administration), or when the refusals of sign-in leave nothing.

## How to recognise it in the code
kind: signs
when: logger, log.info, log.warn, console.log, audit, login, 401, 403, AccessDenied, PermissionDenied, impersonate, winston, pino, structlog, loguru, getLogger, slog, zap, Serilog, ILogger, LogWarning, log4j, logback, MDC, Monolog, Rails.logger, tracing::
- Sign-in, change of password, second factor, reset: branches that answer 401 without writing anything.
- Checks of permission that return 403 or 404 with no line in the log.
- Functions of administration (roles, export, deletion, entering as another user, change of configuration) that write nothing, or write “user updated” without saying who did it, to whom, and what changed.
- A `catch` around a check of security that hides the error: a signature that is not valid must not be a line at level debug.
- Text built with values from outside: `log.info("login failed for " + name)`. A name with a new line writes a second, false line.
- The trace is an ordinary table, and the application may also change and delete it.
- The address of the client taken from `X-Forwarded-For` as it arrives: whoever calls can write anything there.
- Time without a zone, or no identifier that ties together the lines of the same request.

## What to write and how
kind: safe
when: audit log, json log, correlation, request id, trace id, append only, retention, SIEM, log level
- Events that always leave a trace: sign-in succeeded and refused, sign-out, change of password, mail or second factor, new keys and tokens, change of roles, permission refused, access as another person, export and reading of many rows, deletion, change of configuration, signature or token not valid, limit exceeded, start and stop of the service.
- In each line: time in UTC with the offset, name of the event from a fixed list, outcome, who (internal identifier), on what (type and identifier), from where (address, client), identifier of the request, tenant, version of the program. For changes the value before and after, if it is not a secret.
- Fields, not sentences: JSON with fixed names. Values from outside are fields, never part of the message. So they cannot make lines, and they can be searched.
- Never inside: passwords, whole tokens, cookies, card numbers, contents of documents. To tell two tokens apart, the first characters of their SHA-256.
- The refused sign-in writes the identifier of the account if it exists, otherwise a hash of what was typed: people often type the password in the field of the name.
- The trace of administration is written in the same transaction as the change: either both or neither.
- It goes out of the machine at once, to a place where the application may add and not delete. A retention is decided: long enough to look back (many incidents are found after months), short enough for the law on privacy.
- An alarm for a few things, each with a person and a thing to do: many refusals for one account or from one address, a new administrator, an export out of hours, a token of a revoked key, the logs that stop arriving.
- If the log cannot be written: ordinary requests go on, sensitive operations of administration stop.

### for: javascript, typescript
```js
log.warn({ event: 'login.refused', outcome: 'denied', userId: user?.id ?? null, ip: req.ip, reqId: req.id }, 'login refused');
```
pino and winston write fields. `req.ip` in Express is right only with `trust proxy` set to your own proxies, not to `true`. An `AsyncLocalStorage` carries the identifier of the request.

### for: python
```python
log.warning("login refused", extra={"event": "login.refused", "user_id": user_id, "request_id": rid})
```
With the module of the standard library a formatter that writes `extra` as JSON is needed; structlog does it by itself. The identifier of the request in a `ContextVar`.

### for: java, kotlin, scala, groovy
SLF4J 2: `log.atWarn().addKeyValue("event", "login.refused").addKeyValue("userId", id).log("login refused")`, with an encoder that writes JSON. `MDC.put` at the start of the request and `MDC.clear()` in a `finally`: the thread goes back to the pool. Spring Security publishes `AuthenticationFailureBadCredentialsEvent` and, if a bean `AuthorizationEventPublisher` is declared, `AuthorizationDeniedEvent`.

### for: csharp, fsharp, vbnet
`logger.LogWarning("Login refused for {UserId} from {Ip}", id, ip)`: a template with names, never `$"…"`, which turns the fields into text. `BeginScope` for the identifier of the request. The address through `UseForwardedHeaders` with `KnownProxies`.

### for: go, rust
Go: `slog.WarnContext(ctx, "login refused", "event", "login.refused", "user_id", id)` with a `JSONHandler` (1.21+). Rust: `tracing::warn!(event = "login.refused", user_id = %id, "login refused")` and the JSON layer.

### for: php, ruby
Monolog: the second argument is the context: `$log->warning('login refused', ['event' => 'login.refused', 'user_id' => $id])`. Rails: `ActiveSupport::Notifications` or a logger with JSON; the default one writes sentences.

### for: sql, plsql, tsql
A table of audit with only the right to insert for the account of the application; triggers where writes also arrive from outside the application. PostgreSQL: the extension `pgaudit` for who reads directly.

## How to prove it
kind: check
- For each event of the list a test that causes it and looks at what was written: name of the event, who, on what, outcome. Refusals first of all.
- Send a name with `\r\n` and with characters of the terminal: in the log there is one line, with the characters escaped.
- Send a password and a token that are easy to find, then search for them in everything that was written: nothing.
- With the account of the application try to change and delete a line of the trace: it has to be refused.
- Cause the alarm for real, in the test environment: somebody must receive it. An alarm never tried is not there.
- From the trace alone, answer “what did user 42 do yesterday between ten and eleven”. What is missing is the list of the fields to add.

## What looks like it and is not
kind: not
- Few lines at level info for ordinary reading: right, noise hides the rest.
- An expected refusal (wrong form, field missing) written at a low level: it is not an event of security.
- A log of access kept by the proxy or by the platform: it covers addresses and answers. It does not know who changed a role.
- An internal identifier in the lines: it is what makes the trace useful.
