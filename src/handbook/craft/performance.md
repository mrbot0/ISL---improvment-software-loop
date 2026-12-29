---
title: Performance
about: Finding where time and memory really go, the numbers to reason with, the remedies in their order, and how to prove a gain.
checked: 2026-12
---
Most slowness is waiting, repetition or too much data, not slow instructions. The usual fault of who optimises is to change what is
easy to see in place of what was measured.

## Measure before touching
kind: performance
when: slow, latency, benchmark, profile, profiler, p95, p99, throughput, optimize, performance, bottleneck
- Write down five things before changing anything: which operation, with how much data, how many at once, how long today, how long is good enough. Without the last one there is no end.
- Use data as large as in production. With 100 rows a missing index, a query in a loop and a quadratic function are all invisible.
- Look at p50, p95 and p99, never at the mean alone. A page that makes 20 calls meets the slowest hundredth of them 18 times in 100.
- Percentiles of several machines cannot be averaged: add up the histograms and compute it again.
- Things in progress = arrivals per second x duration. 200 requests a second of 50 ms keep 10 connections busy; if the pool has 5, the rest of the time is queue.
- A part that takes 5 per cent of the time can give back at most 5 per cent. Begin from the widest bar of the profile, not from the ugliest code.
- Measure wall time and processor time apart. If the processor is idle while the request is slow, it is waiting: a processor profile will show nothing, look at queries, locks, pools and network.

## Numbers to reason with
kind: performance
when: network, disk, memory, round trip, latency, estimate, capacity, calls, query, request, handshake
- Order of magnitude: main memory 100 ns; a lock nobody contends 20 ns; a read from an SSD 20 to 100 microseconds; a round trip inside a data centre 0.2 to 0.5 ms; a small query with its index 0.5 to 2 ms; a seek on a spinning disk 5 to 10 ms; across the Atlantic 70 to 100 ms.
- A new HTTPS connection costs two round trips before the first byte of the request (one with QUIC): keep connections open and reuse them.
- JSON is read at some 100 to 500 MB a second for each core. A body of 10 MB is 20 to 100 ms in which a single-threaded server does nothing else.
- Hashing a password takes 100 to 300 ms on purpose. Do not “optimise” it; limit how many run at once.
- For people: within 100 ms it feels immediate, within one second the thought is not broken, after ten seconds they leave.
- Use them before writing: 1000 queries of 1 ms one after the other are a second, however good each is. Multiply calls by cost, and the reason often shows without a profiler.

## From the symptom to the suspect
kind: performance
when: cpu, gc, garbage, lock, pool, cold start, spike, degrade, hang, timeout, load, contention
- Slow with one user, processor idle: calls one after another, a missing index, a remote service.
- Slow with one user, one core full: a nested loop, repeated parsing or serialising, a regular expression that explodes.
- Quick alone and slow together: a pool that is too small, a lock, a single-threaded part. Time goes into waiting for a turn.
- Slower and slower for hours or weeks: a leak, a cache without a limit, a table that grows without an index, a log file on a full disk.
- Slow only the first time: start-up, compilation while running, empty cache, new connection.
- Slow at regular intervals: garbage collection, a scheduled job, a checkpoint of the database, all the keys of a cache that expire together.
- Only the slowest hundredth: locks, garbage collection, a retry after a time limit. A p99 that sits exactly on a round number such as 1, 5 or 30 seconds is a time limit and not work.

