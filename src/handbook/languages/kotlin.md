---
title: Kotlin
about: Kotlin that keeps its promises about null, coroutines that end with the scope that started them, flows, and living together with Java.
language: kotlin
checked: 2026-12
versions: 2.5 is the newest (December 2026), 2.4 is of June 2026 and has only the new compiler (K2). Read the version of the Kotlin plugin in libs.versions.toml or build.gradle.kts.
---
Kotlin removes null errors from its own code and lets them back in from Java, from `!!` and from `lateinit`. Its other source of faults is
coroutines: cancellation is an exception, and code that catches everything breaks it without a sign.

## How Kotlin is written today
kind: idiom
- `val` before `var`, `List` before `MutableList`. A `List` is read-only for you, not immutable: code that holds the mutable one can still change it. `toList()` at the edge makes a copy.
- A closed set of cases is a `sealed interface` with `data class` and `data object` (1.9+) inside; `when` over it without `else`, so that a new case does not compile until it is handled. Conditions on a branch: `is Paid if order.late ->` (2.2+).
- `data class` for values only. `copy` skips nothing but goes around a private constructor: check in `init`, and annotate with `@ConsistentCopyVisibility` (2.0.20+).
- One value with a meaning: `@JvmInline value class OrderId(val value: Long)` costs nothing and stops two identifiers from being exchanged.
- Destructuring by position is fragile: when a field is added in the middle, `val (id, name) = user` changes meaning. From 2.5 `(val id, val name) = user` goes by name.
- `require(x > 0) { "…" }` for arguments, `check(open) { "…" }` for state.
- An extension function is chosen by the type written in the code, not by the object. If the class has a member with the same signature, the member always wins.

```kotlin
sealed interface Outcome {
    data class Paid(val receipt: String) : Outcome
    data object Refused : Outcome
}
fun text(o: Outcome): String = when (o) {
    is Outcome.Paid -> "receipt ${o.receipt}"
    Outcome.Refused -> "refused"
}
```

## Null safety
kind: types
when: !!, ?., ?:, lateinit, null, requireNotNull, as?, let, NullPointerException, by lazy, isInitialized, filterNotNull
- `!!` is a finding unless the line before proves it. `requireNotNull(x) { "order without customer" }` says what was missing; `?: return`, `?: throw …` say what to do.
- Values that come from Java without annotations have a type such as `String!`: the compiler does not check. Write the type yourself, `val name: String? = javaUser.name`, at the first line where they enter.
- A `var` property cannot be narrowed after a check, because somebody may change it in between: copy it in a local `val`.
- `x?.let { a(it) } ?: b()` runs `b()` also when `a` returns null. With two real branches write `if`.
- `lateinit` only where a framework sets the field later. In other places `by lazy`, or a parameter of the constructor. It throws `UninitializedPropertyAccessException`.
- In generics `T` accepts null: `fun <T : Any> first(xs: List<T>): T` when it must not.
- `as` throws, `as?` gives null. `as List<String>` checks only that it is a list.

