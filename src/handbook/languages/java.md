---
title: Java
about: Java as it is written from 17 to 27: closed data types, errors that are not lost, threads that are cheap, and the old habits to drop.
language: java
checked: 2026-12
versions: 27 is the newest (September 2026); 25 is the LTS, 21 and 17 the LTS before. Read maven.compiler.release or the toolchain of Gradle first: a feature of 21 does not compile with release 17.
---
Java checks types strictly and hides three things from the compiler: `null`, other code that touches the same object, and exceptions that somebody swallowed.
The level set in the project decides what may be used, not the JDK installed on the machine.

## How modern Java is written
kind: idiom
- Data that only carries values is a `record` (16+). Copy in the compact constructor: `items = List.copyOf(items);`, because a mutable list inside stays mutable.
- A closed set of cases is a `sealed interface` (17+) with records inside, taken apart by a `switch` with patterns (21+). Leave out `default`: a new case then breaks the build where it must be handled.
- `switch` as an expression with `->` (14+), `if (o instanceof Order order && order.isOpen())` (16+), `_` for a variable that is not used (22+).
- `var` when the right side already says the type. `var list = new ArrayList<>()` is a list of `Object`.
- `List.of`, `Map.of` (9+) are immutable and refuse `null`, also in `contains(null)`. `Arrays.asList` is a window on the array: `set` works, `add` throws.

```java
sealed interface Payment permits Card, Transfer {}
record Card(String last4) implements Payment {}
record Transfer(String iban) implements Payment {}

String label(Payment p) {
    return switch (p) {
        case Card(var last4) -> "card " + last4;
        case Transfer t when t.iban().startsWith("IT") -> "domestic";
        case Transfer t -> "abroad";
    };
}
```

## Null, Optional and generics
kind: types
when: Optional, null, NullPointerException, @Nullable, @NonNull, orElse, isPresent, .get(), requireNonNull, JSpecify, unchecked, SuppressWarnings
- `Optional` is a return type for “there may be none”. Not a field, not a parameter, never `null` itself, and not around a collection: return an empty list.
- Not `isPresent()` and then `get()`: `map`, `filter`, `orElseThrow(() -> new OrderNotFound(id))`.
- `orElse(load())` always runs `load()`. When the alternative costs or has effects: `orElseGet(this::load)`.
- Nullness for tools: JSpecify, `@NullMarked` on the package and `@Nullable` on the exceptions, checked by NullAway or the IDE.
- Unboxing a `null` throws in places that look innocent: `int n = map.get(key)`, and `flag ? 1 : integerOrNull`.

## Exceptions
kind: errors
when: try, catch, throw, throws, finally, Exception, RuntimeException, InterruptedException, printStackTrace, log.error, Throwable, ScheduledExecutorService
- Catch the type you can do something about. `catch (Exception e)` only at the edge: a request, a message, a job. Never `Throwable` or `Error` to go on.
- Keep the cause: `throw new StorageException("order " + id, e)`. Without `e` the reason is lost for good.
- `log.error("order {} not saved", id, e)`: the exception is the last argument and has no `{}` of its own. `log.error(e.getMessage())` often prints `null`; `printStackTrace()` goes past the log.
- `InterruptedException`: pass it on, or call `Thread.currentThread().interrupt()` before leaving. An empty catch makes the thread impossible to stop.
- `return` or `throw` inside `finally` cancels the exception that was passing.
- An exception of a task given to `submit` stays inside its `Future`: without `get()` nobody knows. In a `ScheduledExecutorService` one exception ends all the runs that were to come: catch inside the task.
- `assert` is off in production unless somebody passes `-ea`: never for input or permissions.

