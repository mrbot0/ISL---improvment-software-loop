---
title: Security misconfiguration
about: Good programs left open: diagnosis switched on, default passwords, functions for developers in production, permissive CORS, missing headers.
group: platform
cwe: 1188, 489, 215, 548, 942, 209, 1392
owasp: A02:2025, API8:2023
checked: 2026-12
---
Defaults are made so that a program starts at the first attempt. What makes the first hour easy (detailed errors, console,
everything reachable, a known password) is what must not arrive in production, and nothing complains if it does.

## What goes wrong
kind: danger
- A page of errors for developers shows variables, queries, keys; some have a console that runs code.
- Diagnosis left open: a copy of the memory, the environment, the list of the routes, the profiler. In a copy of the memory there are the sessions and the passwords.
- Default accounts on panels, databases, queues, on routers and cameras: they are tried by programs on the whole internet.
- A permissive CORS with credentials lets every site read the data of who is signed in here.
- Files served by mistake: `.git`, `.env`, copies, dumps, source maps.
- Severity: critical for consoles, copies of the memory and default passwords reachable from outside; high for CORS that reflects the origin with credentials; medium for versions and paths shown; low for a missing header without a hole that needs it.

## How to recognise it in the code
kind: signs
when: DEBUG = True, debug=True, app.debug, APP_DEBUG, display_errors, phpinfo, management.endpoints, actuator, h2-console, UseDeveloperExceptionPage, net/http/pprof, web-console, consider_all_requests_local, Access-Control-Allow-Origin, allow_origins, CorsMiddleware, AllowAnyOrigin, SetIsOriginAllowed, autoindex, Options Indexes, add_header, X-Powered-By, server_tokens, changeme, ALLOWED_HOSTS, helmet(, introspection, swagger, 0.0.0.0
- `DEBUG = True`, `app.run(debug=True)`, `APP_DEBUG=true`, `NODE_ENV` not set, also by default when the variable is missing.
- `Access-Control-Allow-Origin` copied from the `Origin` of the request together with `Allow-Credentials: true`; a check with `endsWith('example.com')` or an expression with dots not escaped; `null` accepted.
- `management.endpoints.web.exposure.include=*`, `/metrics`, `/debug`, `/swagger`, `/graphql` with introspection, on the public port.
- Accounts created by the installation: `admin/admin`, `guest/guest`, `minioadmin`, `postgres/postgres`, a key of example in the code.
- Listing of folders; root of the site equal to the root of the project; `sourceMap` in the output for production.
- Listening on `0.0.0.0` for something that serves only this machine; ports of databases and panels published.
- In nginx: `add_header` inside a `location` cancels all those inherited; `location /files { alias /srv/files/; }` without the final slash lets one go up a folder; `$uri` in a redirect.
- A security option turned off to make a test pass, with a comment that says “temporary”.

## The safe way
kind: safe
when: config, production, environment, header, cors, csp, debug, default, port, admin, expose, settings
- The value by default is the one for production. Development asks explicitly for more. The program refuses to start with an example key, with debugging on in production, or without a variable that it needs.
- One configuration for all environments, with differences only in the values, kept under version control, checked when it starts.
- Diagnosis, metrics, panels on another port or address, reachable from inside only, and with a sign-in of their own.
- CORS: a list of whole origins (`https://app.example.com`) compared with equality, credentials only if needed, `Vary: Origin`. Without a need from other sites, no CORS at all: it opens, it does not protect.
- Headers, in one place only: `Content-Security-Policy` (with `frame-ancestors`, `base-uri 'none'`, `object-src 'none'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` for what is not used. `X-XSS-Protection` is no longer of use.
- Serve one folder made by the build and nothing else; refuse names that begin with a dot.
- Take away what is not used: sample routes, modules, methods, old versions, accounts.
- Error: a general text and an identifier outside, everything in the log.
- The list of what is reachable from outside is checked by a program at each release, not once a year.

### for: javascript, typescript
`app.use(helmet())`, `app.disable('x-powered-by')`, `cors({ origin: ['https://app.example.com'], credentials: true })`: `origin: true` reflects anybody. `express.static('public')`, not the root of the project. `NODE_ENV=production` in the image. Next.js: `productionBrowserSourceMaps` off, headers in `next.config`.

### for: python
`python manage.py check --deploy` lists what is missing in Django. `ALLOWED_HOSTS` without `*`, `SECURE_HSTS_SECONDS`, `SECURE_SSL_REDIRECT`. Flask and Werkzeug: `app.run` is not a server for production, and its debugger runs code. FastAPI: `docs_url=None, openapi_url=None` if the description must not be public; Starlette with `allow_origins=["*"]` and credentials reflects the origin.

### for: java, kotlin
`management.endpoints.web.exposure.include=health`, the others on `management.server.port` with a role. `spring.h2.console.enabled=false`, `springdoc.api-docs.enabled=false`. `setAllowedOriginPatterns("*")` with credentials is the open CORS. No `spring-boot-devtools` in the package.

### for: csharp
`if (app.Environment.IsDevelopment())` around `UseDeveloperExceptionPage` and the page of the API; the environment is `Production` when nobody says it. `WithOrigins("https://app.example.com")`, never `SetIsOriginAllowed(_ => true)` with `AllowCredentials`. `AllowedHosts` in the settings.

### for: go
`import _ "net/http/pprof"` puts the profiler on the default mux: serve the site with a mux of its own, and the profiler on `127.0.0.1`. `http.FileServer(http.Dir("."))` lists the folders and serves hidden files. Gin: `GIN_MODE=release`, `SetTrustedProxies`.

### for: php
The root of the web server is `public/`, not the project. `display_errors=0`, `expose_php=0`, no `phpinfo()`. Laravel: `APP_DEBUG=false`, gates of Telescope and Horizon. Symfony: `APP_ENV=prod`, without the profiler. No `install.php`, no `phpMyAdmin` on the public site.

### for: ruby
`config.consider_all_requests_local = false`, `config.force_ssl = true`, `config.hosts` filled in, `web-console` only in the group `development`. The panel of Sidekiq mounted inside `authenticate :user, ->(u) { u.admin? }`.

## How to prove it
kind: check
when: test, header, cors, config, debug
- Start the program with the configuration of production in the pipeline and ask it for: a route that does not exist, one that fails, `/.env`, `/.git/HEAD`, `/actuator/env`, `/debug/pprof/`, `/metrics`. Only 404, no details.
- Send `Origin: https://example.org` to a route with data: no `Access-Control-Allow-Origin` in the answer. The same with `null` and `https://app.example.com.example.org`.
- Read the headers of three answers: a page, a file, an error 404. Those of security are in all.
- Start without the needed variables, and with the example values: it stops and says which.
- From outside the network list the ports that answer: only those that were declared.

## What looks like it and is not
kind: not
- `Access-Control-Allow-Origin: *` without credentials on public data: right.
- Debugging on in the file for development, if production does not read it.
- `0.0.0.0` inside a container: needed; what counts is which port is published.
- The version of the server in a header: to be hidden, but it is not a hole.
- A public description of an API made for third parties.
