---
title: Resilience
about: Time limits, retries, breakers, separate pools, reduced service, overload, and a clean start and stop, with the numbers to begin from.
checked: 2026-12
---
Large outages rarely come from something that is down. They come from something slow, and from the way the others react to it: they
wait without a limit, they ask again all together, and they use up threads and connections that had nothing to do with it.

## Time limits
kind: errors
when: timeout, fetch(, requests.get, HttpClient, axios, connect, socket, deadline, AbortSignal, context.WithTimeout, statement_timeout, http.Get
- Every wait on something outside has a limit: connection, answer, query, lock, place in a pool, message, child process. One without a limit is a finding, because one slow service then stops all the threads.
- Connection: 1 to 3 seconds. Answer: a little over the slowest thousandth measured in normal days, not a round 30 or 60 seconds.
- Limits shrink from outside to inside: if the user waits 10 seconds, the service calls with 3 and the query stops at 2. The other way round, work goes on for an answer nobody reads.
- Give the whole operation a deadline, and pass on what is left of it. Three calls of 5 seconds each are 15 for who waits.
- A limit on “no data for 5 seconds” is not a limit on the total: a server that sends one byte every 4 never ends.
- When the time is over cancel the work and close the connection. After a time-out you do not know whether the operation was done: before repeating a write, ask or use an idempotency key.
- In the database: `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` in PostgreSQL, `max_execution_time` and `innodb_lock_wait_timeout` in MySQL.

### for: python
`requests` and `urllib` wait for ever by default: `requests.get(url, timeout=(3, 10))` is connection and silence between bytes, not the total. `httpx` has 5 seconds.

### for: javascript, typescript, vue, svelte
`fetch(url, { signal: AbortSignal.timeout(5000) })`: without it Node waits up to 300 seconds, and a browser as long as it likes. `axios` has 0, that is none.

### for: go
`http.Get` and `http.DefaultClient` have no limit: make a client with `Timeout`, and pass the `ctx`. A server needs `ReadHeaderTimeout` and `IdleTimeout`.

### for: java, kotlin, scala, groovy
`HttpURLConnection`, `java.net.http.HttpClient` and `RestTemplate` with its simple factory wait without a limit until you set both connection and request time.

### for: csharp, fsharp, vbnet
`HttpClient` has 100 seconds: set `Timeout` or a `CancellationToken`, and pass the token down to the queries.

## Trying again
kind: errors
when: retry, retries, attempt, backoff, jitter, tenacity, polly, resilience4j, Retry-After, 503, 429, maxAttempts
- Only for what can pass by itself: connection refused or closed, 408, 429, 502, 503, 504, a deadlock. Never for 400, 401, 403, 404, 409, 422: the answer will be the same.
- Only for operations that can be repeated without harm. A `POST` that creates or pays needs an idempotency key first.
- Wait a random time between zero and `min(cap, base * 2^attempt)`, with base 100 to 200 ms and cap 10 to 20 seconds. Without randomness all the clients come back at the same instant and knock the service down again.
- Three attempts in all are enough while a user waits. Work in a queue may go on for hours, with longer pauses.
- Retry at one level only. Three layers with three attempts each make 27 calls out of one.
- Put a ceiling on the total: retries at most 10 per cent of normal calls. When everything fails, retries are the load that prevents recovery.
- Obey `Retry-After`. Stay within the deadline of the whole operation, and give the last error, with the number of attempts, to who called.

## Breakers and separate pools
kind: concurrency
when: circuit, breaker, bulkhead, pool, semaphore, half-open, opossum, hystrix, resilience4j, isolation, maxConnections
- A breaker stops calling what is clearly broken: it answers at once with an error, and leaves the other side the time to recover.
- Values to begin from: opens at 50 per cent of failures over at least 20 calls in 10 seconds, stays open 10 to 30 seconds, then lets a few trial calls through. Without a minimum of calls one error at night opens it.
- Count time-outs, 5xx and very slow calls. Do not count 4xx: a client that sends wrong data must not close the service to everybody.
- One for each dependency, and for each host or customer if they fail separately. One for all of them turns a partial fault into a total one.
- Decide what the caller gets when it is open. A breaker without that answer is only another error.
- Separate pools: a limit of calls in progress for each dependency, so that the slow one uses up its own places and not all. Size: calls a second x normal duration x 2.
- A full pool refuses at once or after a short wait. An endless queue in front of it is the same fault with more memory.

## Working with a part missing
kind: errors
when: fallback, default, degraded, catch, stale, cached, optional, feature, unavailable, maintenance, orElse
- Divide the dependencies: without which one is the request impossible, and without which only poorer? Recommendations, avatars, statistics and mail must not stop an order.
- For the second kind, in this order: the last good value with its age, a neutral default, the part left out, the work put aside for later. Say in the answer and in the metrics that it is reduced.
- Never fall back to “allowed” in permissions, payments, limits or checks of signatures. There, if it is unknown, it is no.
- A fallback that nobody exercises is a second fault that waits for the first. Run it in tests and now and then in production, and check that it does not call the same broken thing.
- An empty list is not a fallback: the user reads “you have no orders”. Give an error or a note, never a false fact.
- Prefer designs that go on without the control part: a service that keeps its last configuration lives through an outage of the configuration server.

## Too much load
kind: performance
when: rate limit, queue, backpressure, overload, max_connections, worker, throttle, shed, autoscale, concurrency limit, buffer
- Every queue has a maximum length and every entry an age limit. Work on requests whose client has already gone away is what keeps a system down.
- Refuse early: 429 or 503 with `Retry-After`, before reading the body and opening a transaction. A quick no costs little, a slow yes costs everybody.
- Refuse the least important first: bots and exports before search, search before payment.
- Scaling takes minutes, a peak takes seconds: refusing must hold the time in between. More copies also open more connections: copies x pool must stay under the limit of the database.
- After an outage empty caches, waiting retries and full queues can hold the system down although the cause is gone. The way out is less load, let in gradually, not more machines.

## Starting, stopping, saying how it is
kind: resources
when: health, healthz, liveness, readiness, SIGTERM, shutdown, graceful, preStop, drain, terminationGracePeriodSeconds, startup, process.on
- “Alive” answers only: is this process stuck? It must not look at the database. Otherwise a slow database makes the platform restart every copy, and that adds to the trouble.
- “Ready” answers: may I get traffic? If all copies share what is broken, taking them all out makes a bad page into no page.
- Slow starts get a start probe, not a longer liveness delay.
- On SIGTERM: go not ready, wait about 5 seconds because the balancer learns of it later, stop accepting, finish what is in progress, close queues, then connections, then exit. All within the time of the platform: 30 seconds by default in Kubernetes.
- Assume that the process can also die without a warning. Work in progress has to be found and continued by another one: state in the database, message not yet confirmed.
- A missing dependency at the start: try again with pauses, do not exit at once in a loop. Wrong configuration: exit at once with a clear message.

## Numbers and trials
kind: testing
when: availability, SLA, SLO, uptime, chaos, toxiproxy, failover, replica, recovery, backup
- 99.9 per cent is 43 minutes a month, 99.99 is 4. Five services in a row at 99.9 give 99.5: each needed step takes away.
- Two copies help only if they do not fall together: same release, same database, same expired certificate.
- Try slowness before absence: add 5 seconds of delay to a dependency (toxiproxy, a fake server that accepts and never answers), and check that the answer arrives in time, that other pages stay quick, and that threads come back.
- Then: kill a copy under load, fill the disk, refuse the connections of the database, restart the cache empty.
- In an ordinary test: a server that is silent, one that answers 503 twice and then well, one that closes half way. Check the number of attempts and the total time with a fake clock.
- Not a finding: no breaker in front of a call made once a day; no retry inside a job that the scheduler repeats; an error passed on clearly by an internal tool. More machinery there is more to break.
