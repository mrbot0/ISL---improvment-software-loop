---
title: Rust
about: Writing Rust that does not fight the borrow checker, returns its errors, and stays sound where it is async or unsafe.
language: rust
checked: 2026-12
versions: 1.101 is the newest (24 December 2026), one every six weeks, and only the newest gets repairs. Edition 2024 needs 1.85. Look at `edition` and `rust-version` in Cargo.toml.
---
The compiler rules out dangling pointers and data races, not wrong logic, deadlocks, panics on input, leaks or arithmetic that wraps.
What goes wrong is mostly there, in async code, in the few lines that are `unsafe`, and in clones added only to make an error go away.

## How Rust is written now
kind: idiom
- Read `edition` and `rust-version` first: `let` chains (`if let Some(x) = a && x > 0`) need edition 2024 and 1.88, `if let` guards in a `match` 1.95.
- `let Some(user) = find(id) else { return Err(Error::NotFound(id)) };` (1.65+) keeps the normal path at the left margin.
- Parameters borrow: `&str`, `&[T]`, `&Path`, not `&String`, `&Vec<T>`, `&PathBuf`. Take `T` by value when the function keeps it: the caller decides whether to clone.
- `From` for conversions that cannot fail, `TryFrom` for the others; implementing them gives `into()` and `try_into()`. `FromStr` for parsing.
- `LazyLock` and `OnceLock` of the standard library (1.80, 1.70) in place of `lazy_static` and `once_cell`.
- `#[must_use]` on what is useless if ignored. `#[expect(lint, reason = "…")]` (1.81+) in place of `#[allow]`: it warns when it is no longer needed.

## Types that exclude the wrong case
kind: types
when: enum, struct, match, Option, trait, impl, dyn, generic, where, PhantomData, newtype, builder
- An enum with data for each state, not a struct with four `Option` that only make sense in some combinations.
- `struct UserId(u64)`: two numbers with different meanings cannot be exchanged. Validate in the constructor, keep the field private.
- In a `match` on an enum of yours write all the cases: `_ =>` hides the case that somebody adds next year.
- `impl Trait` or a generic when the type is known at compile time, `Box<dyn Trait>` for a mixed list or to compile less. A trait with generic methods or with `async fn` cannot be `dyn` as it is.
- `async fn` in traits (1.75+) does not say whether the future is `Send`: for a public trait write `fn f(&self) -> impl Future<Output = T> + Send`.
- A lifetime in a struct spreads to all who use it: worth it for parsers and iterators; for the rest own the data, or share it with `Arc`.

## Ownership when the compiler refuses
kind: idiom
when: clone(), borrow, &mut, lifetime, 'static, Rc, RefCell, Arc, Cow, mem::take, as_ref, E0502, E0499, E0505, E0382
- “Cannot borrow as mutable” often means that one function does two things. Take the pieces apart: borrowing two different fields is allowed, calling a method on the whole `self` in the middle is not.
- Read the value first, then change: `let id = self.next_id(); self.items.push(id);`. A block `{ … }` ends a borrow early.
- Take a value out of `&mut self` with `Option::take`, `std::mem::take`, `std::mem::replace`: no clone.
- Maps: `map.entry(k).or_insert_with(Vec::new).push(x)` in place of a lookup and an insert. Two elements of a slice: `split_at_mut`, `get_disjoint_mut` (1.86+).
- A `.clone()` added to silence the compiler: is it a copy of an `Arc` (cheap, write `Arc::clone(&x)`) or of the data? In a loop it is the first thing to remove.
- `RefCell` moves the check to when the program runs, and two borrows panic. It is not the way out for an ownership nobody has decided.
- Two `Rc` or `Arc` that point to each other never go away: the child holds a `Weak`. Trees and graphs: a `Vec` of nodes with indices.

