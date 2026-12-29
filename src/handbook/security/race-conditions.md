---
title: Race conditions
about: Two requests at the same instant: double spending, limits passed, codes used twice, files changed between the check and the use.
group: logic
cwe: 362, 367, 837, 366
owasp: A06:2025, API6:2023
checked: 2026-12
---
Read, decide, write: between the first and the last another request does the same with the same old value. In the test there is
one user; in production a double click is enough, and who wants to do harm sends fifty requests in the same millisecond.

## What goes wrong
kind: danger
- The balance is 100. Two withdrawals of 100 both read 100, both pass, both write 0. The same for coupons, places, stock, free trials, votes, invitations.
- A code valid once is accepted twenty times, because it is marked as used after the work.
- A limit of attempts on a second factor is passed by sending all the codes together.
- On files: a name is checked, then opened. In between it has become a link to another file, and the program has more rights than who changed it.
- Severity: critical if money or access is multiplied, high if limits of the contract are passed, medium for data that become inconsistent. Say how many requests are needed and whether one account is enough.

## How to recognise it in the code
kind: signs
when: balance, stock, quantity, inventory, coupon, redeem, credits, withdraw, transfer, findUnique, find_or_create_by, get_or_create, updateOrCreate, firstOrCreate, SELECT COUNT, FOR UPDATE, isolation level, existsSync, os.path.exists, file_exists, os.access, access(, stat(, mktemp, tmpnam, INCR, SETNX
- Read of a value, an `if` in the code, then an `UPDATE` that writes the computed value (`balance = 40`) instead of the difference.
- “If it does not exist, create it”, without a unique index: `count() === 0`, `findOne` then `insert`, `find_or_create_by`, `get_or_create`.
- An ORM that reads the object, changes a field and saves all the columns: the change made meanwhile by others disappears.
- A transaction believed to be enough. At `READ COMMITTED` two transactions read the same row: a simple `SELECT` locks nothing.
- A lock in the memory of the process (`Mutex`, `synchronized`, `asyncio.Lock`) with more than one instance running.
- `GET` then `SET` on Redis; `INCR` followed by a separate `EXPIRE`.
- An `await` between check and write in Node or asyncio: also with one process.
- Call to an external service (payment, mail) before writing that it was done.
- `exists`, `stat`, `access` followed by `open`, `unlink`, `chmod` on a path that others can write; fixed names in `/tmp`.

## The safe way
kind: safe
when: transaction, lock, unique, conflict, atomic, version, idempotency, for update, serializable, retry, constraint
- Let the database decide in one statement, and look at how many rows it changed: `UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1`. Zero rows: refused.
- Used once: `UPDATE codes SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL RETURNING id`, before giving anything.
- One for each: a unique index, also partial (`WHERE cancelled_at IS NULL`), and the error of the duplicate treated as an ordinary answer. `INSERT … ON CONFLICT DO NOTHING`.
- Last wall: `CHECK (balance >= 0)`.
- When the decision needs several rows: `SELECT … FOR UPDATE` on the row that represents the whole (the account, the event), always in the same order, in a short transaction. Or `SERIALIZABLE`, with the transaction repeated on error 40001.
- Forms open for minutes: a column `version`, `UPDATE … WHERE id = $1 AND version = $2`, and 409 if no row changes.
- Calls outside: write “under way” with a unique key, commit, call with the same idempotency key, write the outcome. A job looks after those left half way.
- Locks between machines (Redis `SET key token NX PX 30000`) can expire while the work goes on: they are to save work, not to protect money. The database protects that.

### for: javascript, typescript
Prisma: `updateMany({ where: { id, stock: { gte: n } }, data: { stock: { decrement: n } } })` and `count === 1`; the error of duplicates is `P2002`. `$transaction([...])` does not make atomic a read done before it. Mongo: the condition inside the filter of `findOneAndUpdate`.

### for: python
Django: `Account.objects.filter(pk=pk, balance__gte=x).update(balance=F("balance") - x) == 1`; or `select_for_update()` inside `transaction.atomic()`. `get_or_create` is safe only with a unique constraint. `save(update_fields=[…])`. SQLAlchemy: `with_for_update()`, `version_id_col`.

### for: java, kotlin
JPA: `@Version`, and `@Modifying @Query("update … where … and a.balance >= :x")` that returns the number of rows; `@Lock(LockModeType.PESSIMISTIC_WRITE)`. `@Transactional` alone does not prevent it. `synchronized` around a transactional method ends before or after the commit, and works for one instance.

### for: csharp
EF Core: `ExecuteUpdateAsync` with the condition in `Where` and the number of rows; `[Timestamp]` or `IsRowVersion()`, with `DbUpdateConcurrencyException` handled by reading again.

### for: go
`res.RowsAffected()` after the conditional `UPDATE`. For the memory of the process `go test -race`; it does not see races in the database. Files: `os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)`, and `os.Root` (1.24+) for paths from outside.

### for: php
`$n = DB::update('update accounts set balance = balance - ? where id = ? and balance >= ?', [$x, $id, $x]);` and `$n === 1`. Eloquent: `lockForUpdate()` inside `DB::transaction`. `flock` works for one machine.

### for: ruby
`Account.where(id:).where("balance >= ?", x).update_all(["balance = balance - ?", x]) == 1`; `account.with_lock { … }`; `lock_version` for forms. `validates_uniqueness_of` needs the unique index as well.

## Files between check and use
kind: safe
when: exists, access(, stat(, open(, mkstemp, tempfile, symlink, rename, chmod, O_NOFOLLOW, O_EXCL, tmp
- Do not ask first: open, and treat the error. After opening, look at the descriptor (`fstat`), not at the name.
- Create with `O_CREAT|O_EXCL` and rights `0600`; temporary ones with `mkstemp`, `tempfile.NamedTemporaryFile`, `Files.createTempFile`, `os.CreateTemp`.
- Replace a file by writing a new one in the same folder and renaming it.
- Programs with more rights than who calls them do not work in folders that the caller can write. If they must: `O_NOFOLLOW`, functions relative to an open folder (`openat`), and rights lowered before opening.
- Uploads: name chosen by the program, checked and moved in a folder that others do not see, then published.

## How to prove it
kind: check
when: test, concurrent, parallel, race
- On the real engine, not on SQLite in memory: 20 requests together with `Promise.all`, threads or goroutines that wait for the same signal, for an operation that may succeed once. Exactly one 200, and the row has the right value.
- Repeat it 50 times: one lucky passage proves nothing. The test must fail with the old code.
- Two different accounts, two different objects: they still go on together, without waiting for each other.
- Look at the sum: movements added up give the balance.
- Two processes, if the repair is a lock: this shows whether it was only in memory.

## What looks like it and is not
kind: not
- Read, change and write of data that belong to one person only and where the last one may win: preferences, drafts.
- Counters of visits, where one less does not matter.
- Check first and write later, when a unique index or a `CHECK` closes the way: the check is only for a kind message.
- A single consumer for each key (partition of a queue, actor): the order is guaranteed elsewhere; ask how.
