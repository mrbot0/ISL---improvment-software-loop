---
title: CORS
about: Which other sites may read your answers in the browser of a user: origins reflected, credentials, null, lists that match too much, wrong expectations.
group: browser
cwe: 942, 346
owasp: A02:2025
checked: 2026-12
---
CORS does not protect: it opens. Without any of its headers the browser already forbids other sites to read your answers. Each line of
settings is a permission, usually written in a hurry to make an error in the console go away.

## What goes wrong
kind: danger
- The server repeats in `Access-Control-Allow-Origin` whatever `Origin` arrives, and adds `Access-Control-Allow-Credentials: true`: any site visited by a signed-in user reads their data and the CSRF tokens too.
- `*` without credentials is harmless for public data, not for a service without sign-in that is protected only by the network (localhost, office, cluster): a page opened by somebody inside reads it for the outside.
- `null` in the list: it is the origin of a frame with `sandbox`, that anybody can create.
- A subdomain in the list with cross-site scripting, or left to nobody, has the same powers as your page.
- What CORS does not do: it stops neither `curl` nor servers nor mobile applications, and does not stop simple requests from starting (forms, `GET`): it only hides the answer.
- Severity: high with credentials and private data; medium for internal services without sign-in; low or none for `*` on public data.

## How to recognise it in the code
kind: signs
when: Access-Control-Allow-Origin, Access-Control-Allow-Credentials, cors(, enableCors, origin: true, credentials: true, CORSMiddleware, allow_origins, CORS_ALLOW_ALL_ORIGINS, flask_cors, supports_credentials, @CrossOrigin, allowedOriginPatterns, setAllowedOrigins, WithOrigins, AllowAnyOrigin, SetIsOriginAllowed, AllowOriginFunc, AllowAllOrigins, allowed_origins, rack-cors, $http_origin, req.headers.origin
- `res.setHeader('Access-Control-Allow-Origin', req.headers.origin)`, `$http_origin` in nginx, `HTTP_ORIGIN` in PHP, without a comparison before.
- Options that reflect without saying it: `origin: true` in the package `cors` and in NestJS; `*` together with credentials in Starlette and FastAPI, in flask-cors, in django-cors-headers and in Laravel; `allowedOriginPatterns("*")` in Spring; `SetIsOriginAllowed(_ => true)` in .NET; `AllowOriginFunc` that returns `true` in Go.
- Comparisons on pieces of text: `origin.includes('shop.example')`, `endsWith('shop.example')` (also `evilshop.example`), `startsWith('https://shop.example')`, a regular expression with a dot that was not escaped or without `^` and `$`.
- `http://localhost:3000` in the list of production.
- An answer that changes with the origin and has no `Vary: Origin`: a cache gives to one the permission of another.
- CORS opened to solve a call that could go through the same origin (a proxy of the development server).

## The safe way
kind: safe
when: origin, credentials, preflight, allowlist, Vary, cors, OPTIONS, Set, proxy
- First ask if it is needed: front end and API under the same origin (`/api` on the same host) need no CORS.
- A list of complete origins, scheme and port included, kept in the settings of each environment; exact comparison. For many customers with their own domain, a search in the table of the verified domains.
- Credentials only if the page really uses cookies on another origin. With a token in the header they are not needed.
- Methods and headers: those used. `Access-Control-Max-Age` to have fewer preliminary requests.
- `Vary: Origin` on all the answers of the routes where it varies, on those without the permission too.
- The refusal is the absence of the header. Do not answer 500, do not answer with the first origin of the list.
- Permissions, sign-in and protection from forged requests remain necessary: CORS replaces none of them.
- Internal services: sign-in also inside, and a check of the `Host` header against the names expected.

### for: javascript, typescript
```js
const ALLOWED = new Set(process.env.CORS_ORIGINS.split(','));
app.use('/api', cors({ origin: (o, cb) => cb(null, !!o && ALLOWED.has(o)), credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] }));
```
A list also works: `origin: ['https://app.example']`. `cors()` without options gives `*`. In Next.js do not write the headers by hand in every route: one function with the list.

### for: python
```python
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True, allow_methods=["GET", "POST"], allow_headers=["content-type"])
```
With `["*"]` and `allow_credentials=True` Starlette answers with the origin of the caller when there are cookies. `allow_origin_regex` must cover the whole origin and have its dots escaped. Django: `CORS_ALLOWED_ORIGINS`, and `CorsMiddleware` before `CommonMiddleware`. Flask: `CORS(app, origins=[…], supports_credentials=True)`; without `origins` it is `*`.

### for: java, kotlin, scala, groovy
```java
var c = new CorsConfiguration();
c.setAllowedOrigins(List.of("https://app.example")); c.setAllowedMethods(List.of("GET", "POST")); c.setAllowCredentials(true);
```
`allowedOrigins("*")` with credentials raises an error, and people then write `allowedOriginPatterns("*")`, which reflects. `@CrossOrigin` without parameters opens to all. With Spring Security `http.cors(withDefaults())` is needed, otherwise the preliminary request gets 401.

### for: csharp, fsharp, vbnet
```csharp
builder.Services.AddCors(o => o.AddPolicy("app", p => p.WithOrigins("https://app.example").WithMethods("GET", "POST").WithHeaders("content-type").AllowCredentials()));
```
`app.UseCors("app")` after `UseRouting` and before `UseAuthorization`. In `WithOrigins` no final slash: with it the comparison always fails.

### for: go
```go
c := cors.New(cors.Options{AllowedOrigins: []string{"https://app.example"}, AllowCredentials: true})   // github.com/rs/cors
http.ListenAndServe(":8080", c.Handler(mux))
```
Written by hand: a `map[string]bool` with the origins, `w.Header().Add("Vary", "Origin")` always, and the headers before the answer.

### for: php
Laravel: `config/cors.php` with `allowed_origins` from the settings and `supports_credentials` true only if needed; `allowed_origins_patterns` with `#^…$#` and escaped dots. Plain PHP: `in_array($_SERVER['HTTP_ORIGIN'] ?? '', $allowed, true)`.

### for: ruby
```ruby
allow { origins ENV.fetch("CORS_ORIGINS").split(","); resource "/api/*", headers: :any, methods: %i[get post], credentials: true }
```
rack-cors goes at the top (`insert_before 0`). A regular expression among the origins needs `\A` and `\z`.

### for: terraform, yaml
Look also at the settings of storage buckets, API gateways and ingress: `allowed_origins = ["*"]` with `Authorization` among the headers, `nginx.ingress.kubernetes.io/enable-cors` that opens to all unless the origins are set.

## How to prove it
kind: check
when: test, security, cors, origin, preflight, OPTIONS
- A table of origins in the test: the right one is allowed; `https://evil.example`, `null`, `https://app.example.evil.example`, `https://evilapp.example`, `http://app.example`, another port get no `Access-Control-Allow-Origin`.
- Both with `OPTIONS` (with `Access-Control-Request-Method`) and with the true request, and on an answer of error as well.
- There is never `*` or a reflected origin together with `Allow-Credentials: true`.
- `Vary: Origin` present; behind a CDN ask twice with two origins and compare.
- Read the settings of each environment: the list of production has no local addresses.
- After the repair try the true page in the browser: the names of the origins forgotten come out at once.

## What looks like it and is not
kind: not
- `*` without credentials on public data, fonts, images, documentation: that is what it is for.
- The absence of any CORS header: it is the closed state, not a fault.
- `*` in a development server that listens only on the machine and has nothing private.
- An API with `*` that accepts only a token in the header: other sites do not have the token. Low point: a list all the same if the clients are known.
