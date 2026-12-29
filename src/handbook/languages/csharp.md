---
title: C#
about: C# on .NET 8 to 11: null that the compiler checks, async that does not block, objects given back, and the traps of LINQ and of dependency injection.
language: csharp
checked: 2026-12
versions: C# 15 with .NET 11 (November 2026); .NET 10 with C# 14 is the LTS; .NET 8 and 9 left support in November 2026. Read TargetFramework: it decides the language version.
---
The compiler of C# knows a lot, if it is allowed to speak: nullable references on, warnings as errors. What it does not see are tasks nobody awaits,
queries run twice, and services that live longer than what they hold. Most faults of a .NET program are there.

## How modern C# is written
kind: idiom
- Data that only carries values: `public sealed record OrderLine(string Sku, int Quantity);`. `with` copies the surface: a list inside is shared by both copies, and two records with equal lists are not equal.
- `required` (C# 11) and `init` for what must be given at creation, without a constructor of ten parameters.
- Primary constructors of a class (C# 12): the parameters are captured, can be changed, and are not `readonly`. Do not use the same one to set a property and inside a method: it is stored twice.
- `switch` as an expression with patterns. On ordinary types keep `_ => throw new UnreachableException()`. With `union` and `closed` (C# 15) the compiler knows all the cases: leave `_` out.
- Collection expressions `[1, 2, .. others]` (C# 12), file-scoped namespaces, `"""` for JSON and SQL (C# 11), `is null` and `is not null`.
- `field` in the body of a property (C# 14) in place of a private field written by hand; `order?.Note = text` (C# 14).
- Do not set `LangVersion` to `latest`: what compiles then depends on the machine. Follow `.editorconfig` for `var`, braces and names.

## Nullable references
kind: types
when: null, Nullable, NullReferenceException, string?, ?., ??, null!, required, ArgumentNullException, NotNullWhen, CS8600, CS8602, CS8618, default!
- `<Nullable>enable</Nullable>` for the project, or `#nullable enable` file by file in an old one. It only warns: `<WarningsAsErrors>nullable</WarningsAsErrors>` gives it teeth.
- `!` does not check anything, it silences. Write a check instead: `ArgumentNullException.ThrowIfNull(order)` (.NET 6+), `?? throw new OrderNotFoundException(id)`.
- The annotations are not there at run time. Data that comes from JSON, from a database, from old libraries or from reflection can be `null` in a property that is not nullable.
- `System.Text.Json` respects them only with `RespectNullableAnnotations = true` (.NET 9+). `required` properties missing in the JSON throw.
- CS8618 on a property is not repaired with `= null!` or `= ""`: make it `required`, or nullable if it can be missing.
- `bool TryGet(string key, [NotNullWhen(true)] out Order? order)` tells the compiler what the result means.

## Exceptions
kind: errors
when: try, catch, throw, finally, Exception, throw ex, AggregateException, InnerException, LogError, ILogger, when (, OperationCanceledException, ArgumentException
- `throw;` keeps the trace, `throw ex;` starts it again from there. Later, or from another thread: `ExceptionDispatchInfo.Capture(ex).Throw()`.
- A filter instead of catch and throw again: `catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)`.
- `catch (Exception)` only at the edge of a request, a message or a job. An empty `catch` is a finding.
- `OperationCanceledException` means that somebody asked to stop: let it pass, do not log it as an error. An `HttpClient` that times out throws `TaskCanceledException` too: look whether your own token was the one cancelled.
- Log with a template, not an interpolated string: `logger.LogError(ex, "Order {OrderId} not saved", id)`. The exception is the first argument. With `$"…"` the fields cannot be searched, and the text is built even when the level is off.
- An exception that leaves `ExecuteAsync` of a `BackgroundService` stops the whole host (.NET 6+): catch inside the loop.

## async and await
kind: concurrency
when: async, await, Task, ValueTask, .Result, .Wait(, GetAwaiter, ConfigureAwait, CancellationToken, Task.Run, async void, WhenAll, IAsyncEnumerable, TaskCompletionSource
- `.Result`, `.Wait()` and `.GetAwaiter().GetResult()` block a thread, and deadlock where there is a synchronisation context (WinForms, WPF, old ASP.NET). Async goes all the way up.
- `async void` only for event handlers: its exception ends the process and nobody can await it. The same for an `async` lambda given where an `Action` is expected, such as `List.ForEach`.
- A library writes `ConfigureAwait(false)` at each `await`. The code of an ASP.NET Core application does not need it: there is no context.
- Take a `CancellationToken` as last parameter and pass it to every call that accepts one. CA2016 finds where it is forgotten.
- Do not return a task out of a `using` without awaiting: `using var c = …; return c.GetAsync(url);` disposes the client while it works.
- `await Task.WhenAll(tasks)` throws only the first exception; the others are in the `Exception` of the task it returned. To limit how many run: `Parallel.ForEachAsync` with `MaxDegreeOfParallelism` (.NET 6+).
- A time limit on what has none: `await work.WaitAsync(TimeSpan.FromSeconds(5), token)` (.NET 6+). It stops the waiting, not the work.
- A `ValueTask` is awaited once and not kept. `Task.Run` in a web request only moves work from one thread of the pool to another.
- A task started and forgotten loses its errors and dies with the process: a `Channel` and a `BackgroundService`.

## Locks and shared state
kind: concurrency
when: lock, lock (, Monitor, SemaphoreSlim, ConcurrentDictionary, Interlocked, static, volatile, Channel, Parallel, Lazy, GetOrAdd
- `await` is not allowed inside `lock`: `SemaphoreSlim(1, 1)` with `await gate.WaitAsync(token)` before the `try` and `Release()` in the `finally`. It is not reentrant.
- Lock on a private object: `private readonly Lock _gate = new();` (.NET 9+), before that an `object`. Do not pass a `Lock` as an `object`: it stops being one (CS9216).
- The function given to `ConcurrentDictionary.GetOrAdd` can run more than once: `GetOrAdd(key, k => new Lazy<Client>(() => Create(k))).Value`.
- Between producers and consumers: `Channel.CreateBounded<T>(100)`, where the limit makes the producers wait.

## Giving back what was taken
kind: resources
when: IDisposable, IAsyncDisposable, using, Dispose, DisposeAsync, HttpClient, FileStream, Stream, finalizer, CancellationTokenSource, event, +=, Timer
- `using var` or `await using var` for everything that is `IDisposable`. `await using` for streams that write and for transactions: `Dispose` would write in a blocking way.
- `HttpClient`: not one for each call, which exhausts the ports, and not one for ever, which ignores changes of DNS. `IHttpClientFactory`, or a static one with `SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }`.
- In your own `sealed` class a `Dispose()` that disposes the fields is enough. A finalizer only with a raw handle of the system, and there `SafeHandle` is better.
- What the container created, the container disposes. Never `Dispose` on a service that was injected.
- `Stream.Read` may give fewer bytes than asked: `ReadExactlyAsync` (.NET 7+), or a loop.
- `publisher.Changed += OnChanged` keeps the subscriber alive as long as the publisher: take it away in `Dispose`. With a lambda it cannot be taken away.

## LINQ
kind: performance
when: Where(, Select(, ToList(, FirstOrDefault, IEnumerable, IQueryable, Count(), Any(, GroupBy, OrderBy, ToDictionary, yield, System.Linq
- A query runs when it is read, each time it is read. An `IEnumerable` used twice asks the database twice, or gives two different answers: `ToList()` once, at the point where it is decided.
- An exception thrown in a `Select` appears far away, where somebody goes through it; a `using` around a query that is returned is already closed by then.
- `IQueryable` becomes SQL, `IEnumerable` works in memory: one method that takes `IEnumerable` in the middle brings the whole table over.
- `Any()` and not `Count() > 0`. On a `List`, `Count` and `Exists`.
- `Single` when a second one would be a fault, `First` only with an `OrderBy`. `FirstOrDefault()` on numbers gives 0, which is also a value.
- A second `OrderBy` throws the first away: `ThenBy`. `ToDictionary` throws on two equal keys.

## Memory and speed
kind: performance
when: Span, ReadOnlySpan, Memory<, stackalloc, ArrayPool, StringBuilder, Substring, struct, boxing, BenchmarkDotNet, GC, Regex, params
- Measure with BenchmarkDotNet in Release and with `dotnet-counters` and `dotnet-trace` on the running program. Then only the hot path.
- To cut text without copying: `ReadOnlySpan<char>` and `AsSpan(0, 10)`; `int.Parse` accepts it. A span cannot be a field of a class nor live across an `await`: there `ReadOnlyMemory<char>`.
- `ArrayPool<byte>.Shared.Rent(n)` gives an array of at least `n`, with old content: use the length you asked for, and `Return` in a `finally`, once.
- `stackalloc` with a small constant limit and never in a loop or with a size from outside: a stack overflow cannot be caught.
- `[GeneratedRegex]` (.NET 7+) in place of `new Regex` at every call. `FrozenDictionary` (.NET 8+) for tables read very often and never changed.
- A `struct` is small and `readonly`. A mutable one, changed through a property or in a `foreach`, changes a copy.

## Text, numbers and dates
kind: data
when: decimal, double, DateTime, DateTimeOffset, DateTime.Now, TimeProvider, ToString(, Parse(, CultureInfo, StringComparison, ToLower, Math.Round, checked, JsonSerializer
- `DateTimeOffset.UtcNow` for events; `DateOnly` (.NET 6+) for a date. A `DateTime` loses its `Kind` when it goes through a database. Take a `TimeProvider` (.NET 8+): tests can stop time.
- `decimal` for money. `Math.Round(2.5m)` is 2: say `MidpointRounding.AwayFromZero` when that is the rule.
- `ToString()` and `Parse` follow the culture of the machine: `1.5` becomes `1,5`. For files, keys and protocols `CultureInfo.InvariantCulture`.
- Comparing: `string.Equals(a, b, StringComparison.OrdinalIgnoreCase)`, not `ToLower()`. `StartsWith(string)` and `IndexOf(string)` use the culture, `Contains` does not.
- An `int` overflows in silence, except where `checked` is on. `(int)` cuts, `Convert.ToInt32` rounds.
- `JsonSerializerOptions` is created once: a new one at each call throws away what it had learned. By default names are compared with their case, except in ASP.NET Core.

## Services and their lifetimes
kind: tooling
when: AddSingleton, AddScoped, AddTransient, IServiceProvider, IServiceCollection, IServiceScopeFactory, GetRequiredService, IOptions, IHostedService, BackgroundService, AddDbContext
- A singleton that takes a scoped service in its constructor keeps the first one for ever: a `DbContext` shared by all the requests. `ValidateScopes` and `ValidateOnBuild` find it at start; by default they are on only in Development.
- In a `BackgroundService` open a scope for each unit of work: `await using var scope = scopes.CreateAsyncScope();`, with an `IServiceScopeFactory`.
- Settings: `AddOptions<MailOptions>().BindConfiguration("Mail").ValidateDataAnnotations().ValidateOnStart()`. `IOptions` never changes, `IOptionsMonitor` does, `IOptionsSnapshot` is scoped.

## Tests
kind: testing
when: xunit, [Fact], [Theory], Assert, InlineData, Moq, NSubstitute, FluentAssertions, NUnit, MSTest, IClassFixture, WebApplicationFactory, dotnet test
- xUnit makes a new object of the class for each test: the constructor prepares, `Dispose` cleans. What costs goes in an `IClassFixture<T>`. Different classes run at the same time: no shared files, ports or static fields.
- xUnit v3 is the package `xunit.v3`, and the test project is an executable (`OutputType` `Exe`). `IAsyncLifetime` returns `ValueTask` there. Pass `TestContext.Current.CancellationToken`.
- `await Assert.ThrowsAsync<OrderNotFoundException>(() => service.Get(42))`: without the `await` the test always passes. Tests return `Task`, never `async void`.
- FluentAssertions from version 8 has a paid licence for companies: do not raise its version without saying so.
- Look at the count: `dotnet test` with a runner that is missing finds no tests and can end well.

## Projects and checks
kind: tooling
when: csproj, PackageReference, Directory.Build.props, Directory.Packages.props, global.json, TargetFramework, TreatWarningsAsErrors, editorconfig, dotnet format, NuGet, packages.lock.json
- Common settings in `Directory.Build.props`, versions in `Directory.Packages.props` with `ManagePackageVersionsCentrally`: then `PackageReference` has no `Version`.
- `global.json` fixes the SDK. If it asks for one that is not installed, say it: do not change the file.
- `TreatWarningsAsErrors` at least in CI, `AnalysisLevel` `latest-recommended`, `EnforceCodeStyleInBuild`. Disable a rule in `.editorconfig` with the reason, not with `#pragma` all around.
- `dotnet restore --locked-mode` in CI when there is a `packages.lock.json`. `dotnet list package --vulnerable --include-transitive` shows the known holes.
- Trimming and Native AOT break reflection: the warnings IL2026 and IL3050 are real errors. JSON then needs a `JsonSerializerContext`.

## Security in C#
kind: security
when: BinaryFormatter, TypeNameHandling, SqlCommand, FromSqlRaw, Process.Start, Path.Combine, MD5, Random, XmlDocument, DtdProcessing, ServerCertificateCustomValidationCallback, ZipArchive, Regex, Rfc2898DeriveBytes, XmlSerializer
- `BinaryFormatter`, and in Newtonsoft `TypeNameHandling` other than `None`, create the types named by whoever wrote the data. The first throws since .NET 9: do not bring it back with the compatibility package.
- SQL with parameters. `FromSqlRaw($"… {id}")` is open to injection, `FromSql($"… {id}")` is not: one word of difference.
- `Path.Combine(root, name)` with an absolute `name` gives `name`. `Path.GetFullPath`, then check that the result starts with the root and its final separator.
- `Process.Start` with `ArgumentList.Add(value)` and `UseShellExecute = false`, not a string of arguments.
- `RandomNumberGenerator.GetHexString(64)` or `GetBytes(32)` for tokens, never `Random`. `CryptographicOperations.FixedTimeEquals` to compare. Passwords: `PasswordHasher<T>`, or `Rfc2898DeriveBytes.Pbkdf2` with SHA-256 and hundreds of thousands of rounds.
- `ServerCertificateCustomValidationCallback = (…) => true` accepts anybody.
- A `Regex` on text from outside: `RegexOptions.NonBacktracking` (.NET 7+) or a `matchTimeout`.

## Where people go wrong
kind: pitfalls
- `a == b` on two variables of type `object` compares identity, whatever is inside.
- `const` in a library is copied into the programs that use it: when it changes, they must be compiled again. `static readonly`.
- An `enum` accepts any number: `(State)42` is valid. `Enum.IsDefined` on what comes from outside.
- A static constructor that fails makes the type unusable until the process ends, with `TypeInitializationException`: the reason is in `InnerException`.

## What changed between versions
kind: versions
when: TargetFramework, net8.0, net9.0, net10.0, net11.0, net48, netstandard2.0, LangVersion, Obsolete, SYSLIB, upgrade, preview
- .NET 8 and 9 ended in November 2026: go to 10, supported until November 2028. .NET Framework 4.8 stays with C# 7.3.
- C# 13: `Lock`, `params` with spans. C# 14: `extension` blocks, `field`, `a?.B = c`; spans are preferred to arrays in choosing a method, so `array.Reverse()` can become the one that reverses in place when the target is older.
- C# 15: `public union Pet(Cat, Dog);`, `closed` classes, `[with(StringComparer.OrdinalIgnoreCase), .. names]`, `break outer;` with a label on the loop.
- .NET 11 wants a processor with x86-64-v2, and has an async made by the runtime that is switched on with `<Features>runtime-async=on</Features>`.
- .NET 10 has async LINQ inside: remove the package `System.Linq.Async`, or the calls become ambiguous.
