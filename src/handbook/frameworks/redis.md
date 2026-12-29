---
title: Redis and Valkey
about: Keys that expire, memory and eviction, atomic operations, locks, cache, streams, one slow command that stops everybody.
uses: redis, ioredis, valkey, iovalkey, @valkey/valkey-glide, valkey-glide, @redis/client, @upstash/redis, bullmq, bull, redis-py, aioredis, fakeredis, github.com/redis/go-redis, github.com/redis/rueidis, jedis, lettuce, redisson, StackExchange.Redis, predis/predis, phpredis, sidekiq, fred, connect-redis, rate-limit-redis, spring-boot-starter-data-redis, dragonfly, redis.conf
checked: 2026-12
versions: Redis 8.12 is the newest, 8.2 has long support; Valkey 9.2, born from Redis 7.2, has its own commands since then. INFO server says which one answers. Both had security corrections in December 2026.
---
One thread runs the commands in order: each is atomic, and a slow one stops all the clients. Everything lives in memory, so the
two questions for each key are when it goes away and what happens if it goes away sooner.

## Keys, expiry, memory
kind: resources
when: set(, setex, expire, EX, PX, KEEPTTL, ttl, maxmemory, maxmemory-policy, hset, sadd, lpush, zadd, OOM
- Every key of a cache has an expiry, given in the same command: `SET k v EX 300`. `SET` followed by `EXPIRE` leaves a key for ever if the program stops in between.
- `SET` on a key that has an expiry removes it: `KEEPTTL` keeps it. `INCR`, `HSET`, `LPUSH` leave it as it was.
- A counter with a window: `INCR` and `EXPIRE k 60 NX` (7.0+) together in `MULTI`, or in a script. The `EXPIRE` made only “if the value is 1”, in a second trip, can be missed.
- Without `maxmemory` the server takes all the memory of the machine. With it and the default `noeviction` writes fail with `OOM`. Cache: `allkeys-lru` or `allkeys-lfu`. Queues and sessions: `noeviction`, on another server than the cache.
- Expiry on a single field of a hash: `HEXPIRE` (Redis 7.4+, Valkey 9.0+). Before that the whole key expires.
- Lists, sets, sorted sets and streams that nobody shortens grow without end: `LTRIM`, `ZREMRANGEBYSCORE`, `XADD ... MAXLEN ~ 10000`.
- Names such as `shop:cart:{42}:items`, with a prefix for each application and a version when the shape of the value changes. Do not count on numbered databases: a cluster of Redis has only number 0.

## One slow command stops everybody
kind: performance
when: KEYS, SCAN, SMEMBERS, HGETALL, LRANGE, DEL, FLUSHALL, pipeline, mget, SLOWLOG, big key, SORT, monitor
- `KEYS pattern` never in a program: `SCAN` with `COUNT`, which may give the same key twice and gives no guarantee for those that change meanwhile. Better still, keep the names in a set.
- `HGETALL`, `SMEMBERS`, `LRANGE 0 -1` on collections of a hundred thousand elements stop the server for all: `HSCAN`, pages, or smaller keys.
- `DEL` of a large key also stops it: `UNLINK`.
- Many commands in a row: a pipeline, or `MGET`. A hundred `await redis.get()` in a loop are a hundred trips. A pipeline is not a transaction.
- Values beyond some hundred KB cost network at every read: divide, or compress.
- To find the culprits: `SLOWLOG GET`, `redis-cli --bigkeys`, `LATENCY DOCTOR`. `MONITOR` slows down a server under load.

## Atomic operations
kind: concurrency
when: incr, decr, MULTI, EXEC, WATCH, eval, lua, setnx, NX, getset, evalsha, defineCommand, transaction, IFEQ
- `GET`, compute, `SET` loses changes: `INCRBY`, `HINCRBY`, `ZADD GT`, `SET k v NX`.
- `MULTI`/`EXEC` runs everything together but undoes nothing: if one command fails the others remain. Look at each result.
- `WATCH` for “only if it has not changed”: it belongs to the connection, so it needs one connection for itself, not one shared by the requests.
- More than one step with a decision: a short Lua script. Names of keys always in `KEYS`, values in `ARGV`, never joined into the text: each new text stays in the memory of scripts.
- In a cluster the keys of a script, of a `MULTI` or of an `MGET` must be in the same slot: `{42}` in the name decides it. Otherwise `CROSSSLOT`.
- A confirmed write can be lost: replication comes after the answer, and with `appendfsync everysec` a stop loses up to a second. What must not be lost has its home in a database.

## Locks
kind: concurrency
when: lock, redlock, SET NX PX, mutex, acquire, release, lease, fencing, DELEX, DELIFEQ
- `SET lock:x <random> NX PX 10000`, with a value that only this process knows.
- To release, delete only if the value is still one's own: a script (`if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end`), or `DELEX k IFEQ v` (Redis 8.4+), `DELIFEQ k v` (Valkey 9.0+). A plain `DEL` removes the lock of somebody else.
- The work can last longer than the lock (a pause, a slow network): two are then at work together. Renew it while working, and protect what is written with a unique key, a version, or a number that grows and that the database checks.
- For correctness use the database that holds the data (`SELECT ... FOR UPDATE`, a unique constraint). A lock in Redis is good for avoiding double work.
- Wait with a limit and a random pause, not in a tight loop.

## Cache
kind: pitfalls
when: cache, get(, stale, invalidate, stampede, TTL, cacheable, @Cacheable, remember, warm
- After a change in the database delete the key, after the commit; do not write the new value: two writers can leave the old one.
- A reader that took the old value just before can still put it back after the deletion: an expiry always, short enough to live with.
- When a popular key expires all the requests go to the database: one recomputes under a lock and the others use the old value for a while; add some random seconds to the expiry.
- Keep also “it does not exist”, for a short time, or each request for a missing id reaches the database.
- The key contains everything the answer depends on: user, tenant, language, rights. A forgotten one shows data of others.
- If Redis does not answer the site must go on, slower: short times (some hundred ms), and the error taken as “not in the cache”. For sign-in limits and sessions decide what happens instead.
- Do not cache what is already fast: one query on a primary key costs as much as the trip to Redis.

## Queues, streams, messages
kind: data
when: publish, subscribe, xadd, xreadgroup, xack, XAUTOCLAIM, brpop, blpop, BullMQ, Queue, Worker, bull, psubscribe, consumer group
- `PUBLISH` reaches only who is connected at that moment: nothing is kept. For work to be done, streams or a library of queues.
- Streams: `XREADGROUP`, work, `XACK`. What was taken and not confirmed stays in the list of pending ones: take it over with `XAUTOCLAIM`, and after some attempts put it aside. Messages may arrive twice.
- `XACK` does not delete: `MAXLEN` or `XTRIM`.
- `BRPOP` loses the element if the program stops after taking it: `BLMOVE` to a list of work in progress.
- A connection that waits (`BLPOP`, `XREADGROUP BLOCK`, `SUBSCRIBE`) is only for that.
- BullMQ: `maxRetriesPerRequest: null` on the connection of the worker, `maxmemory-policy noeviction`, `removeOnComplete` and `removeOnFail` with a number, `attempts` and `backoff` on the job, and one listener for `error`.

## Clients
kind: errors
when: createClient, new Redis(, ioredis, connect(), on('error', from_url, ConnectionMultiplexer, JedisPool, decode_responses, commandTimeout, maxRetriesPerRequest, offlineQueue
- One client for each process, not one for each request.
- Set a time to connect and a time for each command. While the connection is down many clients keep the commands in a queue: with a long wait the requests pile up.
### for: javascript, typescript
- Without `client.on('error', ...)` a lost connection ends the process with node-redis, and is only printed with ioredis.
- node-redis 6 and ioredis 6 speak RESP3 by default: some answers change shape (maps, numbers). node-redis 6 stops a command after 5 seconds by itself. ioredis: `protocol: 2` to go back.
- Values are always strings: `'0'` and `'false'` are true. An object given as a value is stored by ioredis as `[object Object]` and `undefined` as an empty text; node-redis raises an error. Use `JSON.stringify`.
### for: python
- `decode_responses=True`, or everything is `bytes`. For async `redis.asyncio`; `aioredis` is no longer a package to install. Close with `await client.aclose()`.
### for: csharp
- `ConnectionMultiplexer` is one for the whole program. `KEYS` and `SCAN` are chosen by the library according to the server. Mixing `.Result` with async calls gives false “timeout” errors.
### for: java, kotlin
- `Jedis` is not for several threads: use a pool and `try`-with-resources. Lettuce shares one connection, except for `MULTI` and blocking commands.

## Security
kind: security
when: requirepass, protected-mode, bind, rediss://, ACL, AUTH, 6379, CONFIG, EVAL, FLUSHALL, rename-command
- Never reachable from the internet, not even with a password: private network, `protected-mode yes`, TLS (`rediss://`).
- One user for each application with `ACL SETUSER`: only its prefix `~shop:*` and only the commands it uses, without `CONFIG`, `FLUSHALL`, `KEYS`, `SCRIPT`, `DEBUG`.
- Text of users in the name of a key: check form and length, or one reaches the keys of others.
- Values read back are data from outside: no `pickle`, no `unserialize`, no Java objects. JSON, with a check.
- Tokens and codes: store the hash, with an expiry.
- Install the corrections soon: the faults of the Lua engine and of the streams allowed a user who had signed in to run code.
