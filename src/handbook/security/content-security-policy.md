---
title: Content Security Policy
about: Writing a policy that really stops foreign scripts: nonce, hashes, strict-dynamic, the holes of lists of domains, Trusted Types, switching it on without breaking.
group: browser
cwe: 1021, 79, 693
owasp: A02:2025
checked: 2026-12
---
The policy is the wall behind escaping: when a piece of HTML gets through, the browser refuses to run it. Most policies in use stop
nothing, because they contain `unsafe-inline` or a domain from which anybody can load a script.

## What goes wrong
kind: danger
- Without a policy a single forgotten escape is full access to the page. With a policy that does not hold it is the same, plus the belief of being covered.
- `script-src 'self' 'unsafe-inline'`: every `<script>` that was injected runs. The browser ignores `unsafe-inline` only if a nonce or a hash is there too.
- Lists of domains: `cdn.jsdelivr.net`, `unpkg.com`, `*.googleapis.com`, `*.cloudfront.net` host files of anybody, or answers with a function chosen in the address (JSONP). `'self'` as well, if the site serves files sent by the users.
- Without `base-uri` an injected `<base>` moves all the relative scripts to another host. Without `form-action` a form sends what is typed elsewhere.
- Severity: a missing or weak policy is low or medium by itself. It raises the severity of an existing cross-site scripting, it does not replace the repair.

## How to recognise it in the code
kind: signs
when: Content-Security-Policy, contentSecurityPolicy, script-src, default-src, unsafe-inline, unsafe-eval, strict-dynamic, nonce, frame-ancestors, report-uri, report-to, helmet, SECURE_CSP, CSP_, http-equiv, trusted-types, require-trusted-types-for, <script>, dangerouslySetInnerHTML
- `unsafe-inline` or `unsafe-eval` in `script-src`, or in `default-src` when `script-src` is missing; `https:`, `*`, `data:`, `blob:` as sources of scripts.
- A nonce that is a constant, is made at build time, or is kept in a cache or in a CDN together with the page: the same for everybody, so known to everybody.
- The policy given with `<meta>`: `frame-ancestors`, `report-uri` and `sandbox` are ignored there, and what comes before the tag is not covered.
- Two headers, one of the application and one of the proxy: both apply, the narrower wins, and somebody will “repair” it by widening one.
- `Content-Security-Policy-Report-Only` left there for years.
- `helmet({ contentSecurityPolicy: false })`, or a policy switched off “because the page did not load”.
- Handlers written in the HTML (`onclick="…"`), `javascript:` links, `eval` in the bundle: what will break with a true policy.

## The safe way
kind: safe
when: nonce, sha256, strict-dynamic, script-src, helmet, header, middleware, inline, trusted types, report, base-uri, form-action
- A policy with a nonce, for pages made by the server:
```
default-src 'self'; script-src 'nonce-{RANDOM}' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; connect-src 'self'
```
- The nonce: at least 128 random bits, new at each answer, on every `<script>` that you wrote. Never add it with a replacement on the finished HTML: it would also go on the injected ones.
- `'strict-dynamic'`: what a trusted script loads is trusted too, and lists of domains are ignored. It serves for bundles in pieces and tag managers.
- Static pages, the same for all: the hash of each inline script (`'sha256-…'`) in place of the nonce, or no inline script and `script-src 'self'`.
- `base-uri`, `form-action`, `frame-ancestors` do not take the value of `default-src`: write them always.
- `style-src`: `unsafe-inline` is a smaller risk, and many libraries need it. Leave it if necessary, and say so.
- `connect-src` limits where data can be sent: list the services in use.
- `require-trusted-types-for 'script'` makes `innerHTML = text` an error unless the value comes from a declared policy. Current versions of all browsers have it since 2026; the others ignore it.
- Order: first `Report-Only` with `report-to`, a few weeks of reading, repair of what breaks, then the true header. Many reports come from extensions of the browser: discard them.

### for: javascript, typescript
```js
app.use((req, res, next) => { res.locals.nonce = randomBytes(16).toString('base64'); next(); });
app.use(helmet({ contentSecurityPolicy: { directives: {
  scriptSrc: ["'strict-dynamic'", (req, res) => `'nonce-${res.locals.nonce}'`], baseUri: ["'none'"], objectSrc: ["'none'"], frameAncestors: ["'none'"],
} } }));
```
helmet starts from its own defaults and adds yours: `useDefaults: false` to write all of it. Next.js: the nonce is made in `proxy` (before 16 `middleware`) and passed in a header; it makes the pages dynamic, so for static ones use hashes. Vite: `html.cspNonce`. In development the tools need `unsafe-eval` or a WebSocket: only there.

### for: python
Django 6.0+: `ContentSecurityPolicyMiddleware`, `SECURE_CSP = {"script-src": [CSP.NONCE, CSP.STRICT_DYNAMIC], "base-uri": [CSP.NONE]}` and `{{ csp_nonce }}` with its context processor; before, the package `django-csp`. Flask: `flask-talisman`, or an `after_request` with a nonce kept in `g`.

### for: java, kotlin, scala, groovy
Spring Security does not set a policy by itself: `http.headers(h -> h.contentSecurityPolicy(c -> c.policyDirectives("…")))`. For the nonce a filter that creates it, puts it in the request and writes the header before the page is rendered.

### for: csharp, fsharp, vbnet
Nothing in ASP.NET Core: the package `NetEscapades.AspNetCore.SecurityHeaders` with `AddNonce()`, or a middleware of a few lines. Blazor Server and WebAssembly have needs of their own (`'wasm-unsafe-eval'`).

### for: go
Make the nonce in a middleware with `crypto/rand`, set the header, pass it to `html/template`: `<script nonce="{{.Nonce}}">`.

### for: php
Laravel: `Vite::useCspNonce()` in a middleware puts it on the tags of `@vite`; the header is written by you with `Vite::cspNonce()`. Symfony: NelmioSecurityBundle with `csp_nonce('script')`.

### for: ruby
Rails: `config/initializers/content_security_policy.rb`, with `content_security_policy_nonce_generator = ->(request) { SecureRandom.base64(16) }` and `content_security_policy_nonce_directives = %w[script-src]`; `javascript_tag nonce: true`. A generator with the identifier of the session gives the same nonce for the whole session.

## How to prove it
kind: check
when: test, security, csp, header, nonce, browser
- In a real browser (Playwright): add in a test page `<script>window.hit = 1</script>` without a nonce and `<img src=x onerror="window.hit = 1">`; `window.hit` stays undefined and the event `securitypolicyviolation` arrives.
- Two requests for the same page: two different nonces, also behind the CDN.
- All the pages of the application visited with the policy on, listening for errors in the console: sign-in, payment, maps, video, editor, administration.
- Error pages and redirects as well: they often come out of the proxy, without a policy.
- A test on the text of the header: no `unsafe-inline`, no `unsafe-eval`, no `*` in the sources of scripts, `base-uri` and `object-src` present.
- Read the header as it arrives from production, not from the settings: proxies add and remove.

## What looks like it and is not
kind: not
- `unsafe-inline` next to a nonce or a hash: it is for old browsers, the others ignore it. The same for `https:` next to `strict-dynamic`.
- An API that only gives JSON: `default-src 'none'; frame-ancestors 'none'` is enough, and its absence is a detail.
- `unsafe-inline` in `style-src` alone: a low point.
- Reports of violation from addresses `chrome-extension:` or `moz-extension:`.