## The remedies, in their order
kind: performance
when: N+1, batch, loop, await, select, index, payload, compress, async, queue, parallel, Promise.all, map(
- 1. Do not do it: work nobody uses, done twice, or done for every element when it is the same for all.
- 2. Fewer trips: one query for a list and not one for each element, one call with fifty ids and not fifty calls. This is the commonest gain in business software, often ten times and more.
- 3. Less data: only the columns and rows that are needed, pages, compression of text over the network.
- 4. A better path to the data: an index, a map in place of a search in a list.
- 5. At the same time: independent waits started together, with a limit on how many. Ten thousand started at once only move the queue elsewhere.
- 6. Later: what the user does not wait for goes in a queue, with its own retry.
- 7. Keep the result: a cache is the last of the large remedies because it adds a second truth.
- 8. Only then the small things inside a loop that the profile has pointed at.
- One change at a time, measured each. If two go in together and it is quicker, nobody knows which one to keep.

## Caches
kind: data
when: cache, redis, memcached, ttl, lru_cache, memoize, useMemo, Cacheable, max-age, invalidate, expire
- The key contains everything that changes the answer: customer, user or permissions, language, version of the format. A key without the customer shows the data of one to another: that is a security fault, not a slow page.
- Every cache has a maximum size and an expiry. Add a random 10 to 20 per cent to the expiry, so that keys written together do not end together.
- When a popular key expires, a hundred requests compute it at once. Let one compute while the others wait or get the old value.
- On a change delete the key, after the commit. Writing the new value, or deleting before the commit, leaves the old one in place when two requests cross.
- Do not keep errors. Keep “not found” for a few seconds only.
- Measure the share of hits. A remote cache costs a round trip too: with few hits, or on a query of 1 ms, it makes things slower.
- The system must stand up with the cache empty. If the database cannot take that load, a restart of the cache is an outage.

## Memory
kind: resources
when: memory, leak, heap, OOM, OutOfMemory, addEventListener, setInterval, ThreadLocal, static, global, buffer, stream, readFile, ReadAllBytes
- A leak is a use that rises after each cycle and does not come back after a collection. Prove it with two or three snapshots taken after the same action, and look at which type has grown and at who holds it.
- The usual holders: a global map without a limit, listeners and timers never removed, a closure that keeps a large object, per-thread values in a pool, a cache keyed by something always different.
- Read files and large results as a stream or by pages. A read of the whole file times the number of requests at once is what fills the memory.
- Exit code 137 of a container is a kill from outside, nearly always for memory: the program had no chance to write anything in its log.
- Give the runtime less than the container has (about 75 per cent for its heap): stacks, buffers and native libraries need the rest.
- Many short-lived objects cost processor time in collection: in a hot loop reuse buffers, and avoid building strings only to compare them.

## Proving the gain
kind: testing
when: k6, jmeter, gatling, locust, wrk, benchmark, jmh, load test, stress, warmup, compare, BenchmarkDotNet, criterion
- Warm up, repeat at least ten times, compare medians and show the spread. On shared machines 5 to 10 per cent is noise: a smaller gain is not shown by one run.
- Use the benchmark tool of the language (JMH, BenchmarkDotNet, `go test -bench` with `benchstat`, criterion): by hand the compiler removes the work whose result nobody reads.
- Load tests with a fixed rate of arrivals (`constant-arrival-rate` in k6, wrk2), not with a fixed number of users that wait for each answer: those slow down together with the server and hide the queue.
- Raise the load until latency bends. Near full use the queue explodes: with random arrivals the time of an answer is about 2 times the work at 50 per cent of use, 5 times at 80, 10 times at 90. Plan for 60 to 70 per cent.
- Say the result with its conditions: “list of orders, 200,000 rows, 50 requests a second: p95 from 1.8 s to 140 ms”.
- Leave a guard behind when the gain matters: a test on the number of queries is stable, one on milliseconds is not.

## What is not worth reporting
kind: pitfalls
- A nested loop over lists that have ten elements by nature, a string joined in a path that runs once a day. Say how many elements and how many times, or leave it out.
- Replacing one form of loop by another, caching a sum, avoiding a function call: compilers do that, and the reader pays for it.
- “Could be cached” without the cost of the computation, how often it repeats and how old the answer may be.
- A quicker version that nobody can read any more, for a gain that no user can feel.
- Real and often missed: work inside a lock or a transaction, a query without a limit on a table that grows, a log line that serialises a large object also when that level is off.
