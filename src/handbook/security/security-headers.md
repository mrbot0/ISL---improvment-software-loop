---
title: Security headers and clickjacking
about: The headers worth sending today with their values, those to remove, pages shown inside the pages of others, and why headers get lost on the way.
group: browser
cwe: 1021, 693, 319, 525
owasp: A02:2025
checked: 2026-12
---
Few lines of settings, written once, that close whole families of attacks in the browser. The faults are three: they are missing, they
have a value that does nothing, or they are set and do not arrive, because a proxy or an error page answers in their place.

## What goes wrong
kind: danger
- Clickjacking: your page, with the session of the user, is loaded in an invisible frame over a game. The click meant for the game confirms a payment or gives a permission.
- Without HSTS the first visit over `http://` can be read and changed by who is on the same network, cookies without `Secure` included.
- Without `nosniff` a file sent by a user as text can be taken for a script or a style.
- Without `Cache-Control: no-store` a private page stays on the disk and in the back button of a shared computer, or in a cache in between.
- An address with a token inside goes to other sites in the `Referer`.
- Severity: clickjacking on an action that counts is medium, rarely high. A missing header alone is low: do not present ten missing headers as ten serious faults.

## How to recognise it in the code
kind: signs
when: helmet, X-Frame-Options, frame-ancestors, frameOptions, ALLOW-FROM, xframe_options_exempt, X_FRAME_OPTIONS, Strict-Transport-Security, SECURE_HSTS_SECONDS, UseHsts, force_ssl, X-Content-Type-Options, nosniff, Referrer-Policy, Permissions-Policy, X-XSS-Protection, Cross-Origin-Opener-Policy, Cache-Control, no-store, add_header, X-Powered-By, headers().disable, iframe
- No place in the project, nor in the settings of the proxy or of the hosting, that sets headers.
- `X-Frame-Options: ALLOW-FROM …`: browsers ignore it, so nothing is set. Two different values, one of the application and one of the proxy: current browsers then refuse every frame, also the ones meant to work.
- `frameOptions().disable()` for everything, put there to open one console or one widget.
- nginx: an `add_header` inside a `location` cancels all those of the outer level; without `always` they are missing on 4xx and 5xx answers.
- HSTS with a very short `max-age`, or sent only over `http://`, where it does not count; `preload` written without having thought about it.
- `if (top !== self) top.location = self.location` as the only protection: a frame with `sandbox` switches it off.
- Headers from the past that give a feeling of order: `X-XSS-Protection: 1`, `Expect-CT`, `Public-Key-Pins`, `Feature-Policy`.

## The safe way
kind: safe
when: header, helmet, middleware, nginx, proxy, frame, embed, widget, hsts, cache, referrer
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Start with a day, then a month: a subdomain without HTTPS becomes unreachable, and `preload` takes months to undo.
- `Content-Security-Policy: frame-ancestors 'none'` (or the list of sites that may show the page) and `X-Frame-Options: DENY` for old browsers. Pages meant to be shown elsewhere have an address of their own, without actions that count.
- `X-Content-Type-Options: nosniff` on everything, with the right `Content-Type`.
- `Referrer-Policy: strict-origin-when-cross-origin`, `no-referrer` on pages with a token in the address.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`: only what is not used.
- `Cross-Origin-Opener-Policy: same-origin` (`same-origin-allow-popups` if the sign-in or the payment uses a window), `Cross-Origin-Resource-Policy: same-origin` for private data. `Cross-Origin-Embedder-Policy` only if `SharedArrayBuffer` is needed: it blocks resources of others.
- `Cache-Control: no-store` on pages and answers with personal data; `Clear-Site-Data: "cache", "storage"` when the session ends.
- To remove: `Expect-CT`, `Public-Key-Pins`, `Feature-Policy`, `X-Powered-By`, `Server` with the version. `X-XSS-Protection: 0` or nothing.
- One place that sets them, as far outside as possible, so that errors, redirects and static files have them too.
- `SameSite=Lax` cookies are not sent inside the frame of another site: a second wall against clickjacking.

### for: javascript, typescript
```js
app.use(helmet({ frameguard: { action: 'deny' }, hsts: { maxAge: 31536000, includeSubDomains: true } }));
```
`helmet()` before the routes and before `express.static`; it sends `Referrer-Policy: no-referrer` and `SAMEORIGIN` by default. Next.js: `headers()` in `next.config`, with `source: '/(.*)'` (`'/:path*'` works as well). An application of static files only: the headers are set by the hosting (`_headers`, `vercel.json`, CloudFront), not in the code.

### for: python
Django: `SecurityMiddleware` first in the list, `SECURE_HSTS_SECONDS`, `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_SSL_REDIRECT`; `X_FRAME_OPTIONS` is `DENY` since 3.0. `python manage.py check --deploy` says what is missing. For one page to be embedded `@xframe_options_exempt` together with a `frame-ancestors` that says for whom. Flask: `flask-talisman`, or an `after_request`; FastAPI: a middleware.

### for: java, kotlin, scala, groovy
Spring Security sends by itself `nosniff`, `X-Frame-Options: DENY`, `Cache-Control` and HSTS (on HTTPS requests only). Look for who switched it off for the H2 console: `frameOptions(f -> f.sameOrigin())` with a `securityMatcher` for that path, or no console at all. Paths in `web.ignoring()` get none of them.

### for: csharp, fsharp, vbnet
`app.UseHsts()` (30 days by default: set `MaxAge`) and `UseHttpsRedirection()` out of development. The rest is not there: a middleware before `UseStaticFiles`, or `NetEscapades.AspNetCore.SecurityHeaders`. Kestrel: `AddServerHeader = false`.

### for: go
Nothing is set by itself: a function that wraps the whole `mux`, not the single handlers, and writes the headers before calling the next one.

### for: php
Laravel and Symfony set none of them: a global middleware, or NelmioSecurityBundle. `expose_php = Off`. In Laravel a middleware of the group `web` does not cover `api`.

### for: ruby
Rails sends `X-Frame-Options: SAMEORIGIN`, `nosniff` and `Referrer-Policy`; `config.force_ssl = true` adds HSTS and `Secure` on the cookies. The rest in `config.action_dispatch.default_headers`. Files in `public/` served by nginx do not pass from there.

### for: yaml, shell, terraform
nginx: all the `add_header … always;` in one file, included in every `location` that has one of its own; or `add_header_inherit merge;` (1.29.3+). For CDN and load balancers look for the resource of the headers (`aws_cloudfront_response_headers_policy`) and check that it is attached to every behaviour.

## How to prove it
kind: check
when: test, security, headers, curl, frame, deploy
- `curl -sSI` on production, through the real address: the home page, a page after the sign-in, a file, a 404, a 500, a redirect. The headers are there everywhere, once each.
- In the tests a table path and header expected, with an answer of error among the cases.
- A page of another origin with `<iframe src="…">` towards yours: it stays empty, and the console says why. The widgets that must be shown still are.
- After the sign-out, the back button does not show private data again.
- Windows of sign-in with Google, of payment and of maps after having added COOP and `Permissions-Policy`: they are the first to break.
- Raising HSTS: first the list of all the subdomains, and the certificate of each.

## What looks like it and is not
kind: not
- Headers set by the CDN or by the proxy and absent from the code: look at the real answer before saying that they are missing.
- `X-Frame-Options` missing where `frame-ancestors` is there: it is enough for the browsers of today.
- An API called only by programs: `nosniff` and `no-store` make sense, the rest little.
- `SAMEORIGIN` in place of `DENY`, if the site shows its own pages in a frame.
- The version of the server in a header: a hint, to be removed, not a vulnerability.