## Streams and collections
kind: performance
when: stream, .stream(, parallelStream, Collectors, toMap, groupingBy, flatMap, HashMap, ArrayList, LinkedList, StringBuilder, String.matches, JMH
- `Stream.toList()` (16+) gives a list that cannot be changed; `Collectors.toList()` today gives an `ArrayList`. Replacing one with the other breaks the code that adds to the result.
- `Collectors.toMap` throws on two equal keys and on a `null` value: give the merge function, or use `groupingBy`.
- No effects in `map`, `filter`, `peek`: `peek` can be skipped when only the count is asked. To do something for each element, a `for`.
- `parallelStream` shares one pool with the whole process: never with I/O or locks, and only after measuring.
- `list.contains` and `list.remove(0)` in a loop are quadratic: `HashSet`, `ArrayDeque`. `LinkedList` is almost never the right one.
- `String.matches` and `replaceAll` compile the expression every time: keep a `static final Pattern`.
- Measure with JFR on the real program and JMH for one method. `System.nanoTime()` around a loop measures the compiler warming up.

## Virtual threads and pools
kind: concurrency
when: Thread, ExecutorService, Executors, newVirtualThreadPerTaskExecutor, CompletableFuture, ThreadLocal, ScopedValue, StructuredTaskScope, supplyAsync, Semaphore, ForkJoinPool, submit(
- Virtual threads (21+) are for waiting, one per task and never pooled: `try (var ex = Executors.newVirtualThreadPerTaskExecutor()) { … }`. For computing, a fixed pool as large as the cores.
- With a virtual thread for each request, the pool of threads no longer protects what is behind it: limit the calls to a database or a service with a `Semaphore`.
- Pinning: up to 23, waiting inside `synchronized` keeps the carrier thread busy, and enough of them block the program. On 21 use `ReentrantLock` around I/O and look for `jdk.VirtualThreadPinned` in JFR. From 24 only native calls and class initialisers still pin.
- `ThreadLocal` as a cache of heavy objects multiplies with virtual threads; in a pool, without `remove()`, its value reaches the next request. For values that go down with a request, `ScopedValue` (25+).
- `CompletableFuture.supplyAsync(f)` without an executor uses the common pool: pass yours. Always a limit, `orTimeout(2, SECONDS)` (9+), and an end that sees the error: `join()` or `whenComplete`.
- Structured concurrency is still in preview in 27: in a product use an executor in a `try`, whose `close()` (19+) waits for all.
- `newFixedThreadPool` has a queue without end: memory grows when work comes faster than it is done. `ThreadPoolExecutor` with an `ArrayBlockingQueue` and a policy for refusals.

## Shared state and the memory model
kind: concurrency
when: volatile, synchronized, AtomicInteger, AtomicReference, ConcurrentHashMap, ReentrantLock, wait(, notify, computeIfAbsent, LongAdder, getInstance, putIfAbsent
- Without `volatile`, a lock or a `final` field, another thread may never see a write, or see an object half built. Objects with only `final` fields pass between threads safely.
- `volatile` makes writes visible, not `count++` atomic: `AtomicInteger`, or `LongAdder` for counters with many writers.
- “If absent, then put” on a `ConcurrentHashMap` is two steps: `computeIfAbsent`, `merge`. Inside those functions do not touch the same map and do nothing slow.
- Lock on a `private final Object`, never on `this`, on a `String` or on a boxed number. Two locks always in the same order.
- `lock.lock()` is the line before the `try`, `unlock()` is in its `finally`. `wait()` stays in a `while` that checks the condition again.
- `SimpleDateFormat`, `Matcher`, `MessageDigest` are not to be shared. `DateTimeFormatter`, `Pattern`, `HttpClient` and a configured `ObjectMapper` are.

## equals, hashCode and compareTo
kind: data
when: equals, hashCode, compareTo, Comparator, HashSet, HashMap, TreeMap, TreeSet, @EqualsAndHashCode, Comparable
- The two are written together, over the same fields. Fields that change make an element disappear inside a `HashSet`.
- A record writes them for you, except for arrays, which are compared by identity: use a `List`.
- `==` between `Integer`, `Long` or `String` compares identity: from -128 to 127 it seems to work, and tests use small numbers. `Objects.equals(a, b)`.
- `compareTo` never by subtraction, which overflows: `Integer.compare(a, b)`, `Comparator.comparing(Order::date).thenComparing(Order::id)`.
- `TreeSet` and `TreeMap` take as equal what compares to 0: two orders of the same date become one, unless the comparison ends with a unique key.
- A JPA entity: equality on a natural key, or on the identifier with a constant `hashCode`; never over all fields or over collections that load lazily.

## Money, dates and text
kind: data
when: BigDecimal, double, float, LocalDate, LocalDateTime, ZonedDateTime, Instant, Calendar, SimpleDateFormat, DateTimeFormatter, toLowerCase, getBytes, RoundingMode, Math.abs
- Money: `new BigDecimal("0.10")`, never `new BigDecimal(0.1)`. `divide` without scale and `RoundingMode` throws when the result has no end. `equals` takes `2.0` and `2.00` as different: `compareTo`.
- `int` overflows in silence: `Math.addExact`, `Math.toIntExact`. `Math.abs(Integer.MIN_VALUE)` is negative: for an index, `Math.floorMod(hash, n)`. `1000 * 60 * 60 * 24 * 30` is already wrong: `1000L`.
- An event is an `Instant`; an appointment is a `LocalDateTime` with its `ZoneId`; a birthday a `LocalDate`. `LocalDateTime.now()` for an event loses the zone.
- “One day later” is `plusDays(1)` on a `ZonedDateTime`, not 24 hours. Take a `Clock` as a parameter: tests can then stop time.
- In a pattern `YYYY` is the year of the week, wrong around New Year: `yyyy`. `mm` is minutes.
- `toLowerCase(Locale.ROOT)` for keys and codes. `String.format` takes the decimal comma from the machine.
- Up to 17 the default character set is the one of the machine: `getBytes(StandardCharsets.UTF_8)`. From 18 it is UTF-8.

## Closing what was opened
kind: resources
when: InputStream, FileReader, Files.lines, Files.walk, Files.list, Connection, PreparedStatement, ResultSet, AutoCloseable, close(), finalize, HttpClient, HttpURLConnection, createTempFile
- Everything that is `AutoCloseable` goes in the head of a `try (…)`, each one in a variable of its own. That includes the streams of `Files.lines`, `Files.list` and `Files.walk`.
- `HttpClient` (11+) once for the whole application, with `connectTimeout`, and `timeout` on each request: without them it waits forever. `HttpURLConnection` has no limits either unless they are set.
- Close the response of OkHttp and Apache HttpClient on errors too, otherwise the pool is empty after some hundreds of failures.
- Connections: from the pool, for as short as possible, never held during a call to another service. When it runs dry, `leakDetectionThreshold` of HikariCP says which code keeps them.

## Tests
kind: testing
when: @Test, junit, jupiter, assertThrows, assertEquals, Mockito, @Mock, @ParameterizedTest, AssertJ, assertThat, Testcontainers, @BeforeEach, surefire
- JUnit 6 (Java 17+) and 5 share the package `org.junit.jupiter.api`; `org.junit.Test` is JUnit 4. With the two mixed in one class, half of the methods are not run.
- `assertThrows(OrderNotFound.class, () -> service.find(42))` with only the call that must fail inside the lambda.
- `@ParameterizedTest` with `@CsvSource`, `@EnumSource` or `@MethodSource` for tables of cases: empty, one, the limit, one beyond.
- Mock what is at the edges, not values and records. A stub that Mockito reports as unused is removed, not made `lenient()`.
- The database in a test is the real engine, with Testcontainers: H2 accepts and refuses different SQL.
- Look at the number of tests in the report: with Surefire older than 2.22, or Gradle without `useJUnitPlatform()`, JUnit 5 tests are not run and the build is green. Gradle 9 also wants `junit-platform-launcher` among `testRuntimeOnly`.

## Maven, Gradle and the checks
kind: tooling
when: pom.xml, build.gradle, mvn, gradlew, dependencyManagement, maven.compiler.release, toolchain, libs.versions.toml, annotationProcessor, lombok, errorprone, SNAPSHOT, NoSuchMethodError
- Use the wrapper of the project: `./mvnw -B verify`, `./gradlew build`. Maven 4 is still a release candidate; Gradle 9 needs Java 17 to run, whatever it compiles for.
- The level is one number: `maven.compiler.release` (or the toolchain in Gradle), not `source` and `target`, which let methods of a newer JDK through.
- Two versions of one library: Maven takes the nearest in the tree, Gradle the highest. `NoSuchMethodError` at run time is this: `mvn dependency:tree`, `gradlew dependencyInsight --dependency jackson-databind`.
- From 23 the compiler does not run annotation processors it merely finds on the class path: with Lombok or MapStruct declare them in `annotationProcessorPaths`, or set `<proc>full</proc>`.

## Security in Java
kind: security
when: ObjectInputStream, readObject, createStatement, DocumentBuilderFactory, SAXParserFactory, XMLInputFactory, Runtime.exec, ProcessBuilder, Cipher, MessageDigest, SecureRandom, new Random, TrustManager, activateDefaultTyping, Yaml, ZipInputStream, InitialContext, ScriptEngine
- `ObjectInputStream.readObject` on data from outside can run code of the classes that are around. Use JSON; where it must stay, an `ObjectInputFilter` with the list of the classes allowed.
- Jackson: no `activateDefaultTyping` and no `@JsonTypeInfo(use = Id.CLASS)` on data that comes in: `Id.NAME` with a closed list. SnakeYAML before 2.0: `new Yaml(new SafeConstructor())`.
- XML parsers read external entities by default: `factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)`; for `XMLInputFactory`, `SUPPORT_DTD` to `false`.
- SQL: `prepareStatement` with `?`. A prepared statement built with `+` is as open as a plain one, and so is JPQL.
- `new ProcessBuilder("git", "log", "--", name)` with separate arguments, never `sh -c` with a value inside. Read its output, or it stops when the buffer is full.
- `Cipher.getInstance("AES")` means ECB: `AES/GCM/NoPadding`, with a new 12-byte nonce each time. `SecureRandom` for tokens, `MessageDigest.isEqual` to compare them. Passwords with Argon2 or bcrypt.
- A `TrustManager` with empty methods, or a `HostnameVerifier` that returns `true`, accepts anybody.
- Names from a zip or from a user: `Path p = base.resolve(name).normalize(); if (!p.startsWith(base)) throw …`, with `base` absolute and normalised.

## Where people go wrong
kind: pitfalls
- Removing from a list inside its `for`: `ConcurrentModificationException`, or an element skipped in silence. `removeIf`.
- `list.remove(5)` removes the position, `list.remove(Integer.valueOf(5))` the value.
- `split(".")` splits on any character: the argument is a regular expression. `split(",")` drops the empty pieces at the end: `split(",", -1)`.
- A static `Map` used as a cache never empties: Caffeine with a maximum size and a time.
- The `ordinal()` of an `enum` saved in a database changes meaning when a value is added in the middle. Save the name.

## What changed between versions
kind: versions
when: javax, sun.misc.Unsafe, --add-opens, --illegal-access, sourceCompatibility, SecurityManager, finalize, InaccessibleObjectException, UnsupportedClassVersionError, jdeps, upgrade
- 11: JAXB, JAX-WS and `javax.annotation` are no longer in the JDK and become dependencies.
- 17: records, sealed types and text blocks are there; reflection into the JDK is refused (`InaccessibleObjectException`). `--add-opens` is a loan: update the library first.
- 21: virtual threads, patterns in `switch`, `getFirst()` and `reversed()` on lists. 22: `_`, and the foreign function API in place of JNI.
- 25: `ScopedValue`, `Stream.gather` (24), code before `super(…)`, `import module`, `void main()` without a class.
- 24: the Security Manager is off for good. 26: changing a `final` field by reflection warns. 27: G1 is the default collector on small machines too, object headers are smaller.
- To upgrade: first the libraries that touch bytecode (Lombok, Mockito with ByteBuddy, ASM, JaCoCo), then `jdeprscan` and `jdeps --jdk-internals` on your jars, then `release`. One LTS at a time.
