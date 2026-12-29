---
title: Nim
about: Writing Nim with declared exceptions, clear copies, and the checks that stay on in the build people use.
language: nim
checked: 2026-12
versions: 2.4 is the newest stable series (2.4.4, December 2026), 2.2 still gets repairs, 1.6 is out of support. Look at `requires "nim >= …"` in the .nimble file and at `--mm` in nim.cfg or config.nims.
---
Nim reads like Python and compiles through C. Surprises come from what is copied and what is shared, from exceptions nobody
declared, and from the options of the build, which can take the safety checks away.

## How Nim is written
kind: idiom
- `let` first, `const` for what is known when compiling, `var` last. `func` for what has no side effects.
- `object` for values, `ref object` when something is shared or refers to itself. An assignment copies `string`, `seq` and `object`; a `ref` is only one more name for the same thing.
- `result` already exists in every procedure with a result: do not declare another, and do not mix it with `return x` in the same body.
- `fooBar` and `foo_bar` are the same name: use the form of the project (`--styleCheck:usages`). `import std/[os, strutils]`, exported names with `*`.

## Errors
kind: errors
when: try, except, raise, raises, Defect, CatchableError, newException, finally, defer, doAssert, IOError, Result
- `except CatchableError as e`, or the exact class. A bare `except:` also takes the `Defect`, which are mistakes of the program (index, overflow) and with `--panics:on` end it at once.
- `{.raises: [IOError, ValueError].}` on public procedures, or `{.push raises: [].}` at the top of the module: the compiler checks it. Projects with the `results` library use `Result[T, E]` and `valueOr`.
- `raise newException(OrderError, "order " & $id, e)` keeps the cause in `parent`.
- `assert` goes away with `-d:danger`, `doAssert` stays. Neither is for data from outside.

## Memory, threads and async
kind: concurrency
when: async, await, asyncCheck, waitFor, spawn, createThread, gcsafe, ref, ptr, --mm, Channel, Lock, sink, cast[
- ORC is the default from 2.0 and also collects cycles; with `--mm:arc` a cycle is never freed: `{.cursor.}` on the reference that goes back.
- Threads are on by default from 2.0. A `ref` must not pass from one thread to another without isolation; globals need a `Lock` with `{.guard.}`. `{.cast(gcsafe).}` only silences the compiler. `std/threadpool` is deprecated: `malebolgia`, `taskpools`.
- `asyncCheck` raises the error later, in the main loop: `await`, or handle it inside. A call that blocks stops all: `withTimeout` and the asynchronous version. Never `waitFor` inside an `async`.
- `addr s[0]` is not valid any more after `add`, and `cstring` of a temporary points to memory given back.

## Security in Nim
kind: security
when: execCmd, execShellCmd, execProcess, startProcess, rand, db_sqlite, sql", -d:danger, checks:off, staticExec, parseJson, marshal, HttpClient
- `execCmd`, `execShellCmd` and `execProcess` with a text use a shell: `startProcess("git", args = @["log", v], options = {poUsePath})`. `quoteShell` only if there is no other way.
- `-d:release` keeps the checks on indexes and overflow, `-d:danger` removes them: not for programs that read data from outside. The same for `{.push checks: off.}`.
- SQL: `db.exec(sql"INSERT INTO t VALUES (?)", v)`, never `sql("…" & v)`.
- Tokens with `std/sysrand` (`urandom`), not `std/random`, which without `randomize()` always gives the same numbers.
- `newHttpClient(timeout = 5000)`: by default it waits for ever. HTTPS needs `-d:ssl`, and the certificate is checked by default.

## Tests and tools
kind: testing
when: unittest, suite, doAssert, testament, nimble, nimpretty, nph, nimble.lock, nimsuggest
- `nimble test`, with `unittest`: `suite`, `test`, `check a == b`, `expect ValueError:`. `require` stops, `check` goes on.
- Try with the options used in production and with ORC: `nim c -r -d:release --mm:orc tests/t.nim`; `-d:useMalloc` with `--passC:-fsanitize=address --passL:-fsanitize=address` for `ptr` and C. Commit `nimble.lock` in applications.

## Where people go wrong
kind: pitfalls
- `for x in items` gives copies that cannot be changed: `for x in items.mitems`.
- `s[0..n]` includes `n`, `s[0..<n]` does not. `s.len` counts bytes: `runeLen` of `std/unicode`.
- `/` gives a float, `div` a whole number. `int` is as wide as the machine: `int32`, `int64` for formats.
- A closure made in a loop sees the variable as it is at the end: `capture` of `std/sugar`.
- From 2.0 the drivers of databases (`db_connector`) and MD5, SHA-1 (`checksums`) are packages apart. From 2.4 modules that import each other without `{.cyclic.}` are deprecated.
