---
title: Cross-site request forgery
about: Another site that makes the browser of a signed-in user send a request to yours. Tokens, SameSite, Origin and Sec-Fetch-Site, framework by framework.
group: browser
cwe: 352
owasp: A01:2025
checked: 2026-12
---
The browser adds the cookies by itself, whoever wrote the page that starts the request. The server sees a good session and cannot tell a
click of the user from a form sent by another site, unless it looks for a sign that only its own pages can give.

## What goes wrong
kind: danger
- A page of others changes the mail or the password, orders, transfers, invites an administrator, deletes, in the name of who is signed in. It does not read the answer: it does not need to.
- Sign-in as well: with a forged sign-in the person works in the account of the attacker and leaves data there. The same with the connection of an external account without `state`.
- It concerns credentials that the browser sends by itself: cookies, HTTP Basic, client certificates, access by network position (a service on `localhost` or in the office without a password). With a token put in a header by a script it does not apply.
- Severity: high for credentials, money, rights; medium for the rest that writes; none for what only reads.

## How to recognise it in the code
kind: signs
when: csrf, csrf_exempt, csrf().disable, csrf.disable, AbstractHttpConfigurer::disable, IgnoreAntiforgeryToken, ValidateAntiForgeryToken, DisableAntiforgery, protect_from_forgery, skip_forgery_protection, verify_authenticity_token, VerifyCsrfToken, PreventRequestForgery, validateCsrfTokens, SameSite, sameSite, set_cookie, Set-Cookie, credentials: 'include', withCredentials, express-session, cookie-session, method_override, text/plain
- A session in a cookie, and nothing in the project that looks at a token, at `Origin` or at `Sec-Fetch-Site`.
- The protection switched off for everything because one webhook or one mobile client did not pass.
- `GET` that writes: `/logout`, `/delete?id=`, `/unsubscribe`, `/approve`. Many protections, `SameSite=Lax` too, let `GET` through.
- Cookies with `SameSite=None`, or without the attribute: only browsers of the Chromium family treat a missing one as `Lax`, and with an exception for the first two minutes.
- An API that believes itself safe because “it takes JSON”, but also reads a body with `text/plain` or without a type: a form can send it.
- A token compared only if it is there: `if (token && token !== expected)`.
- A token in a cookie compared with itself in a parameter, without a tie to the session: another subdomain can write both.
- Method overriding (`_method`, `X-HTTP-Method-Override`) that turns a `POST` into something not checked.

## The safe way
kind: safe
when: csrf, token, SameSite, Origin, Sec-Fetch-Site, __Host-, antiforgery, session, cookie, form, double submit
- `GET` and `HEAD` never change anything.
- Use the protection of the framework, active on everything, and switch it off by name only for what does not use cookies: webhooks with a signature, API with a token in the header.
- Session cookie `Secure; HttpOnly; SameSite=Lax; Path=/` with the prefix `__Host-`. `Strict` for the administration. `SameSite` is a second wall: it counts by site, so a subdomain of others is inside, and it does not cover `GET`.
- Without a framework: on every method that writes, accept if `Sec-Fetch-Site` is `same-origin` (or `none`, for what the user starts); if the header is missing, compare `Origin` with your own list; if both are missing, it is not a browser of today: ask for a token, or let it pass only if no cookie is there. All browsers have sent `Sec-Fetch-Site` since 2023, but only over HTTPS and `localhost`.
- A token made at random, tied to the session, sent in a hidden field or in a header, compared in constant time, refused when it is missing.
- For an API used by your own page: a required header of your own (`X-Requested-With`) or `Content-Type: application/json` checked on the server, with CORS closed. The browser asks first, and the request does not start.
- Operations that count (mail, password, payments) ask for the password or a second factor again.

### for: javascript, typescript
```js
const own = new Set(['https://shop.example']);
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const site = req.get('sec-fetch-site');
  if (site ? ['same-origin', 'none'].includes(site) : own.has(req.get('origin') ?? '')) return next();
  res.sendStatus(403);
});
```
Express has nothing inside, and `csurf` is abandoned: this, or `csrf-csrf`. Next.js compares `Origin` with the host for Server Actions, not for Route Handlers: there it is up to you. Behind a proxy that changes the host set `serverActions.allowedOrigins`. SvelteKit checks the origin of forms: leave it on.

