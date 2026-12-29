---
title: Sign-in and authentication
about: Who is calling: routes left without a check, sign-in that tells too much or never says stop, identity taken from the request.
group: identity
cwe: 287, 306, 307, 204, 290, 521, 1390
owasp: A07:2025, API2:2023
checked: 2026-12
---
Most broken sign-ins have a correct password check. The hole is beside it: a route nobody protected, a header that is believed,
an attempt that can be repeated a million times, an account that was closed and still works.

## What goes wrong
kind: danger
- A route without a check gives its function to everybody. It is found by reading the scripts of the page or the API description, not by luck.
- Lists of passwords leaked elsewhere are tried on every public sign-in, one attempt for each account from thousands of addresses. A limit by address alone does not see it.
- If the answer, its status or its time differ when the account does not exist, a stranger learns who the customers are.
- When the service believes a header such as `X-User-Id` or `X-Forwarded-User`, whoever reaches the port without passing the proxy can be anybody.
- Severity: critical for a sensitive route open to all, or an identity chosen by the caller. High for unlimited attempts on an account without a second factor. Medium or low for telling whether an address is registered.

## How to recognise it in the code
kind: signs
when: login(, signin, sign_in, authenticate(, isAuthenticated, checkPassword, password_verify, PasswordSignInAsync, AllowAnonymous, permitAll, web.ignoring, passport.authenticate, UsernamePasswordAuthenticationToken, Auth::attempt, authenticate_user!, skip_before_action, login_required, AllowAny, X-Forwarded-User, X-User-Id, X-Remote-User, BasicAuth, remember_me, FallbackPolicy
- Routes registered before the middleware, or outside the group that has it. Protection by a list of paths: `/admin` is covered, `/admin/`, `/Admin` and `/api/v1/admin` are not.
- Doors beside the main one: WebSocket, GraphQL, gRPC, downloads of files, export, callbacks, health and metrics, the old version of the API, a second port.
- The check only in the page or only in a middleware of the frontend, while the function that reads the data trusts whoever calls it.
- User or tenant read from the body, the query, a plain cookie or a header, instead of from the verified session.
- `if (!user) return …` before the password is computed: the missing account answers in 2 ms, the existing one in 200.
- `SELECT … WHERE user = ? AND password = ?`: the password is stored readable or with a hash without salt.
- Doors of the developers: `if (password === MASTER)`, `if (env !== 'production') next()`, an `admin` created with a fixed password by a seed.
- After a failed check the function writes the answer and goes on: a missing `return`, or `exit` after a redirect.
- Comparison with `==` in PHP, `strcmp` on a value that may be an array.
- The session keeps working after the account is disabled, because `active` is read only at sign-in.

## The safe way
kind: safe
when: login, signin, password, session, middleware, authenticate, rate limit, lockout, credential, username, anonymous
- Closed by default: everything asks for an identity, and the open routes are named one by one in a short list that a test reads.
- Use the sign-in of the framework or of an identity provider. Own code around it, not in its place.
- Same answer and same work in both cases: when the account does not exist verify the password against a fixed hash made with the same parameters.
- Limit by account, by address and in total. Slow down and ask for more proof rather than close the account: a hard lock lets anybody shut out anybody.
- Passwords (NIST SP 800-63B-4, 2025): at least 15 characters if it is the only factor, 8 with a second one; accept at least 64, spaces and paste; no rules on symbols, no forced change every 90 days; refuse those in lists of leaked ones.
- New session identifier at sign-in. Ask for the password or the passkey again before changing password, address, second factor or where money goes.
- Change of address: confirm from the new one, tell the old one.
- Names in one form (Unicode NFKC, small letters where the rule says so) with a unique index on that form.
- Record success and failure with account, address and reason. Never what was typed: people write the password in the field of the name.

### for: javascript, typescript
```js
const user = await users.byEmail(normalise(email));
const good = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, String(password));
if (!user || !good || user.disabledAt) return res.status(401).json({ error: 'wrong address or password' });
```
Express runs in the order of the code: `app.use(requireUser)` before the routers. In Next.js do not rely on `middleware`/`proxy` alone: check again where data is read, in every Server Action and route handler.

### for: python
Django: `authenticate()` already does the same work for a missing user, `login()` renews the session, `LoginRequiredMiddleware` (5.1+) closes everything, with `@login_not_required` for the exceptions. DRF: without `DEFAULT_PERMISSION_CLASSES` every view is open. Flask: `@login_required` goes under `@app.route`, otherwise the route keeps the function without the check. FastAPI: `APIRouter(dependencies=[Depends(current_user)])`.

### for: java, kotlin
Spring Security: named exceptions first, `anyRequest().authenticated()` last; the first rule that matches decides. `web.ignoring()` takes the path out of every protection, headers included: use `permitAll()`. Two filter chains: check which one catches the path, by `securityMatcher` and `@Order`.

### for: csharp
`options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();` closes what has no attribute. `UseAuthentication()` before `UseAuthorization()`. `[AllowAnonymous]` on a controller wins over `[Authorize]` on its methods. `PasswordSignInAsync(…, lockoutOnFailure: true)`, otherwise attempts are not counted.

### for: go
Put the check around the whole mux and give the open paths a mux of their own. After `http.Error(w, …, 401)` there must be a `return`. Keep the user in the context under a key of a private type, and make the function that reads it fail when it is missing.

### for: php
`password_verify`, then `session_regenerate_id(true)`. `exit` after `header('Location: …')`. Laravel: `Auth::attempt(['email' => $e, 'password' => $p, 'active' => 1])`, then `$request->session()->regenerate()`; look in `routes/` for routes outside the group `auth`.

### for: ruby
`before_action :authenticate_user!` in `ApplicationController`; `skip_before_action` always with `only:`. Rails 7.1+: `User.authenticate_by(email:, password:)` takes the same time with and without the account. `reset_session` before writing the user in it.

## How to prove it
kind: check
when: test, login, 401, routes, authentication
- A test that asks the framework for all its routes and calls each one without credentials: every one that is not in the short list of open ones answers 401 or the redirect to the sign-in. A new route forgotten makes it fail.
- Wrong password and unknown account: same status, same body, same headers. Compare the median of 30 calls each: the gap must be far below the cost of the hash.
- The request with `X-User-Id: 1` or `X-Forwarded-User: admin` and no session gets 401.
- After the limit is reached the answer is 429, also when the address changes and the account is the same; the owner can still get in by the way that was foreseen.
- Sign in, disable the account, call again with the same session: refused.
- The session identifier before and after sign-in is different.

## What looks like it and is not
kind: not
- Public pages, the health check that says only “ok”, the document with the public keys.
- A service without its own check behind a gateway or a mesh that authenticates: it holds if nothing else can reach it. Ask for the network rule before closing the point.
- Fixed passwords in fixtures used only by tests. Check that the seed cannot run in production.
- The registration form that says an address is already in use: a choice about convenience, to be noted as low.
