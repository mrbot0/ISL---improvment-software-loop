---
title: Scala
about: Scala 3 and 2.13: types that say what can fail, futures and effects under control, implicits that can be read, and the traps of laziness.
language: scala
checked: 2026-12
versions: 3.9 is the LTS (September 2026, needs JDK 17); 3.3 is the LTS before (JDK 8); 2.13 is still maintained, 2.12 lives in sbt 1 and in old Spark. Read scalaVersion in build.sbt.
---
Two Scalas live side by side: with exceptions and `Future` as in Java, or with effects (Cats Effect, ZIO). Find out which one the project speaks before
writing a line. Mixing them, or adding a clever type where a plain one was enough, is the fault seen most often.

## How Scala is written today
kind: idiom
- Closed cases: `enum` in Scala 3, `sealed trait` with `final case class` in 2.13. A `match` that forgets a case only warns: make that warning an error.
- `val` and immutable collections. A `var` inside a function that nobody sees is fine; a `var` in a shared class is not.
- `opaque type OrderId = Long` (3) for an identifier that costs nothing; `extends AnyVal` in 2.13.
- `for` when three or more steps depend on each other. All the steps have the same container: turn an `Option` into an `Either` with `toRight(…)` instead of putting one inside the other.
- Keep the style of the file: indentation or braces, not both. `scalafmt` decides, with `.scalafmt.conf`.
- In Scala 3 `given` and `using` in place of `implicit`, `extension` in place of `implicit class`, `*` in place of `_` in imports. In a project compiled for both versions the old form stays.
- Write the type of every public member and of every `given`: what is inferred can change with the implementation, and break the code compiled against it.
- `return` inside a lambda is an exception in disguise: not to be used.

## Option, Either and errors
kind: errors
when: Option, Either, Try, .get, null, throw, NonFatal, getOrElse, recover, EitherT, Left, Right, Validated, catch
- `.get` on `Option`, `Try` or `Either` is an exception with another name: `fold`, `getOrElse`, `toRight(OrderNotFound(id))`.
- `null` from Java: `Option(javaCall())`. `Some(null)` is a `Some`.
- Expected errors in the type, `Either[OrderError, Order]` with a closed list of cases. Exceptions for what is broken.
- `Try` around Java code, near it. `Try(x).toOption` throws the reason away.
- `catch { case NonFatal(e) => … }`: `case e: Throwable` and `case _` also take `OutOfMemoryError`, `InterruptedException` and the signals of the runtime.
- `for` on `Either` stops at the first error. To collect all of them: `Validated` or `parTraverse` of Cats, `validate` of ZIO.
- With effects, do not `throw` inside `map`: `raiseError`, `ZIO.fail`.

## Future and effects
kind: concurrency
when: Future, ExecutionContext, Await.result, Promise, IO, ZIO, unsafeRunSync, Future.sequence, Future.traverse, blocking, parTraverse, Fiber, Ref, cats.effect, Akka, Pekko
- A `Future` starts when it is created: two of them made before the `for` run together, made inside it run one after the other. It cannot be cancelled.
- `ExecutionContext.global` has as many threads as cores: blocking code wants a pool of its own, or `blocking { }`. `Await.result` only in `main` and in tests.
- `Future.traverse(ids)(load)` starts them all at once: ten thousand requests. In groups, with a stream, or `parTraverseN(8)`.
- Shared state in a `var` read and written from several `Future`: `AtomicReference`, `Ref`, or an actor.
- An `IO` or a `ZIO` that is not joined to the rest does nothing: `log.info("x"); save(o)` runs only the second. Turn on `-Wnonunit-statement` and `-Wvalue-discard`.
- `unsafeRunSync` only at the edge of the program. `IO.blocking(…)` and `ZIO.attemptBlocking(…)` for JDBC and files; `Future` enters with `IO.fromFuture(IO(f))`, which delays its start.
- What is opened is a `Resource` or a `ZLayer`, so that it is closed on cancellation too.
- In an actor never touch its state from the callback of a `Future`: `pipeTo(self)`. Akka from 2.7 has a commercial licence; Pekko is the free continuation.

