---
title: Failing open
about: What happens to a check when something goes wrong: errors taken for a yes, answers half written, details shown to the caller.
group: logic
cwe: 636, 280, 390, 391, 703, 754, 755, 209
owasp: A10:2025
checked: 2026-12
---
A check has three results: yes, no, and “I could not tell”. The third is never tried, and is often written as a yes: a `catch`
that goes on, a value by default, a service of permissions that does not answer.

## What goes wrong
kind: danger
- Who can cause the error passes the check: a strange character, a field too long, a missing one, a request that makes the service of permissions slow.
- An operation half done: money taken and nothing delivered, or a user created without the limits that the second step was to add.
- The error tells the caller names of tables, paths, versions, pieces of queries, sometimes a secret.
- An exception that nobody expects ends the process: one request stops the service for all.
- Severity: like that of the check that is skipped. Critical if the error can be caused at will and opens access; medium for details shown; low for a missing message in the log.

## How to recognise it in the code
kind: signs
when: except Exception, except:, rescue nil, rescue true, catch (Exception, catch (Throwable, catch { return true, catch (e) { return true, catch (err) { return true, recover(), .catch(() => true, unwrap_or(true, getOrDefault(true, allowed = true, isAuthorized, isAllowed, hasPermission, is_allowed, has_permission, @PreAuthorize, printStackTrace, err.stack, e.stack, traceback.format_exc, on error resume next
- `catch (e) { return true }`, `except: pass` around a check; `finally { return … }`, which throws the error away.
- The variable starts at the generous value: `let allowed = true;` and the refusal is written only in one branch.
- Missing configuration read as permission: `if (policy && !policy.allows(user)) deny()`, `role ?? 'admin'`, empty list of limits taken as “no limits”.
- An asynchronous function without `await`: `if (isAllowed(user))` is always true, because a promise is an object.
- Functions with three results treated as two: `EVP_VerifyFinal` returns -1 for an error, `preg_match` returns `false`, `strpos` 0 or `false`, `compare` a number.
- The error answer written and the function that goes on. In Go `if err != nil { log.Println(err) }` without `return`.
- A `switch` on role or state without a refusal in the last branch.
- A security annotation that nobody reads: switched off in the configuration, on a private method, on a call from the same class.
- `res.status(500).send(err.stack)`, pages of the framework for development, `include-stacktrace=always`.

## The safe way
kind: safe
when: catch, error, exception, default, deny, fallback, timeout, transaction, permission, policy, stack trace
- Start from no: `allowed = false`, and one single line that makes it true. A check that throws is a refusal.
- Separate “refused” (403) from “I could not tell” (503): both stop the operation, only the second raises an alarm.
- Decide for each dependency, in writing, what happens when it is missing. Permissions, signature, payment, sanctions, limits on passwords: closed. Suggestions, statistics, advertising: open.
- Do not put a `try` around each line. One handler at the edge (request, job, message) that undoes, logs with an identifier, and answers with a general text and that identifier.
- Effects that belong together in one transaction; where it is not possible, a state “under way” and a job that finishes or undoes.
- Give back what was taken also on the road of the error: locks, connections, places reserved, temporary files.
- Missing or malformed configuration of security: the program does not start.
- An expected error is handled by its type. The unknown one goes up: do not turn it into an empty list, a zero or a yes.

### for: javascript, typescript
```js
let decision; try { decision = await policy.check(user, action, thing); } catch (e) { log.error({ e }, 'policy'); throw new Unavailable(); }
if (decision !== 'allow') throw new Forbidden();
```
Rules of typescript-eslint: `no-misused-promises` finds the promise inside an `if`, `no-floating-promises` the forgotten one. Express 4 does not catch the error of an `async` route, 5 does. The handler of errors has four parameters and goes last.

### for: python
`except PolicyError: raise` and no `except Exception: return True`. `assert user.is_admin` disappears with `python -O`: use an `if` with `raise PermissionDenied`. In a decorator the call to the function stays outside the `try`. `DEBUG = False`, `ALLOWED_HOSTS` filled in.

### for: java, kotlin
Spring: `@PreAuthorize` does nothing without `@EnableMethodSecurity`, on private methods, or on a call inside the same object. An `AuthorizationManager` that has no opinion must deny. In the settings of the error page `include-stacktrace` and `include-message` stay at `never`. In Kotlin `runCatching { check() }.getOrDefault(true)` is the fault, also because it catches the cancellation.

### for: csharp
A handler of authorisation that catches and calls `context.Succeed` is the fault: no call means no. `async void` loses the error: `async Task`. `UseDeveloperExceptionPage` only in development, `UseExceptionHandler` elsewhere.

### for: go
Return `(bool, error)` and look at the error first: `ok, err := can(ctx, u, a); if err != nil { return err }; if !ok { return ErrForbidden }`. `return` after every `http.Error`. `errcheck` in the linter. The value zero of a type of roles must be “none”, not “admin”.

### for: php
`if (preg_match($re, $v) !== 1) refuse`. `in_array($role, $allowed, true)`: without `true` the comparison is loose. `display_errors=0`, `log_errors=1`. `@function()` hides the failure: look at the result.

### for: ruby
`rescue => e; true` and `… rescue true` are the fault. `rescue_from` in `ApplicationController` for refusals and for errors, with different answers. In Pundit `after_action :verify_authorized` makes noise when the check was forgotten.

## How to prove it
kind: check
when: test, error, exception, timeout, mock
- For each check three tests: yes, no, broken. The third replaces the dependency with one that throws, one that never answers, one that answers with nonsense. The operation does not happen, and the row in the database is not there.
- Take away the configuration of security: the program does not start.
- Send what makes parsers fail: empty body, wrong type, a byte that is not UTF-8, a number of 400 digits, a date that does not exist. Refused with 400, and the check is not skipped.
- Make the second step fail: the first is undone, or remains as “under way” and the job takes care of it.
- The body of a 500 has no path, no SQL, no name of a class; the log has them all, with the same identifier.
- Break one request in a hundred while the others go on: the process is still alive, and connections in use go back to the number of before.

## What looks like it and is not
kind: not
- An empty `catch` around closing a file, deleting something that may not be there, a measure sent to the monitoring. A comment is enough.
- Opening on failure when it is a choice that is written and seen: reading a page of the shop when the counter of the limits does not answer.
- Detailed errors in the environment of development.
