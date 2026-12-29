---
title: The inventory of an API
about: Which addresses exist and who may call them, old versions left on, answers of other services taken as true, and the ten risks of OWASP for APIs.
group: access
cwe: 1059, 489, 912, 1395, 20, 319
owasp: API9:2023, API10:2023, API8:2023, A02:2025, A06:2025
checked: 2026-12
---
What nobody remembers nobody protects: version 1 kept for one customer, the address for the tests, the server of trial with real data. And on the
other side there are the services we call, whose answers enter without a check because “they are partners”.

## What goes wrong
kind: danger
- The repair is made in `/v2`, and `/v1` still answers with the fault. Whoever attacks tries the old numbers first.
- Addresses of the inside reachable from outside: `/internal`, `/debug`, `/metrics`, documentation, consoles, functions made for one migration.
- A test environment with a copy of the real data, without the protections of the real one, found through the public logs of the certificates.
- A supplier that is attacked, or only wrong, sends HTML, an address, a negative amount, a hundred megabytes: a program that trusts its answers as its own data lets them in.
- Severity: that of what the forgotten address allows, often high, because on it there are neither limits nor logs.

## How to recognise it in the code
kind: signs
when: /v1/, /v2/, /api/, /internal, /debug, /admin, swagger, openapi, api-docs, actuator, deprecated, Sunset, app.use(, router.get, router.post, @RequestMapping, @GetMapping, @app.route, APIRouter, urlpatterns, MapGet, MapPost, HandleFunc, Route::, resources :, fetch(, axios, requests.get, HttpClient, RestTemplate, WebClient, http.Get, curl_exec, followRedirects, api_key
- Two folders or prefixes of versions, with different middleware: compare them line by line.
- Routes registered outside the group that has the authentication: `app.get('/export', …)` above `app.use(requireUser)`.
- Routes that start with `test`, `tmp`, `old`, `migrate`, `seed`, `health` and do more than say “I am alive”.
- Automatic registration: a controller for every model, `resources :orders` without `only:`, `ModelViewSet` when only reading was needed, Spring Data REST that exposes the repositories.
- An old host still in the configuration of the proxy, of DNS, of the mobile app.
- The answer of another service used directly: `data.items.map`, `redirect(resp.url)`, HTML shown, values written in the database or joined to a query.
- Calls to others without a time limit, without a maximum size, with redirects followed as they come, over `http://`, or with the check of the certificate off.

## The safe way
kind: safe
when: openapi, api version, deprecate, sunset, gateway, circuit breaker, endpoint, partner, third-party api, integration, AbortSignal.timeout, RestClient, HttpClient, fetch(
- One list made by the program, not by hand: the routes registered are written in a file of the repository, with method, path, who may call, version. The pipeline makes it again and stops if it differs.
- Refusal as the default: the authentication is applied to everything, and what is public is declared one by one.
- Old and new version pass through the same service and the same checks: a version changes the form, not the rules.
- An end for each version: a date, the headers `Deprecation` and `Sunset`, a count of who still uses it, then 410. While it is on, it receives the repairs.
- Functions of the inside listen on another port or another network, and have an identity all the same.
- Test environments without real data, closed behind a sign-in, with keys of their own.
- Documentation and consoles off in production, or behind a sign-in: this is order, not protection.
- Answers of others: scheme with the necessary fields, limits on sizes and numbers, a time limit, a maximum size, only `https`, redirects off or only towards the same host. What comes back is treated as the input of a user: escaped when shown, given as a parameter in queries.
- For each supplier it is written what is sent to it, and what happens when it does not answer.

### for: javascript, typescript
```js
const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
if (!res.ok) throw new Error(`rates: ${res.status}`);
const rates = Rates.parse(await readAtMost(res, 1_000_000)); // scheme with limits, not `as Rates`
```
Express has no list of its routes to be used officially; Fastify has `printRoutes()` and the `onRoute` hook, NestJS the OpenAPI document.

### for: python
FastAPI: `app.routes` and `app.openapi()`; `docs_url=None, redoc_url=None, openapi_url=None` where they are not wanted; the dependency of authentication on the application or on the router. Django: `manage.py show_urls` needs django-extensions; `DEFAULT_PERMISSION_CLASSES` must not remain `AllowAny`, which is the default. `requests.get(url, timeout=(3, 10), allow_redirects=False)`.

### for: java, kotlin, scala, groovy
Spring: `anyRequest().denyAll()` or `authenticated()` as the last rule; `/actuator/mappings` or `RequestMappingHandlerMapping` in a test for the list. `RestClient` and `WebClient` with times for connection and reading. Spring Data REST: `@RepositoryRestResource(exported = false)` as the rule.

### for: csharp, fsharp, vbnet
`FallbackPolicy` that requires a signed-in user; `[AllowAnonymous]` can then be searched for. The list from `EndpointDataSource`. `HttpClient.Timeout`, `MaxResponseContentBufferSize`, `AllowAutoRedirect = false`.

### for: go, php, ruby
Go: `http.DefaultClient` has no time limit; `io.LimitReader` on the body; profiling (`net/http/pprof`) registers itself on the default mux: never serve that one. Laravel: `route:list --json`. Rails: `bin/rails routes`, `resources … only: [:index, :show]`.

## The ten risks for APIs and what to look for
kind: signs
when: API1, API2, API3, API4, API5, API6, API7, API8, API9, API10, BOLA, BFLA, owasp api, endpoint, api audit
- API1 object of others: every `:id` in a path, in a query, in a body. Pages `broken-access-control`, `multi-tenancy`.
- API2 authentication: sign-in, codes, tokens, reset. Pages `authentication`, `json-web-tokens`, `account-recovery-and-second-factor`.
- API3 properties: fields too many in the answer, fields that should not be written. Pages `mass-assignment`, `personal-data`.
- API4 consumption: sizes, pages, costs, attempts. Pages `rate-limits-and-abuse`, `denial-of-service`, `model-costs-and-limits`.
- API5 functions: the address of the administrator called by a user; `GET` protected and `DELETE` not. Page `function-level-access`.
- API6 flows of business: buying all the tickets, creating a thousand accounts, with requests that are each valid. Page `business-logic`.
- API7 addresses given by the client and called by the server. Page `server-side-request-forgery`.
- API8 configuration: CORS, headers, debug, methods, errors. Pages `security-misconfiguration`, `cors`, `security-headers`.
- API9 inventory: versions, hosts, forgotten environments.
- API10 use of other APIs: answers believed, redirects, no limit.

## How to prove it
kind: check
- A test that goes through all the registered routes and calls them without identity: each answers 401 or 403, except those of a list in the test. The new route that somebody forgets makes it fail.
- The same with an ordinary user on the routes of administration, and for each path all the methods.
- The same cases of the current version run against the old ones that are still on.
- From outside, on the environment that is being served: `/docs`, `/openapi.json`, `/actuator`, `/debug/pprof/`, `/metrics`, `/graphql`: expected answers only.
- Replace each supplier with a fake that answers with HTML, half a JSON, a field missing, a huge number, 50 MB, a redirect to `http://127.0.0.1/`, or nothing for a minute: a clean error every time.

## What looks like it and is not
kind: not
- A public health address that says only “ok”.
- Public documentation of an API made for the public.
- Old version kept on by contract, with the same checks and a date: a decision, not an oversight. Ask only that it is written.
- Static files and pages of the interface served without identity: they contain no data.
