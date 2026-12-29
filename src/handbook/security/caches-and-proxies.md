---
title: Caches and proxies
about: Private pages in shared caches, cache poisoning and deception, request smuggling, headers such as X-Forwarded-For and Host believed too much.
group: files
cwe: 444, 524, 525, 348, 345, 644
checked: 2026-12
---
Between the user and the program there are two or three intermediaries, each with its own way of reading a request. The faults are born
where two of them understand differently: what is one address, where a request ends, who wrote a header.

## What goes wrong
kind: danger
- Private data in a shared cache: the answer for one person is given to the next one. It is the most frequent, and takes only a header left out.
- Poisoning: something that is not part of the key of the cache (a header such as `X-Forwarded-Host`, a parameter that is ignored) changes the answer. Who sends it once has the changed page given to everybody.
- Deception: `/account/x.css` is a stylesheet for the CDN, which keeps it, and the account page for the application, which ignores the end of the address.
- Smuggling: proxy and server disagree on where the body ends (`Content-Length` and `Transfer-Encoding` together); the rest becomes the beginning of the request of somebody else.
- Believed headers: a client writes `X-Forwarded-For: 127.0.0.1` and passes the limits of attempts or the list of admitted addresses; writes `X-User-Id` and becomes somebody else; changes `Host` and the mail to reset the password contains their address.
- Severity: critical for identity taken from a header and for private data given to others; high for poisoning and smuggling; medium for false addresses in limits and logs.

## How to recognise it in the code
kind: signs
when: Cache-Control, s-maxage, max-age, Vary, revalidate, unstable_cache, use cache, proxy_cache, proxy_cache_key, proxy_ignore_headers, cache_page, @Cacheable, OutputCache, X-Forwarded-For, X-Forwarded-Host, X-Forwarded-Proto, X-Real-IP, X-Original-URL, trust proxy, ProxyFix, TrustProxies, ForwardedHeaders, KnownProxies, forward-headers-strategy, RealIP, ReverseProxy, remote_ip, req.ip, HTTP_HOST, get_host, req.hostname, insecureHTTPParser
- `Cache-Control: public` or `s-maxage` on a route that reads the session; no `Cache-Control` at all on private answers, with a CDN in front that decides by itself.
- A cache of the application (`@Cacheable`, `cache_page`, a cached function of Next.js) whose key has no user, customer, language or permission.
- `proxy_ignore_headers Cache-Control Set-Cookie`, rules of a CDN of the kind “keep everything” or “keep by extension”.
- The first address of `X-Forwarded-For` taken for the client: the first one is written by the client, the last one by your proxy.
- `trust proxy: true`, `TrustProxies` with `*`, `ForwardedHeaders.All` with the lists of known networks emptied, on a service that can also be reached without the proxy.
- Links in mails, redirects and canonical addresses composed with the `Host` or `X-Forwarded-Host` of the request.
- An identity in a header (`X-User`, `X-Authenticated-Email`) without anything that proves that the gateway wrote it.
- Protection of an address only in the proxy (`location /admin { deny all; }`) while the application accepts `//admin`, `/Admin` or `X-Original-URL`.
- A proxy or an HTTP parser written by hand; `insecureHTTPParser: true` in Node.

## The safe way with caches
kind: safe
when: cache, cdn, Cache-Control, Vary, s-maxage, key, revalidate, private, no-store, static, etag
- By default `Cache-Control: no-store` (or `private, no-cache`) on everything that depends on who asks; `public` written route by route, only where the answer is the same for all.
- The key contains everything that changes the answer. What does not enter the key must not be read by the code: take the header away in the proxy.
- `Vary` for the headers that count (`Origin`, `Accept-Language`, `Accept-Encoding`). `Vary: Cookie` makes a shared cache useless: better not to use it there.
- Do not keep answers with `Set-Cookie`, nor errors, except for a few seconds. The CDN obeys the headers of the application, not the extension of the address.
- Addresses that do not exist answer 404: `/account/x.css` must not give `/account`.
- Files with the hash in the name: `public, max-age=31536000, immutable`. The HTML that names them: `no-cache`.
- Permissions are checked before looking in the cache, or are part of the key.

### for: javascript, typescript
Next.js: a page that reads `cookies()` or the session must be dynamic; `unstable_cache` and `'use cache'` receive user and customer among the arguments, because what is captured from outside may not be in the key. `memoize` at the level of the module is a cache for all users.

### for: python
Django: `@cache_control(private=True, no_store=True)` or `@never_cache` on private views; `cache_page` with `vary_on_cookie` only if really needed, and never `UpdateCacheMiddleware` on the whole site with private pages. `functools.lru_cache` with the user among the arguments, or not at all.

### for: java, kotlin
`@Cacheable(key = "#root.methodName + ':' + #user.tenantId + ':' + #id")`: the default key has only the parameters. Spring Security sends `no-store` by itself, unless somebody set `Cache-Control` in a filter.