## Collections
kind: performance
when: map, flatMap, foldLeft, groupBy, toMap, mapValues, LazyList, .view, iterator, Seq, Vector, List, Array, length, head, zip, Stream
- `List` is good at the head: `list(i)`, `length`, `:+` go through all of it. `Vector` or `ArraySeq` for access by position.
- `head`, `last`, `max`, `reduce` throw when it is empty: `headOption`, `maxOption`, `reduceOption`.
- `mapValues` and `filterKeys` are views that compute again at each reading, and cannot be serialised by Spark: `view.mapValues(f).toMap`.
- `toMap` keeps the last of two equal keys in silence. `zip` cuts at the shorter: `zipAll`, or check.
- `map` on a `Set` can give fewer elements, on a `Map` as well when the keys become equal.
- An `iterator` is read once. `LazyList` keeps what it has computed as long as somebody holds its head.
- `Array` compares by identity: `sameElements`. In a `case class` use `ArraySeq` or `Vector`.
- Long chains on large collections: `view` or `iterator`, and one `toVector` at the end.

## Tests and build
kind: tooling
when: build.sbt, sbt, scalaVersion, crossScalaVersions, scalacOptions, scalafix, scalafmt, munit, ScalaTest, ScalaCheck, eviction, %%, plugins.sbt, mill, assembly
- Options that find faults: `-deprecation -feature -Wunused:all -Werror` in Scala 3, with `-Wsafe-init`; in 2.13 `-Xlint -Werror`. `-Werror` in CI, not while writing.
- `%%` adds the binary version of Scala, `%%%` the platform too. Libraries for 2.13, 3 and 2.12 do not mix: `NoSuchMethodError` is this. Read the eviction errors, do not silence them with `evictionErrorLevel`.
- `sbt "scalafmtCheckAll; test"` in one start. `+test` when `crossScalaVersions` has more than one. One line at the root compiles everything: `sbt "orders/test"`.
- `munit` or `ScalaTest`: follow the project. A test that returns a `Future` is waited for only by the asynchronous styles (`AsyncFunSuite`, `munit.FunSuite`, `CatsEffectSuite`); in the others it passes always.
- `assertEquals(obtained, expected)` in munit, in this order. ScalaCheck for laws: write then read gives back the same.
- A macro or an inferred `given` that slows the compilation: `-Vprofile` in Scala 3 shows where, a written type usually cures it.

## Security in Scala
kind: security
when: sql", #$, Fragment.const, scala.sys.process, Process(, XML.loadString, ObjectInputStream, Random, executeQuery, Html(, @Html, Ok(, play.api
- In Slick `sql"… id = $id"` sends a parameter, `#$id` pastes the text: the second only for names chosen from a fixed list. In Doobie the same for `Fragment.const`. With the plain `s"…"` the query is open.
- `"rm " + name !` gives a line to a parser that splits on blanks: `Seq("rm", "--", name).!`. Not `Seq("sh", "-c", …)`.
- `scala.util.Random` can be predicted: `java.security.SecureRandom`.
- `XML.loadString` with a parser that refuses `DOCTYPE`: old versions of scala-xml read external entities.
- Java serialisation is never for data from outside, not even between actors: Jackson or Protobuf in Akka and Pekko.
- In the templates of Play `@value` is escaped, `@Html(value)` is not. Do not remove the CSRF filter for the whole application because of one route.
- `toString` of a `case class` prints everything, passwords included: a type of its own with `override def toString`.

## Where people go wrong
kind: pitfalls
- `==` between types that have nothing in common compiles and is false: `order == customer`. In Scala 3 `import scala.language.strictEquality`.
- In a `match`, `case limit =>` with a small letter declares a new name and takes everything: `` case `limit` => `` or `Limit`.
- `case xs: List[String]` checks only that it is a list: types are erased.
- A `val` of a trait used by another one before it is set is null or 0: `lazy val`, a parameter of the trait (3), or `def`.
- `lazy val` takes a lock: two that wait for each other stop.
- `def f() { … }` without `=` is gone in Scala 3; `: Unit =`.
- Two implicit candidates in scope, or none after an import was removed “because unused”: compile before taking away an import.

## What changed between versions
kind: versions
when: scalaVersion, implicit, Predef, procedure syntax, -source, cross-build, TASTy, JavaConverters, compiler-plugin, Spark, upgrade
- 2.13 from 2.12: `scala.jdk.CollectionConverters` in place of `JavaConverters`, `LazyList` in place of `Stream`, `to(List)` in place of `to[List]`, `Seq` is immutable.
- Scala 3 reads libraries of 2.13 (`cross(CrossVersion.for3Use2_13)`), but not their macros.
- From 3.8 JDK 17 is needed and the standard library is compiled with Scala 3. A library that serves everybody stays on 3.3, an application goes to 3.9.
- To move from 2.13 to 3: `-Xsource:3` on 2.13, repair the warnings, then `-source:3.0-migration -rewrite`. First check that every compiler plugin and macro has a version for 3.
- Code for Spark: the version of Scala is the one of the cluster, not the newest.
