---
title: Crystal
about: Writing Crystal with nil handled by the compiler, fibers that end, and code ready for more than one thread.
language: crystal
checked: 2026-12
versions: 1.22 is the newest (1.22.3, November 2026). Look at `crystal:` in shard.yml; execution contexts are the default from 1.21.
---
Crystal looks like Ruby and is compiled with types found by itself. What is only a habit in Ruby may not compile here, and what
compiles can still stop at `not_nil!`, block a fiber or, now, run on another thread.

## How Crystal is written
kind: idiom
- Write the types of parameters and results in public methods, and of the instance variables: the errors become short and the compiler faster.
- `getter`, `property`, and `getter?` for booleans. `record Point, x : Int32, y : Int32` for values that do not change.
- `struct` is copied at each passage: small and unchanging. What changes or is shared is a `class`.
- A `case` whose branches begin with `in` (`in Int32`, `in String`, `in .paid?`) must cover all the cases; with `when` a missing one passes.
- `crystal tool format`. Macros only where a method or a generic is not enough: `{{ debug }}` shows what they write.
- Do not carry Ruby over by heart: no `send`, no `method_missing` at run time, `'a'` is a character and `"a"` a text.

## Nil and types
kind: types
when: not_nil!, Nil, .try, is_a?, responds_to?, .as(, .as?, typeof, property?, getter?
- `T?` is `T | Nil`. An `if @name` does not make the variable safe, because another fiber may change it: `if name = @name`.
- `not_nil!` and `.as(T)` are promises that end in an exception: `raise "…"` with a reason, `.as?(T)`, or `||`.
- A union that grows by itself (`Int32 | String | Nil`) is often a branch without a value: read the type with `typeof` or `crystal tool context`.

## Errors
kind: errors
when: rescue, raise, ensure, begin, Exception, retry, KeyError, IO::Error, cause, exit
- `rescue ex : IO::Error`, with the class. A bare `rescue` also takes `IndexError` and the failure of `not_nil!`.
- `raise PaymentError.new("order #{id}", cause: ex)` keeps the cause.
- An exception in a fiber is printed and the program goes on: send it on a channel, or give the fiber its own `rescue`.
- Sums that do not fit raise `OverflowError`; `&+` wraps, only on purpose. `to_i` raises on wrong text, `to_i?` gives nil.

## Fibers, channels and threads
kind: concurrency
when: spawn, Channel, Fiber, Mutex, select, WaitGroup, sleep, ExecutionContext, preview_mt, Atomic, same_thread
- The program ends with the main fiber: wait with a `WaitGroup` or a channel, never with `sleep`.
- `Channel(T).new(10)`: without a number who sends waits for who receives, and stays for ever if that one has left. `select` with `when timeout(5.seconds)`.
- Fibers change only where they wait: a long computation stops the others. `Fiber.yield`, or a context of its own (`Fiber::ExecutionContext`).
- From 1.21 fibers are no longer tied to a thread, and with more parallelism they really run together: shared `Hash` and `Array` behind a `Mutex`, counters in `Atomic`. `spawn(same_thread: true)` raises in a parallel context.

## Security in Crystal
kind: security
when: Process.run, shell: true, ECR, HTML.escape, DB.open, db.query, db.exec, Random, HTTP::Client, to_unsafe, Pointer, lib, verify_mode
- `Process.run("git", ["log", v])` without `shell: true`. Backticks use a shell.
- ECR does not escape: `HTML.escape(v)` on each value.
- `db.query("SELECT * FROM orders WHERE id = ?", id)` (`$1` with PostgreSQL), never text with `#{…}`.
- `Random::Secure.hex(32)` for tokens, `Crypto::Subtle.constant_time_compare`, `Crypto::Bcrypt::Password`.
- `HTTP::Client` has no time limits until you give them: `connect_timeout`, `read_timeout`.
- `lib`, `Pointer`, `to_unsafe`, `uninitialized`: the checks end there. Memory given to C must stay referenced by Crystal.

## Tests, builds and pitfalls
kind: pitfalls
- `crystal spec`, `crystal tool format --check`, `ameba`. `shards install --frozen` in CI, with `shard.lock` committed.
- A method that nobody calls is not checked: a library with an error compiles until somebody uses it. The specs must call everything, also the generic ones with their types.
- `/` between whole numbers gives a float, `//` a whole number. A literal is `Int32`: `1_i64`.
- `JSON::Serializable` ignores unknown fields: `JSON::Serializable::Strict` for configuration. Fields that may be missing are `T?`.
- 1.22: `Process.fork` is gone, and writing on a closed pipe of the output ends the program. 1.21: no more fall back to the old PCRE.
