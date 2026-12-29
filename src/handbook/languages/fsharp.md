---
title: F#
about: F# with types that exclude the wrong states, errors as values, task and async told apart, and care where it meets the rest of .NET.
language: fsharp
checked: 2026-12
versions: F# 11 with .NET 11 (November 2026), F# 10 with .NET 10 (LTS). Nullable references from F# 9. Read TargetFramework and LangVersion in the .fsproj.
---
The compiler of F# finds most mistakes, as long as the types say what may happen. What escapes it are the borders: null from C#, exceptions, tasks that
have already started, sequences computed twice. Files are compiled in the order of the project, and a file sees only those above it.

## How F# is written today
kind: idiom
- A state that cannot exist should not be possible to write: `type Payment = Unpaid | Paid of Receipt`, not a record with a `bool` and an optional field.
- One-case unions for identifiers, `type OrderId = OrderId of int64`, with `[<Struct>]` when they are many. Units of measure for quantities: `10m<eur>`.
- A constructor that checks is `private`, with a module that has `create: string -> Result<Email, string>`.
- `match` without `_` on your own unions: a new case then gives FS0025 at each place to touch. `<WarningsAsErrors>FS0025</WarningsAsErrors>`.
- In F# 11 a record can take the fields of another: `{ ...row; Id = id }`. Fantomas formats, in the way the project has set.

## Errors, options and null
kind: errors
when: Result, Option, failwith, raise, try, reraise, Error, Ok, null, isNull, Option.ofObj, invalidArg, exn, Some, .Value
- Expected errors are a `Result` with a union for the cases. Exceptions for faults and for what the libraries of .NET throw. Not `Result<_, exn>` and not `Result` for everything.
- `failwith "x"` can only be caught by its text: `raise (OrderNotFoundException id)`, or `invalidArg (nameof id) "…"`.
- `with | :? TimeoutException as e -> …`: a `with _ ->` hides all the rest. To go on, `reraise ()`, only directly inside the `with`.
- `option.Value`, `List.head`, `Map.find`, `Seq.head` throw: `match`, `List.tryHead`, `Map.tryFind`.
- Values from C# can be null even in types that F# believes without it: `Option.ofObj` at the border, or `<Nullable>enable</Nullable>` (F# 9+), which writes `string | null`.

## task, async and shared state
kind: concurrency
when: async, task, let!, do!, return!, Async.RunSynchronously, Async.AwaitTask, Async.Parallel, Task, CancellationToken, MailboxProcessor, lock, use!
- `task { }` starts at once, runs once and wants its `CancellationToken` passed by hand. `async { }` is a description: it starts when somebody runs it, every time from the beginning, and carries the token along.
- In code that talks with .NET libraries `task`; do not change one into the other in the middle of a project.
- `let! x = …` waits, `let x = …` keeps the task. A `do` in place of `do!` does not wait, and the error is lost.
- `Async.AwaitTask` can wrap the exception in an `AggregateException`: a `:? HttpRequestException` does not take it. From F# 11 `Async.Await` gives the original one.
- `Async.Parallel` starts everything together: `Async.Parallel(jobs, maxDegreeOfParallelism = 8)`.
- `Async.RunSynchronously` only in `main` and in scripts: on a server it blocks a thread.
- `use` closes at the end of the block, `use!` for what comes from a `let!`. `use _ = …` works too.

## Collections and speed
kind: performance
when: Seq, List, Array, Map, dict, seq, @, List.map, Seq.cache, yield, inline, ResizeArray, StringBuilder, sprintf, printfn
- `seq { }` is computed again at each reading, queries to the database included: `Seq.toArray` once, `Seq.cache` when only the first ones are needed.
- `list @ [x]` in a loop is quadratic: `x :: list` and `List.rev`, or `ResizeArray`. Access by position on a `list` goes through it: `array`.
- `sprintf "%s"` is slow in hot code: `$"{x}"`, `String.Concat`. Measure with BenchmarkDotNet in Release.

## Security in F#
kind: security
when: SqlCommand, sprintf, Process.Start, Random, BinaryFormatter, HttpClient, SqlDataProvider, File, Path.Combine, TypeNameHandling
- A query made with `sprintf` or `$"…"` is open to injection: parameters, `Dapper` with an anonymous record `{| id = id |}`, or a type provider that checks the text while compiling.
- `System.Random` can be predicted: `RandomNumberGenerator.GetBytes 32`.
- `ProcessStartInfo` with `ArgumentList.Add`, not a joined text.
- The connection text that a type provider uses while compiling ends up in the assembly: a database of development there, the real one while running.

## Where people go wrong
kind: pitfalls
- `f x, y` is a pair made of `f x` and `y`. `n -1` calls `n` with `-1`: write `n - 1`.
- `=` compares the content of records, unions, lists and also arrays; `.Equals` and the key of a `Dictionary` compare arrays by identity.
- In a `match`, a name that is not a known case takes everything: `| Limit ->` with `Limit` written wrong is a variable. FS0049 warns.
- A value ignored gives only the warning FS0020: `|> ignore` on a `Task` hides that nobody waits for it.
- `let x = DateTime.Now` in a module is computed once: `let now () = …`.
- The rule on generality: `let empty = ResizeArray()` in a module stays without a type until its first use decides it.
- In F# 11 `$"{total:F2}"` always writes a point, not the comma of the machine: for text shown to people give the culture.
- Files in the wrong order in the `.fsproj` give “not defined” for things that exist. Types that need each other: `and`, or `module rec`.
