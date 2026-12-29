---
title: Secrets in logs and errors
about: Passwords, tokens and internal details that come out through logs, error pages, traces and command lines, and how to close each way.
group: data
cwe: 532, 209, 497, 598, 215
owasp: A09:2025, A10:2025, A02:2025
checked: 2026-12
---
Nobody writes a password in a log on purpose. It goes in because somebody logged the whole request, the whole configuration, or the whole
error, and inside there was one. And an error message meant for the developer is read by whoever caused it.

## What goes wrong
kind: danger
- Logs are read by more people than the database: collaborators, suppliers of the log service, whoever has the pipeline. They are copied, and kept for years.
- A token in a log is valid until it expires: whoever reads it is that user, without a password and without a second factor.
- An answer with the stack, the text of the query, the paths or the versions tells what to try next. Different messages for “user unknown” and “wrong password” tell who is registered.
- Debug pages (Django, Laravel, Werkzeug, Whoops) show variables of the environment; that of Werkzeug can also run code.
- A secret in a URL ends up in the history, in the logs of every proxy, in `Referer`.
- Severity: high for credentials that are still valid; critical if the log is public, such as that of a pipeline of an open project. Medium for a stack in the answer. A secret that has been written must be changed: deleting the line is not enough.

## How to recognise it in the code
kind: signs
when: console.log(req, console.log(process.env, log.debug, logger.info, printStackTrace, err.stack, traceback.format_exc, e.getMessage(), ex.ToString(), ex.StackTrace, error.message, DEBUG = True, app.debug, debug=True, UseDeveloperExceptionPage, EnableSensitiveDataLogging, include-stacktrace, display_errors, var_dump, print_r, %+v, dbg!, #[derive(Debug), printenv, set -x, ?token=, access_token=
- Whole objects in a log: the request, the headers, the body, the configuration, `process.env`, the user, the answer of another service.
- Errors of an HTTP client logged as they are: that of axios contains the request, with `Authorization` in it.
- `res.status(500).send(err.message)` or `str(e)` in the answer: the message of a database gives names of tables, of machines, sometimes values.
- Debug switched on by a default: `DEBUG = os.environ.get("DEBUG", True)`; “development” supposed when the variable is missing.
- Classes with a secret inside and an automatic text form: records, data classes, `#[derive(Debug)]`, `@dataclass`, `%+v`.
- Secrets on the command line (`--password=…`): all the users of the machine read them in the list of the processes. `set -x` in a script, `echo $TOKEN` in a pipeline.
- Tokens in the query string: links, `EventSource`, WebSocket, downloads.
- Error trackers and traces that take the body of the request, the headers, the local variables, the text of the queries with their values.
- Log of the wire switched on: `log_statement = all`, `org.apache.http.wire`, `GODEBUG`, `HTTPClient` with `set_debug_output`.

## The safe way
kind: safe
when: redact, mask, sanitize, SecretStr, SensitiveParameter, filter_parameters, error handler, problem details, exception handler, sentry, before_send, log level, toString, repr
- To the client: a short text that is always the same for that kind of error, a code, and the identifier of the request. In the log: everything needed, with that identifier. Fields fit for it: `type`, `title`, `status`, `detail` of RFC 9457.
- One single place for errors, at the outer edge, that knows which errors may be shown (those of your own classes, written for the user) and turns every other one into a 500.
- Choose the fields to log; do not take away the dangerous ones from a whole object. Masking by name in the library of the logs is the second wall: it does not see a secret inside a text or under another name.
- A secret has a type of its own, which prints as `***` and gives its value only to who asks for it with an explicit method.
- Debug off unless somebody switches it on; the program refuses to start in production with debug on.
- Secrets to other processes by standard input, file with narrow rights, or environment; not as arguments.
- Tokens in the header or in a cookie. If an address is unavoidable: a ticket for one use, valid for one minute.

### for: javascript, typescript
```js
const log = pino({ redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'] });
```
Error of axios: log `err.code`, `err.response?.status` and the address without the query. Express shows the stack unless `NODE_ENV` is `production`: write the handler with four arguments. A Next.js server action hides messages only in the production build.

### for: python
pydantic `SecretStr`; `field(repr=False)` in a dataclass. Django: `DEBUG` false by default, `@sensitive_variables`, `@sensitive_post_parameters`. Sentry: `include_local_variables=False`, or clean in `before_send`. Never `app.run(debug=True)` on an address that others reach.

### for: java, kotlin, scala, groovy
Spring Boot: `server.error.include-stacktrace=never` and `include-message=never`; `/actuator/env`, `/actuator/heapdump` and `/actuator/loggers` closed. A `record` or a `data class` with a secret needs its own `toString`; Lombok `@ToString.Exclude`. `log.error("payment failed", e)`, not `e.printStackTrace()`.

### for: csharp, fsharp, vbnet
`UseExceptionHandler` with `AddProblemDetails`; the page for developers only inside `IsDevelopment()`. `EnableSensitiveDataLogging` in EF Core only in tests. A `record` prints all its properties: override `PrintMembers`, or keep the secret in a class of its own.

### for: go
A type `Secret string` with `String()`, `GoString()` and `LogValue()` (slog) that give `***`; `MarshalJSON` too. `http.Error(w, err.Error(), 500)` sends the inside out: write the text, log the error.

### for: rust
`secrecy::SecretString`, or a `Debug` written by hand. In axum and actix, `IntoResponse` for the error type gives a fixed text for the internal variants.

### for: php
`display_errors=Off`, `log_errors=On`, `zend.exception_ignore_args=On`; `#[\SensitiveParameter]` on the parameters (8.2+). Laravel: `APP_DEBUG=false`, and `dontFlash` for the fields.

### for: ruby
`config.filter_parameters += [:token, :secret, :otp]`: it filters the parameters of the request, not what you write in the log. `config.consider_all_requests_local = false` in production.

### for: shell, powershell, yaml, dockerfile, terraform
No `set -x` around a secret; `curl --config -` or `-H @file` instead of a header on the line. GitHub Actions masks only the values it knows: `::add-mask::` for those calculated. In an image a secret in `ARG` or `ENV` stays in the layers: `RUN --mount=type=secret`. In Terraform `sensitive = true` hides it on the screen, not in the state.

## How to prove it
kind: check
- Marker: use `S3CRET-marker-42` as password, token and key in a run of the tests, with the level at debug, then search for it in logs, answers, traces and files. Zero results. The same with its base64 and URL-encoded form.
- Cause errors on purpose: malformed JSON, identifier of the wrong type, database switched off, file too large. The answers have the same form, with no path, table, version or stack.
- Sign-in with an unknown name and with a known one: same text, same status, similar time.
- Start the program with the configuration of production and without variables: debug is off.
- Where a secret has already come out: change it first, then clean up.

## What looks like it and is not
kind: not
- Identifiers, first characters of a hash, last four digits: made to be shown.
- Public keys, `client_id`, publishable keys of a payment service: they are not secret.
- A detailed message for a mistake of the user (“the date is in the past”): it is useful, and says nothing of the inside.
- A stack in the log on the server: that is its place, if the values of the parameters are not in it.