## Errors
kind: errors
when: try, catch, throw, runCatching, Result, getOrNull, onFailure, Exception, Throwable, CancellationException, @Throws, error(
- There are no checked exceptions: nobody tells you what a function throws. Catch narrow types where something can be done, and translate at the border of a layer with the cause: `throw StorageException("order $id", e)`.
- For failures that are part of the work (refused payment, name taken) return a sealed type. An exception for what is not expected.
- `runCatching` catches `Throwable`: also `OutOfMemoryError`, and also the `CancellationException` of coroutines. In a `suspend` function use `try` with a precise type.
- `catch (e: Exception)` around a call that suspends: first `if (e is CancellationException) throw e`, or `currentCoroutineContext().ensureActive()` as first line of the handler.
- `Result.getOrNull()` and `getOrDefault` throw the reason away: log it with `onFailure` before.
- Functions called from Java that throw checked exceptions need `@Throws(IOException::class)`.

## Coroutines and their scope
kind: concurrency
when: suspend, launch, async, coroutineScope, supervisorScope, GlobalScope, runBlocking, withContext, Dispatchers, Job, SupervisorJob, withTimeout, Mutex, CoroutineScope, delay, NonCancellable
- A coroutine belongs to a scope that ends: `viewModelScope`, `lifecycleScope`, the call of Ktor. `GlobalScope` and `CoroutineScope(…)` made inside a function are leaks: nobody cancels them.
- To do things together in a `suspend` function: `coroutineScope { val a = async { … }; val b = async { … }; a.await() + b.await() }`. If one fails the other is cancelled. With `supervisorScope` they are independent, and each one handles its error.
- Do not pass `Job()` or `SupervisorJob()` to `launch(…)` or `withContext(…)`: it cuts the link with the parent, and cancellation no longer arrives.
- `async` keeps its exception until `await`, but cancels the parent at once: a `try` around `await` does not save the scope. Put the `try` inside, or use `supervisorScope`.
- A `suspend` function can be called from any thread: a function that blocks moves its own work, with `withContext(Dispatchers.IO)`. JDBC, files and `Thread.sleep` on `Dispatchers.Default` or on `Main` stop the others. Dispatchers are passed in, so that tests can change them.
- Cancellation works only at points that suspend: in a long computation call `ensureActive()`. For blocking code `runInterruptible`.
- `withTimeout` throws a kind of `CancellationException`, which can end the coroutine in silence: `withTimeoutOrNull`, and handle the null.
- To clean up after cancellation, what suspends in `finally` goes in `withContext(NonCancellable)`.
- `Mutex` in place of `synchronized` around code that suspends; it is not reentrant. At most n at once: `Semaphore(n)`, or `Dispatchers.IO.limitedParallelism(n)`.
- `runBlocking` only in `main` and in tests of old code: on a thread of a server or on the main thread of a phone it stops everything, and can deadlock.

## Flow
kind: concurrency
when: Flow, StateFlow, SharedFlow, MutableStateFlow, collect, flowOn, stateIn, shareIn, callbackFlow, channelFlow, collectLatest, emit, WhileSubscribed, catch
- A `Flow` starts again for each collector: two collectors make two requests. To share: `stateIn(scope, SharingStarted.WhileSubscribed(5_000), initial)`.
- `StateFlow` keeps only the last value and drops those equal to the one before: right for state, wrong for events. Changing a list inside it is not seen: `state.update { it.copy(items = it.items + x) }`, which is also safe among threads.
- `MutableSharedFlow()` without `replay` loses what is emitted when nobody listens. For an event that must arrive, a `Channel` or a field in the state.
- `flowOn(Dispatchers.IO)` acts on what is above it. `withContext` around `emit` inside `flow { }` throws.
- `catch { }` sees only errors from above: those in `collect` pass through. Put the work in `onEach`, before `catch`.
- From callbacks: `callbackFlow { …; awaitClose { unregister() } }`. Without `awaitClose` it throws, and the listener stays.
- `collectLatest` and `flatMapLatest` cancel the work on the old value: right for a search field, wrong for saving.

## Together with Java
kind: types
when: @JvmStatic, @JvmOverloads, @JvmField, @JvmName, companion object, Java, Jackson, ObjectMapper, kotlin-spring, allOpen, kotlin-jpa, jsr305, JSpecify, SAM
- Classes are `final`: Spring and Mockito that make subclasses need the plugin `kotlin("plugin.spring")`, JPA needs `kotlin("plugin.jpa")` for the empty constructor. Do not write `open` everywhere by hand.
- Entities of JPA are not `data class`: `equals`, `hashCode` and `toString` load the collections and change with the identifier.
- Jackson without `jackson-module-kotlin` ignores defaults and puts null in a type that does not accept it. Annotations on a constructor property: `@field:NotBlank`, otherwise older compilers put them on the parameter, where the validator does not look.
- JSpecify annotations are errors by default since 2.1; for the old ones `-Xjsr305=strict`.
- For callers in Java: `@JvmOverloads` for default arguments, `@JvmStatic` in a companion, `@file:JvmName("Dates")` for functions outside classes.
- A `suspend` function is not callable from Java as it is: give a `CompletableFuture` with `scope.future { }`.

## Collections, text and numbers
kind: performance
when: map, filter, sequence, asSequence, groupBy, associateBy, toInt, Double, BigDecimal, String.format, lowercase, contentEquals, buildList, Regex
- Each `map` or `filter` on a list makes a new list: `asSequence()` when the steps are many and the elements thousands, not for ten.
- `associateBy` keeps the last of two equal keys and says nothing: `groupBy` when there can be more than one.
- Arrays compare by identity, also inside a `data class`: `contentEquals`, or a `List`.
- `==` on `BigDecimal` looks at the scale: `compareTo(other) == 0`. Money never in `Double`.
- `Int` overflows in silence: `Math.addExact`, or `Long`. `toInt()` on text throws: `toIntOrNull()`.
- `"%.2f".format(x)` uses the locale of the machine: `format(Locale.ROOT, x)`. `lowercase()` does not depend on it.
- `kotlin.time.Clock` and `Instant` are in the standard library (stable since 2.3).

## Tests and tools
kind: testing
when: runTest, TestDispatcher, StandardTestDispatcher, Dispatchers.setMain, MockK, mockk, coEvery, Turbine, kotest, detekt, ktlint, kotlin.test, advanceUntilIdle, kapt, ksp
- `runTest { }` for code that suspends: `delay` passes at once. `launch` inside it does not start immediately: `advanceUntilIdle()` or `runCurrent()`. Coroutines that never end go in `backgroundScope`.
- Code that names `Dispatchers.Main` needs `Dispatchers.setMain(StandardTestDispatcher())` before, and `resetMain()` after. All the dispatchers of a test must share one scheduler.
- MockK: `coEvery` and `coVerify` for `suspend`. No `relaxed = true` by habit: it hides calls nobody foresaw.
- Flows with Turbine: `flow.test { assertEquals(Loading, awaitItem()); … }`.
- KSP in place of kapt, where the library has it. `jvmToolchain(21)` for the level of the JVM, `explicitApi()` in a library.
- Run what the project has: `./gradlew check`, with detekt and ktlint. The unused results that 2.5 reports are often real faults: a `map` or a `trim()` whose value nobody took.

## Security in Kotlin
kind: security
when: ObjectInputStream, Runtime.getRuntime, ProcessBuilder, Random, SecureRandom, rawQuery, execSQL, createQuery, toString, trustAll, X509TrustManager, Serializable, exec(, File(
- A string template in SQL is injection, however elegant: `"… where id = $id"`. Parameters: `?` in JDBC, `:id` in Room and JPA, the DSL in Exposed. `exec("…$x")` of Exposed is a raw door.
- `kotlin.random.Random` can be predicted: `java.security.SecureRandom` for tokens.
- The `toString()` of a `data class` prints passwords and tokens in the logs: a `value class` with its own `toString`, or leave the field out of the constructor.
- `ProcessBuilder("git", "show", "--", name)`, never a single text given to a shell.
- `File(base, name)` with `../` in the name goes out: `File(base, name).canonicalFile.startsWith(base.canonicalFile)`, checked before opening.
- An `X509TrustManager` with empty methods, also “only for debug”, ends up in the product.

## Where people go wrong
kind: pitfalls
- Properties are initialised from the top down: an `init` that uses one declared further down finds null or 0. The same with an `open` member called by the constructor.
- `return` inside the lambda of `forEach` leaves the outer function; `return@forEach` passes to the next element.
- `{ x -> { save(x) } }` returns a function and saves nothing: one pair of braces too many.
- `by lazy` takes a lock: a cycle between two of them deadlocks.
- Default arguments of an overridden function come from the base class, and cannot be written again.
- `object` is a singleton for the life of the process: a `Context` or a user kept there stays.

## What changed between versions
kind: versions
when: kotlinOptions, compilerOptions, languageVersion, kotlin-android-extensions, kapt, K2, apiVersion, Xcontext-receivers, enumValues, upgrade
- 2.0: the new compiler, with smart casts that see more; the Compose compiler is a plugin of Kotlin, `org.jetbrains.kotlin.plugin.compose`, with the same version.
- 2.2: conditions in `when`, `break` and `continue` inside inline lambdas, `$$"…"` for text with dollars; `kotlinOptions { }` becomes `kotlin { compilerOptions { } }`.
- 2.4: context parameters (`context(log: Logger)`) are stable and the old context receivers are gone; K1 and `-language-version=1.9` are gone.
- 2.5: destructuring by name, warnings on results not used, the compiler no longer runs on a JDK 8; language versions 2.0 and 2.1 are not accepted.
