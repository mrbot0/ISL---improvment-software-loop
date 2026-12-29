---
title: Elixir
about: Writing Elixir with clear results, processes that are supervised and never become a queue, and no atoms made from input.
language: elixir
checked: 2026-12
versions: 1.20 is the newest (June 2026) and needs Erlang/OTP 27 or later, 29 included. Look at `elixir:` in mix.exs and at `.tool-versions`.
---
Data never changes and work lives in processes that share nothing. Faults come from elsewhere: one process through which everything
passes, mailboxes that grow, results that nobody looks at, and habits of object languages carried into GenServers.

## How Elixir is written now
kind: idiom
- `mix format` decides the form. Take data apart in the heads of the functions, with guards, before writing `if` and `cond`.
- `with` for steps that may each fail. The `else` only to translate, and if it has many cases it is a sign that the steps should return errors already clear.
- A function that may fail returns `{:ok, value}` or `{:error, reason}`; the twin with `!` raises. Not `nil`, not `false`.
- `map.key` when the key must be there (it raises), `map[:key]` when it may be missing (it gives nil). For data from outside `Map.fetch/2`.
- Structs with `@enforce_keys`; behaviours for parts that are exchanged; protocols only for data of others.
- A module is for functions, a process is for state, for limits or for faults to be isolated. Code that only computes does not go in a GenServer.