## Errors
kind: errors
when: Result, unwrap(), expect(, unwrap_or, anyhow, thiserror, panic!, map_err, Box<dyn Error>, context(, ok()
- A library: an enum with `thiserror`, whose cases the caller can tell apart. An application: `anyhow::Result` with `.context("reading the configuration")` at each step.
- `unwrap()` on what comes from outside (input, network, files, environment, a lock) is a crash waiting. `expect("why it cannot happen")` only when it truly cannot.
- `#[from]` on two cases with the same inner type does not compile, and on `io::Error` loses which file it was: make a case with the path and use `map_err`.
- Show the whole chain: `{err:#}` or `{err:?}` with anyhow. `{err}` prints only the last sentence. Do not put the text of the source in your `Display` if `source()` already returns it.
- `iter.collect::<Result<Vec<_>, _>>()?` stops at the first error; `filter_map(Result::ok)` and `.ok()` throw errors away in silence.
- `let _ = f();` on a `Result` needs a reason. `let _ = lock()` releases at once, `let _guard = lock()` holds until the end of the block.
- A panic in a thread or a task ends up in its `JoinHandle`: read it, or nobody knows. With `panic = "abort"` it ends the process, and `catch_unwind` does nothing.

## Async
kind: concurrency
when: async, await, tokio, spawn, select!, JoinSet, Future, Pin, block_on, spawn_blocking, Stream, timeout(, join!
- A future does nothing until it is awaited or spawned.
- Do not block the threads of the executor: `std::fs`, `std::thread::sleep`, a synchronous driver, a long computation. `tokio::task::spawn_blocking`, and `rayon` for heavy computing.
- A `std::sync::Mutex` for short sections without `.await` inside. Its guard held across an `.await` can block the thread that should release it; with `tokio::spawn` it does not even compile (“future cannot be sent between threads safely”). Close the guard in a block of its own:
```rust
let next = { let mut q = queue.lock().unwrap(); q.pop_front() }; // guard gone here
if let Some(job) = next { run(job).await?; }
```
- `tokio::sync::Mutex` only when the lock really has to cover an `.await`; often a task that owns the data and a channel are simpler.
- Any `.await` may be the last: `select!` and `timeout` drop the future that lost. `read_exact`, `write_all` and your multi-step writes are left half done: keep the same future in the loop (`tokio::pin!`), or run it in a task.
- `tokio::spawn` detaches: dropping the `JoinHandle` does not stop the task and hides its panic. `JoinSet` collects results and aborts the rest when dropped.
- Every call outside has a `tokio::time::timeout`. Channels with a capacity (`mpsc::channel(100)`); the unbounded one is a memory leak when who reads is slow.
- Many requests: `stream::iter(jobs).buffer_unordered(16)`, not `join_all` on ten thousand.

## Threads and locks
kind: concurrency
when: std::thread, Mutex, RwLock, Atomic, Send, Sync, mpsc, rayon, crossbeam, Ordering, thread::scope, Condvar
- `std::thread::scope` (1.63+) lets threads borrow local variables, without `Arc`.
- Two locks: always in the same order. `RwLock` that is read by who already reads can block for ever when a writer is waiting.
- In editions before 2024, the guard made in `if let Some(x) = m.lock().unwrap().get(..)` or in the `match` lives until the end of the whole expression, `else` included: put the value in a variable first. In 2024 `if let` frees it before the `else`; `match` still does not.
- A poisoned lock (a thread panicked while holding it): decide once whether `unwrap()` is right or the data can be trusted (`unwrap_or_else(PoisonError::into_inner)`).
- `Ordering::Relaxed` for counters only. A flag that announces data written by others: `Release` when writing, `Acquire` when reading. In doubt a `Mutex`.
- `load` followed by `store` is not one operation: `fetch_add`, `fetch_update`, `compare_exchange`.

## Unsafe and C
kind: security
when: unsafe, extern "C", *const, *mut, transmute, from_raw_parts, MaybeUninit, CString, CStr, bindgen, no_mangle, static mut, repr(C)
- As little as possible, in a module with a safe function around it that no caller can misuse. Above each block `// SAFETY:` with the reason; `# Safety` in the documentation of an `unsafe fn`. Clippy: `undocumented_unsafe_blocks`.
- Undefined also when “it works”: two living `&mut` to the same data, a `bool` or an enum with a value that does not exist, reading memory that was not set, a reference that is null or not aligned.
- Not `mem::zeroed` or `mem::uninitialized` but `MaybeUninit`. Not `transmute` if `from_ne_bytes`, `to_bits`, `cast()` or `bytemuck` will do.
- `slice::from_raw_parts` refuses a null pointer even with length zero, and C often sends just that: check first.
- `CString::new(s)?.as_ptr()` in one expression points to memory already freed: keep the `CString` in a variable for the whole call.
- Memory is freed by who allocated it: a `Box::into_raw` given to C comes back through a function of yours with `Box::from_raw`.
- `static mut` is almost always wrong: an atomic, a `Mutex`, a `OnceLock`. In edition 2024 references to it are refused, and one writes `unsafe extern "C"` and `#[unsafe(no_mangle)]`.
- `cargo +nightly miri test` on the crate that has the `unsafe`; the sanitizers for code mixed with C.

## Iterators, speed and memory
kind: performance
when: iter(), collect, map(, clone, String, format!, HashMap, Vec::new, BufReader, criterion, inline, LTO
- Measure with `--release`: the debug build is ten times slower. `criterion` or `divan` for a function, `samply` or `perf` for a program.
- `File` has no buffer: `BufReader`, `BufWriter`, and call `flush()?` at the end, because the one done when it is dropped hides the error.
- Do not `collect` in the middle of a chain only to go through it again. `map` with side effects and no consumer does nothing.
- `lines().filter_map(Result::ok)` can turn for ever on a reader that keeps failing: `map_while(Result::ok)`.
- `write!(s, …)` into one `String` in place of many `format!`. The default `HashMap` resists chosen keys and is slowish: `rustc-hash` or `ahash` only for keys that nobody outside chooses.
- Final build: `lto = "thin"`, `codegen-units = 1`. Large generic functions: a thin generic shell on an inner function with fixed types.

## Numbers, text and formats
kind: data
when: as u32, as usize, as i32, checked_, wrapping_, serde, Deserialize, chars(), f64, chrono, SystemTime, from_utf8, overflow
- Overflow panics in debug and wraps in release. For amounts and lengths from outside: `checked_add`, `saturating_sub`, or `overflow-checks = true` in the profile.
- `as` never fails: `300u32 as u8` is 44, `-1i32 as u32` is over four billion. `u8::try_from(n)?`; `u64::from(n)` when it cannot lose anything.
- `len() - 1` on an empty list, and `a - b` with `usize`, go below zero.
- `&s[..10]` panics in the middle of a character: `s.get(..10)`, or `char_indices`. `len()` counts bytes.
- serde: `#[serde(deny_unknown_fields)]` for configuration (it does not go together with `flatten`), `default` for fields added later. `untagged` gives errors that say nothing: prefer `tag = "type"`.
- The order of a `HashMap` changes at each run: `BTreeMap` or a sort for output, tests and hashes.

## Tests
kind: testing
when: #[test], cfg(test), assert_eq!, should_panic, proptest, tokio::test, doctest, insta, nextest, mock
- Inner tests in `mod tests` under `#[cfg(test)]`; those in `tests/` see only the public side, and each file is a program of its own: helpers shared in `tests/common/mod.rs`.
- Return `Result` from a test to use `?`. Check the kind of error: `assert!(matches!(err, Error::NotFound(_)))`. `#[should_panic(expected = "…")]` with the text, otherwise any panic is good.
- Examples in the documentation are compiled and run. `cargo nextest` does not run them: add `cargo test --doc`.
- `proptest` for what must hold for any input (written and read back is the same), `cargo fuzz` for parsers.
- Time in async: `#[tokio::test(start_paused = true)]` makes `sleep` pass at once.

## Security in Rust
kind: security
when: Command::new, sqlx, format!, unwrap, Path, join(, rand, md5, serde_json, build.rs, from_reader, with_capacity, danger_accept_invalid_certs
- A panic on an input is a denial of service: indexing, `unwrap`, slices, division by zero, too deep recursion. In code that reads from outside use `get`, `checked_*`, a limit on depth.
- Do not reserve memory for a length read from the input: `Vec::with_capacity(n)` with n chosen by others. `reader.take(limit)`.
- `base.join(name)` with an absolute `name` throws `base` away, and `..` gets out: accept only `Component::Normal`, then compare after `canonicalize`.
- SQL with `.bind()` or `sqlx::query!`, never `format!`. `Command::new(p).arg(v)` uses no shell; `sh -c` with a joined text does.
- Tokens from the generator of the system (`getrandom`, `OsRng` of `rand`), comparison with `subtle`. `derive(Debug)` prints passwords too: `secrecy`, or a `Debug` by hand.
- `build.rs` and procedural macros run on the machine that compiles: a new dependency is code that you execute. `cargo audit` or `cargo deny check` in CI, `cargo build --locked`.

## Cargo, features and clippy
kind: tooling
when: Cargo.toml, features, dependencies, clippy, rustfmt, workspace, default-features, cfg(feature, Cargo.lock, edition, resolver
- Checks: `cargo fmt --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo test`. Rules of the project in `[lints]` or `[workspace.lints]` (1.74+). `-D warnings` in CI, not `#![deny(warnings)]` in the code, which breaks with each new compiler.
- Features add up: if one crate of the tree switches one on, it is on for all. So a feature never removes or changes something, and there are no two that exclude each other. Try the combinations with `cargo hack --feature-powerset check`.
- Commit `Cargo.lock`. `cargo tree -d` shows the crates present in two versions: types of the same name that do not match come from there.
- A library declares `rust-version` and tries it in CI; `cargo semver-checks` before publishing.

## Where people go wrong
kind: pitfalls
- `Drop` cannot return an error or be async: give a `close(self) -> Result` or a `shutdown().await`. A leak (`mem::forget`, a cycle of `Rc`) is safe, so nothing `unsafe` may count on `Drop` being run.
- `Iterator::zip` stops at the shorter one and says nothing.
- `Ord`, `Eq` and `Hash` written by hand must agree; `f64` has no `Ord`: `sort_by(f64::total_cmp)`.
- `std::env::set_var` is `unsafe` from edition 2024: with other threads running it is undefined. Pass the configuration.
- `match s { NAME => … }` with a `NAME` that is not a constant in scope makes a new variable and takes every case.

## What changed between versions
kind: versions
when: edition, rust-version, MSRV, deprecated, cargo fix, nightly, upgrade, std::i32::MAX, Infallible
- Edition 2024 (1.85): temporaries of `if let` and of the last expression of a block are dropped earlier, `unsafe` operations inside an `unsafe fn` want their own block, `gen` is a keyword, the resolver respects `rust-version`. `cargo fix --edition`, then change the line, then read what it wrote.
- 1.99: `std::i32::MAX` and the other old modules of the integers are deprecated: `i32::MAX`.
- 1.100: the type `!` is stable and `Infallible` is another name for it, so an `impl` for each of the two now clash; allocators of your own for `Box` and `Vec`; `cargo install` follows the lock file of the package.