### for: python
Django: `CsrfViewMiddleware` on, `{% csrf_token %}` in forms, `X-CSRFToken` from scripts, `CSRF_TRUSTED_ORIGINS` with the scheme. Look for `@csrf_exempt`. Django REST Framework asks for it only with `SessionAuthentication`. Flask: `CSRFProtect(app)` of Flask-WTF covers all the views, `FlaskForm` alone covers its own form. FastAPI and Starlette have nothing: if the session is in a cookie, a middleware that on every method that writes looks at `sec-fetch-site`, then at `origin`, and answers 403.

### for: java, kotlin, scala, groovy
Spring Security has it on by default. `csrf(AbstractHttpConfigurer::disable)` is right only if no request is authenticated with a cookie. For a page with scripts `CookieCsrfTokenRepository.withHttpOnlyFalse()` (from version 7 `csrf(CsrfConfigurer::spa)`), and the header `X-XSRF-TOKEN`. One webhook: `ignoringRequestMatchers("/webhooks/payments")`.

### for: csharp, fsharp, vbnet
Razor Pages check by themselves. In MVC add `AutoValidateAntiforgeryTokenAttribute` to the global filters: `[ValidateAntiForgeryToken]` action by action is forgotten. Minimal APIs: `AddAntiforgery()` and `UseAntiforgery()` (.NET 8+) check endpoints that take a form; an endpoint with a JSON body and a cookie is not covered.

### for: go
```go
protect := http.NewCrossOriginProtection()          // Go 1.25+
_ = protect.AddTrustedOrigin("https://admin.shop.example")
srv := &http.Server{Addr: ":8080", Handler: protect.Handler(mux)}
```
It looks at `Sec-Fetch-Site` and `Origin`, without tokens, and lets `GET`, `HEAD`, `OPTIONS` through. Before 1.25: `gorilla/csrf`, or the same comparison written by hand.

### for: php
Laravel: `@csrf` in forms; the group `web` has the middleware (`PreventRequestForgery` from version 13, before `ValidateCsrfToken` or `VerifyCsrfToken`): look at its exceptions. Routes in `api.php` do not have it: right with a token in the header; with the cookie of Sanctum the check comes from `statefulApi()` (`EnsureFrontendRequestsAreStateful`). Symfony: `csrf_protection` in forms, `isCsrfTokenValid` for what you write by hand. Plain PHP: `bin2hex(random_bytes(32))` in the session and `hash_equals`.

### for: ruby
`ActionController::Base` has `protect_from_forgery with: :exception` with the defaults of 5.2 and later; with `:null_session` the request goes on without a session. `ActionController::API` has nothing: if it uses cookies, include `RequestForgeryProtection`. OmniAuth: start with `POST` only.

## How to prove it
kind: check
when: test, security, csrf, form, session, cookie
- For each route that writes, with a good session cookie: without token and with `Origin: https://evil.example`, `Sec-Fetch-Site: cross-site`: 403, and nothing changed in the database. With the token, or from the same origin: it works.
- With an empty token, with one of another session, with `Origin: null`: 403.
- The same body sent as `text/plain` and as a form: refused if the route expects JSON.
- `GET` on every route that writes: 404 or 405.
- The attributes of the session cookie, read from the `Set-Cookie` header of the answer of production, and not from the settings.
- Most clients for tests skip the check (Django `Client()`, `actingAs` in Laravel, MockMvc with `csrf()`): switch it on in these tests (`Client(enforce_csrf_checks=True)`), otherwise they prove nothing.

## What looks like it and is not
kind: not
- API that accept only `Authorization: Bearer`, added by the code of the client.
- Webhooks and calls between servers with a signature: they need the signature, not the token.
- Searches with `POST` that change nothing.
- Leaving the session without a token: a nuisance, low.
- Cross-site scripting passes over every protection of this kind: if there is one, repair that first.