## Errors, exits and supervision
kind: errors
when: try, rescue, raise, catch, {:error, exit, Supervisor, link, trap_exit, terminate, restart:, max_restarts, with
- An expected failure is a value, an impossible one is a crash: do not write `rescue` around everything, the supervisor starts again from a good state.
- `rescue` does not take exits: a `GenServer.call` that runs out of time is an `exit`, seen by `catch :exit, reason`.
- `{:ok, x} = f()` is right where a failure means that something is broken, not on what a user typed.
- `restart: :transient` for work that ends, `:temporary` for what must not start again. More than 3 restarts in 5 seconds (the default) bring down the supervisor, and then the level above: a service that does not answer must not make `init/1` fail.
- Long work at the start goes in `handle_continue/2`: `init/1` blocks the whole tree.
- `terminate/2` is not always called (kill, crash of the node): do not count on it to save data.

## Processes, GenServer and tasks
kind: concurrency
when: GenServer, handle_call, handle_cast, handle_info, Task, Agent, send(, receive do, spawn, Registry, :ets, PubSub, Task.async, DynamicSupervisor
- A GenServer does one thing at a time: slow work inside `handle_call` makes all wait, and after 5 seconds the callers exit. Do the work in the caller or in a `Task`, or answer later with `GenServer.reply/2`.
- `cast` has no answer and no brake: messages pile up until memory ends. Use `call` where who sends must slow down.
- Two GenServers that `call` each other stand still until the time runs out, and one that calls itself exits at once.
- `Task.async` is linked to who starts it and must be awaited. If its failure must not take down the caller: `Task.Supervisor.async_nolink`. Never a bare `spawn`.
- Lists of work: `Task.async_stream(items, &fetch/1, max_concurrency: 10, timeout: 10_000, on_timeout: :kill_task)`.
- State read by many: ETS with `read_concurrency: true`, or `:persistent_term` for what almost never changes.
- A module with its own `handle_info/2` needs a last clause that logs unknown messages: without it the first one that arrives is a crash.

## Types
kind: types
when: @spec, @type, dialyzer, defstruct, @enforce_keys, is_binary, is_atom, @callback, when is_, typespec
- From 1.20 the compiler infers types also from guards, whole bodies, and between applications, and warns about clauses that can never match: such a warning is a fault, not noise.
- `@spec` is not checked by the compiler: Dialyzer does (`mix dialyzer`), and it reports only what surely fails.
- Write a `@spec` for public functions, with precise types: `{:ok, User.t()} | {:error, :not_found}`, not `any()`.
- A string is a binary `"abc"`; `~c"abc"` is a list of numbers, needed by many functions of Erlang: `String.to_charlist/1`.

## Text, time and collections
kind: data
when: DateTime, NaiveDateTime, Date, Decimal, Timex, String.length, byte_size, length(, ++, File.stream!, Jason, Enum.sort
- `Date`, `DateTime` and `Decimal` are not compared with `<` or `>`: those compare the inner fields in alphabetical order. `DateTime.compare/2`, `Date.before?/2`, `Enum.sort(dates, Date)`.
- `NaiveDateTime` has no zone: for an instant `DateTime.utc_now/0`. Zones other than UTC need a database (`tz`, `tzdata`) in the configuration.
- `length(list) == 0` goes through everything: `list == []`. `list ++ [x]` in a loop is quadratic: put in front and `Enum.reverse/1`.
- `String.length/1` counts what a person sees, `byte_size/1` the bytes. A small part of a large binary keeps it all in memory: `:binary.copy/1`.
- From 1.18 there is a `JSON` module; projects with `Jason` go on with that.

## Tests
kind: testing
when: ExUnit, test ", describe, Mox, async: true, setup, assert_receive, start_supervised, StreamData, capture_log, Bypass
- `async: true` where nothing global is touched: names of processes, `Application.put_env`, ETS with a name. With Ecto the sandbox in the right mode, and `allow` for the other processes.
- `start_supervised!/1` and not `start_link`: it is stopped before the next test.
- `assert_receive msg, 500` waits; `assert_received` does not. No `Process.sleep` to wait for something.
- `assert {:ok, %User{id: ^id}} = f()`: without the `^` the pattern accepts any value.
- Mox on a behaviour, for the edges only; `StreamData` for what must hold for any input.

## Security in Elixir
kind: security
when: String.to_atom, binary_to_term, Code.eval_string, System.cmd, :os.cmd, fragment(, raw(, Plug, cookie, keys: :atoms, apply(, secure_compare
- Atoms are never freed, and about a million end the node: `String.to_existing_atom/1` or a map of allowed words, never `String.to_atom/1` nor `keys: :atoms` on data from outside.
- `:erlang.binary_to_term/1` on outside data can create functions and atoms: `Plug.Crypto.non_executable_binary_to_term(bin, [:safe])`, or JSON.
- `System.cmd("git", ["log", ref])` uses no shell; `:os.cmd` does.
- Ecto: values with `^`, never a text joined into `Repo.query` or built for `fragment`. `cast/3` with the explicit list of fields.
- `Plug.Crypto.secure_compare/2` for tokens. `raw/1` only on text made by you. `@derive {Inspect, except: [:password]}` keeps secrets out of the log.
- Nodes joined in a cluster trust each other in everything: the cookie is not a protection on an open network.
- `mix deps.audit`, `mix hex.audit`, and `mix sobelow` with Phoenix.

## Mix and configuration
kind: tooling
when: mix.exs, mix.lock, config/, runtime.exs, Application.get_env, compile_env, credo, releases, hex, umbrella
- What depends on the machine goes in `config/runtime.exs`: `config.exs` is read when compiling, and in a release it keeps the values of who built it.
- `Application.get_env` in the body of a function; in a module attribute only `Application.compile_env`.
- Checks: `mix format --check-formatted`, `mix compile --warnings-as-errors`, `mix credo`, `mix dialyzer`, `mix test`. Commit `mix.lock`.
- Slow compilation comes from modules that depend on others when compiling: `mix xref graph --label compile-connected`.

## Where people go wrong
kind: pitfalls
- Assigning inside an `if`, a `case` or a function of `Enum.each` changes nothing outside: use the value that the expression returns.
- `%{}` as a pattern matches every map, not the empty one: `map when map == %{}` or `map_size(map) == 0`.
- With OTP 28 or later a regular expression cannot be kept in a module attribute: write it in the function.
- `Enum.map` whose result nobody uses is an `Enum.each`; a `for` without `into:` always makes a list.
- 1.20: in patterns `<<x::size(^n)>>` needs the `^`, `require` no longer gives the module back when compiling, the backends of Logger are deprecated in favour of handlers.
