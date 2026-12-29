---
title: Rate limits and abuse
about: How many times, by whom and at whose expense: counting attempts well behind a proxy and with several instances, and what to limit first.
group: logic
cwe: 770, 307, 799, 348
owasp: A06:2025, A07:2025, API4:2023, API6:2023
checked: 2026-12
---
A limit is a count: of what, for whom, in how long, kept where. Most limits that do not work count the right thing under the
wrong name: an address written by the caller, or a memory that every instance has for itself.

## What goes wrong
kind: danger
- Passwords, codes of six digits, coupons, numbers of cards: everything short is found by trying, if nobody counts.
- Each call costs the company something: SMS and calls to numbers that pay who receives them, mail, models of artificial intelligence, maps, generation of documents. The bill arrives at the end of the month.
- Data of all are read one page at a time by who has a single good account.
- A limit that closes the account of the owner after five wrong passwords is a tool to shut people out.
- Severity: high for codes and passwords without a limit, and for functions with a cost open to all; medium for reading in bulk; low for a missing limit on a cheap page behind a protection of the network.

## How to recognise it in the code
kind: signs
when: rateLimit, rate_limit, express-rate-limit, rate-limiter-flexible, ratelimit, throttle, AnonRateThrottle, DEFAULT_THROTTLE_RATES, slowapi, Bucket4j, RateLimiter, AddRateLimiter, rate.NewLimiter, Rack::Attack, X-Forwarded-For, x-real-ip, CF-Connecting-IP, req.ip, remote_ip, trust proxy, INCR, sendSms, messages.create, sendMail, chat.completions
- Sign-in, recovery, sending of codes, registration, search, export, upload, invitation, calls to a paid service, without a count.
- The first element of `X-Forwarded-For` used as the address: the caller writes it, and each request is a new one.
- The opposite: `req.ip` behind a proxy that is not declared. All the users have the address of the proxy, and the limit closes everybody.
- Counter in the memory of the process with several instances or functions without a server: the real limit is multiplied, and starts again at each release.
- `INCR` and `EXPIRE` in two calls: if the second does not arrive, the key counts for ever, or never ends.
- Count only by address for the password, only by account for the codes, only on success, or reset by the sender with a new session.
- The count after the expensive work. The key of the limit made from a parameter that changes freely (`?x=1`), letters in another case, `/login/`.
- GraphQL, bulk and batch: one request with a thousand attempts inside.

## The safe way
kind: safe
when: limit, throttle, 429, Retry-After, bucket, window, quota, proxy, ip, captcha, sms, cost
- For each function write a line: what is counted, for whom, how many, in how long, what happens beyond. Begin with password and codes, then what costs, then what reads much.
- Two or three counts together: by account (also for accounts that do not exist), by address, in total. The one in total is the alarm and the ceiling of the expense.
- Address: declare how many proxies there are in front and take the element that your own proxy wrote, counting from the right. For IPv6 count by network `/64`.
- A counter shared by all (Redis, database, gateway), with increment and expiry in a single operation. Token bucket or sliding window; with a fixed window twice the limit passes across the border.
- Count before working, and count the elements inside: attempts, rows, tokens of the model, not only requests.
- Answer 429 with `Retry-After`. The same for existing and unknown accounts.
- For codes: five attempts for each code, then the code dies; also a limit on new codes in a day for number and for prefix of the country.
- Slow down rather than close. After a few errors ask for more: second factor, a proof that there is a person.
- If the counter does not answer: closed for passwords, codes and expenses; open, with an alarm, for reading.
- Ceilings of expense also at the provider, with a notice at half.

### for: javascript, typescript
```js
app.set('trust proxy', 1); // one proxy in front; true believes everybody
app.use('/login', rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, store: new RedisStore({ sendCommand }) }));
```
`express-rate-limit` keeps the count in memory if no `store` is given. For counts by account `rate-limiter-flexible`. In serverless functions a `Map` counts nothing.

### for: python
DRF: `DEFAULT_THROTTLE_CLASSES` with `DEFAULT_THROTTLE_RATES`, and `NUM_PROXIES` set, otherwise the key is the whole `X-Forwarded-For`; the count lives in the cache, which must not be the one in memory. Starlette and FastAPI: `slowapi` with Redis, and `--forwarded-allow-ips` of uvicorn with the address of the proxy.

### for: java, kotlin
Bucket4j with a shared store, or the limit of the gateway. `RateLimiter` of Resilience4j and of Guava protects a service that you call, in one process: it is not a limit for each user. `server.forward-headers-strategy` only behind a proxy that cleans those headers.

### for: csharp
`AddRateLimiter` with `RateLimitPartition.GetSlidingWindowLimiter(key, …)` (.NET 7+), `RejectionStatusCode = 429` (503 by default), `UseRateLimiter()` after the authentication if the key is the user. It counts in one process. `ForwardedHeadersOptions.KnownProxies` filled in.

### for: go
`golang.org/x/time/rate` with a map by key needs a limit to the map and a cleaning, or it becomes a leak of memory; with more instances `redis_rate`. `r.RemoteAddr` has the port: `net.SplitHostPort`.

### for: php
Laravel: `RateLimiter::for('login', fn ($r) => [Limit::perMinute(5)->by(strtolower($r->input('email')).'|'.$r->ip()), Limit::perMinute(50)->by($r->ip())])` and `throttle:login`; `TrustProxies` without `*`.

### for: ruby
Rails 7.2+: `rate_limit to: 5, within: 1.minute, by: -> { params[:email].to_s.downcase }, only: :create`. `Rack::Attack.throttle('login/ip', limit: 20, period: 60) { |r| r.ip if r.path == '/login' && r.post? }`, with a shared cache.

## How to prove it
kind: check
when: test, 429, limit, throttle
- In the test with a small limit: N requests pass, N+1 gets 429 with `Retry-After`; when the clock moves on it passes again.
- The same with a different `X-Forwarded-For` each time: 429 all the same. With two real addresses behind the proxy: two separate counts.
- Two instances with the same store: the sum is counted.
- N+1 attempts on one account from different addresses, and N+1 accounts from one address: both stopped.
- Fifty requests at the same instant: those that pass are N, not more.
- One GraphQL or bulk request with a hundred attempts: it counts as a hundred, or is refused.
- Switch the store off: the behaviour is the one that was decided and written.

## What looks like it and is not
kind: not
- No limit in the code when the gateway or the CDN has it: ask to see the rule, and whether the origin can be reached without passing there.
- Internal functions with a queue that has a fixed number of workers.
- A high limit for a customer with a contract, on the key of that customer.