### for: csharp, fsharp, vbnet
`[OutputCache]` does not keep authenticated requests by default: look for the policies that force it. `[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]` for private data.

### for: ruby, php
Rails: `expires_in …, public: true` only on public pages; keys of fragments with `current_account`. Laravel: `Cache::remember("t:{$tenant}:…")`, and packages that keep the whole answer only on public routes.

## The safe way with proxies and headers
kind: safe
when: proxy, nginx, X-Forwarded-For, Host, trusted, gateway, ingress, load balancer, ip, rate limit, reset, reverse proxy, Transfer-Encoding
- The outermost proxy overwrites or deletes the headers it is responsible for (`X-Forwarded-*`, `X-Real-IP`, `X-User…`), in every form, underscores included. The application believes them only from known addresses, and cannot be reached in another way.
- Count from the right: with one proxy of yours the client is the last address of `X-Forwarded-For`, with two the last but one.
- Public address of the site from the settings, not from the request. The names of host accepted are a closed list.
- Identity between services: a signed token with a short life, or mutual TLS, not a plain header.
- The same parser rules for all: updated proxy and server, HTTP/2 towards the application too if possible, requests with both `Content-Length` and `Transfer-Encoding` refused and the connection closed. Do not write a parser.
- Permissions are checked in the application; the proxy is an additional wall.

### for: yaml, shell
nginx at the border: `proxy_set_header X-Forwarded-For $remote_addr;` (`$proxy_add_x_forwarded_for` keeps what the client wrote), `proxy_set_header Host shop.example;`, `proxy_set_header X-User "";`, and a `default_server` that answers 444 or 421 to unknown names.

### for: javascript, typescript
Express: `app.set('trust proxy', 1)` or the list of the networks, never `true`; then `req.ip`. Next.js before 15.2.3, 14.2.25, 13.5.9 and 12.3.5 skipped `middleware` with the header `x-middleware-subrequest` (CVE-2025-29927): update, and check permissions near the data as well.

### for: python
Django: `ALLOWED_HOSTS` without `*`, `SECURE_PROXY_SSL_HEADER` and `USE_X_FORWARDED_HOST` only if the proxy always writes them. Flask: `ProxyFix(app.wsgi_app, x_for=1, x_proto=1)` with the true number. uvicorn and gunicorn: `--forwarded-allow-ips` with the address of the proxy, not `*`.

### for: java, kotlin
Spring Boot: `server.forward-headers-strategy=native` with the internal proxies of Tomcat configured; `framework` believes everybody, so the proxy must clean. `ServletUriComponentsBuilder` uses the `Host` of the request: not for links in mails.

### for: csharp, fsharp, vbnet
`UseForwardedHeaders` with `KnownProxies` and `KnownIPNetworks` (.NET 10; before `KnownNetworks`) and the right `ForwardLimit`. `AllowedHosts` in the settings is not `*`.

### for: go
`httputil.ReverseProxy` with `Rewrite` (1.20+) and `r.SetXForwarded()`: with `Director` the headers of the client pass. gin believes every proxy until `SetTrustedProxies`; `RealIP` of chi believes the client: only behind a proxy that overwrites.

### for: ruby, php
Rails: `config.hosts` and `config.action_dispatch.trusted_proxies`, then `request.remote_ip`; address for mails in `default_url_options`. Laravel: `trustProxies(at: ['10.0.0.0/8'])`, `trustHosts`, `APP_URL`; never `$_SERVER['HTTP_X_FORWARDED_FOR']` by hand.

## How to prove it
kind: check
when: test, security, cache, cdn, proxy, header, host
- Two people ask for the same private page through the true cache: each one sees their own. Look at `Cache-Control`, `Age` and at the header of the CDN that says hit or miss.
- `/account/x.css`, `/account;x.css`, `/account%2fx.css` with a session, then without: 404, and nothing kept.
- Send `X-Forwarded-Host: evil.example`, `X-Forwarded-Proto`, `X-Original-URL`, an unknown parameter: the word does not appear in the answer, nor in the following one without the header.
- Ask for the reset of a password with `Host: evil.example`: 400, or a link with the right address.
- A hundred attempts with a different `X-Forwarded-For` each: the limit stops them all the same. With `X-User: admin` from outside: ignored.
- Call the service directly, without the proxy: it must not be reachable.
- For the disagreement on the length: a request with both headers, only on a test environment of your own and never on production, gives 400 and closes the connection.

## What looks like it and is not
kind: not
- `public` on catalogue, images, documentation, pages without a session.
- `X-Forwarded-For` written in the logs as information, next to the address of the connection.
- `trust proxy` with a number or with networks, when the service can be reached only by the proxy.
- `Cache-Control: private` without `no-store`: the browser keeps it, shared caches do not. For very private data propose `no-store`.
