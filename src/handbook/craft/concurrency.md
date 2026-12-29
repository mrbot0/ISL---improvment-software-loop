---
title: Concurrency and distributed work
about: Shared state, locks, races in the database, messages that arrive twice, leases and clocks: how to see the faults and repair them.
checked: 2026-12
---
Faults of concurrency do not appear in a test with one user and do not repeat when looked for. They are found by reading: who else can
touch this between these two lines? Remember that a second copy of the program is a “who else” too.

## Seeing a race in the code
kind: concurrency
when: if not exists, exists(, find, count(, balance, stock, static, global, singleton, async, await, thread, instance, lazy
- Check then act: “if there is none, create it”, “if there is enough, take it”, “if the file is not there, write it”. Between the two somebody else does the same.
- Read, change, write: `x = x + 1`, a row read into an object and saved whole, a JSON file loaded and written back. The last one wins and the other change is gone without an error.
- Half-built things seen by others: a global assigned before it is filled, a file written in place, a row committed before its children.
- A lazy first use (`if (!client) client = await connect()`) opens several under load. Keep the promise or the future, not the result.
- In code with one thread, each `await` is a border: what was read before it may be old after it.
- State in memory (a map, a counter, a lock, a schedule) is true for one copy of the program. Ask how many copies run, also for the few seconds of a release when the old and the new are up together.
- For each shared thing answer three questions: who writes it, what must stay true, what keeps it true. No answer to the third is the finding.

## Locks inside one program
kind: concurrency
when: lock, mutex, synchronized, Lock(, RwLock, Monitor, semaphore, condition, wait(, notify, deadlock, volatile, atomic
- Write next to the lock which data it protects, and touch those data only with it held, reading included.
- Two locks are always taken in the same order, by id for instance. Two transfers in opposite directions, each holding one account, wait for ever.
- Do not call the network, the database or a function given by others while holding a lock: the wait of one becomes the wait of all, and the function may ask for the same lock.
- Release in the `finally`, `defer` or destructor. An early return with the lock held stops the program an hour later, somewhere else.
- Wait on a condition in a loop that checks it again: a thread can be woken when the condition is not true.
- An atomic variable makes one operation safe, not two in a row. Two atomics that must agree need a lock, or one immutable object replaced in one step.
- A read-write lock pays only with many and long reads; for a map of a few lines a plain lock is quicker.
- Better than all this: no sharing. Give each thread its own data and join at the end, or pass messages through a bounded queue.

## Races in the database
kind: data
when: UPDATE, transaction, SELECT, FOR UPDATE, isolation, version, optimistic, unique, upsert, ON CONFLICT, SKIP LOCKED, serializable, commit
- A transaction alone does not prevent a lost update: at the usual level (read committed in PostgreSQL, Oracle and SQL Server) two of them read the same number and both write.
- Say the change in one statement: `UPDATE item SET stock = stock - 1 WHERE id = $1 AND stock > 0`, and look at the count of rows: zero means refused.
- Uniqueness is a unique constraint and never a `SELECT` before the `INSERT`. Then `ON CONFLICT` or catch the violation.
- Edits by people: a column `version`, `UPDATE … SET version = version + 1 WHERE id = $1 AND version = $2`, and a clear answer when nobody was updated.
- `SELECT … FOR UPDATE` when the decision needs code in between: short, always in the same order, with a limit on the wait.
- A rule over several rows (“at least one doctor on call”) is broken by two transactions that change different rows. Only `SERIALIZABLE`, a lock on a common parent row, or a constraint keeps it.
- With serializable or repeatable read some transactions are refused (40001 in PostgreSQL, deadlock 1213 in MySQL): run the whole transaction again, a few times, with a pause.
- A queue in a table: `FOR UPDATE SKIP LOCKED LIMIT 10`, otherwise all the workers wait for the same row.

## The same request twice
kind: concurrency
when: idempotent, idempotency, webhook, retry, queue, consumer, duplicate, payment, charge, at least once, outbox, message_id
- Every message and every retried call can arrive again: the first may have succeeded and only its answer was lost. Exactly one delivery does not exist; exactly one effect does, and it is your job.
- Where possible make the operation repeatable by nature: “set the state to paid” and not “add 10”, `PUT` of a known id and not creation of a new one.
- Otherwise a key chosen by who sends, stored with a unique constraint in the same transaction as the effect. Stored before, a crash loses the work; stored after, it doubles it.
- Same key and same content: give back the first answer. Same key and other content: refuse. Same key while the first is still running: answer “in progress”, do not start again.
- Keep the keys longer than the longest retry of the sender: a day is a usual minimum, some webhooks go on for three.
- Database and message together: write the message in a table in the same transaction and let another process send it. A commit followed by a send loses the message when the program dies in between.
- Effects that cannot be repeated outside (mail, payment, shipment) need the key passed on to the other service, or a record “started” that is looked at before trying again.

## Locks and leaders among machines
kind: concurrency
when: SET NX, SETNX, redlock, redis lock, lease, leader, election, etcd, zookeeper, advisory lock, pg_advisory, cron, scheduler, fencing
- A lock with an expiry can be lost while its holder believes to have it: a long collection of garbage, a paused machine, a slow disk. Two then work together.
- When correctness depends on it, the lock gives a number that grows, and who receives the write refuses numbers older than the last seen. If the resource cannot check, use a constraint or a conditional write there.
- Without that check such a lock only avoids double work. That is fine for a report, not for money.
- In Redis: `SET key random-value NX PX 30000`, and delete only if the value is still yours, compared and deleted in one script. A plain `DEL` removes the lock of the next one.
- Renew at a third of the duration, and stop working when the renewal fails.
- A scheduled job in an application with three copies runs three times. Use the scheduler of the platform, a lock in the database, or a row “run of 2026-12-29” with a unique key.

## Clocks and order
kind: pitfalls
when: timestamp, updated_at, Date.now, System.currentTimeMillis, created_at, last_sync, clock, monotonic, sequence, last write wins, since
- Clocks of different machines differ by milliseconds when all is well, by seconds when not, and can go back. Do not decide by them who came first.
- Order comes from one place: a sequence of the database, the position in a log, a version that each writer increases.
- “Give me what changed since the last time” by `updated_at` loses rows: a transaction that began earlier can commit later with an older time. The same is true for growing ids. Read again an overlap of some minutes and discard duplicates, or read the change log of the database.
- “The last write wins” means that a change disappears without notice. Accept it only where losing one is fine, and say so.
- Measure durations with the monotonic clock. With the wall clock a correction makes them negative or endless.
- Expiry times are decided and checked by the same clock, that of the server or of the database.

## Messages and copies of data
kind: concurrency
when: kafka, rabbitmq, sqs, pubsub, consumer, partition, offset, ack, dead letter, eventual, replica, saga, event, visibility
- Order is kept only inside one partition or group: choose the key so that events of the same object fall together. A retry that puts a message at the back breaks the order too: carry a version and ignore the older.
- Confirm a message after the work and not before. The time in which it stays hidden must be longer than the slowest work, or it is given to a second worker.
- A message that always fails blocks the ones behind it. After 3 to 5 attempts put it aside in a queue of its own, with an alarm: one that nobody reads is a loss of data.
- After a write, a read from a replica can still show the old value: read from the primary for that user for a few seconds, or wait for the position of the replica.
- A business step across two services has no common rollback. Write for each step the step that undoes it, and what happens if that fails too.

## Proving it, and false alarms
kind: testing
when: race, race detector, ThreadSanitizer, jcstress, stress, concurrent, barrier, CountDownLatch, parallel
- Start fifty at the same moment behind a barrier, repeat, and check the total: 50 additions of 1 make 50, 50 purchases of the last piece sell one.
- In a database open two connections and interleave the steps by hand: read, read, write, write. It fails every time, with no luck needed.
- Use the detector: `go test -race`, ThreadSanitizer for C, C++ and Rust, jcstress for Java. Silence means only that it did not happen in this run.
- A random `sleep` between the check and the act makes a rare race common: good to show it, never as a repair.
- Not a fault: data used by one thread only, values that never change after they are built, a counter of statistics that may be a little wrong, code that runs once at start before others exist, a single call that the library declares atomic.
