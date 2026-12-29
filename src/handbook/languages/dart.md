---
title: Dart
about: Dart 3 with sound null safety, sealed types and patterns, futures that are awaited, streams that are closed, and what changes on the web.
language: dart
checked: 2026-12
versions: 3.14 is the newest (November 2026, with Flutter 3.50). The lower limit of sdk under environment in pubspec.yaml decides which syntax is allowed.
---
Dart runs one event loop for each isolate: nothing is parallel, everything interleaves at the `await`. Its faults are futures nobody waits for,
subscriptions nobody cancels, `dynamic` that comes in with JSON, and `!` put where the compiler complained.

## How Dart is written today
kind: idiom
- A closed set of cases is a `sealed class` (3.0+), and `switch` as an expression over it, without `_`: a new case then does not compile until it is handled.
- Two or three values that go back together are a record: `(int, String)` or `({int page, String text})`. With a name and rules of their own, a class.
- Patterns to take apart and check at the same time: `if (json case {'id': int id, 'name': String name})`.
- `final` for what does not change, `const` for constructors and values known while compiling. Class modifiers `final`, `interface`, `base` (3.0+) where a package must keep the right to change.
- Dot shorthands where the type is known: `alignment: .center` (3.10+). Private fields as named parameters: `Point({required this._x})`, called with `x:` (3.12+). Primary constructors: `class Point(var int x, var int y);` (3.13+).
- Collections: `[...items, if (more) last, ?maybeNull]` (the `?` from 3.8). Lists compare by identity: `ListEquality` of `package:collection`.
- `extension type OrderId(int value)` (3.3+) for an identifier that must not be exchanged with another; it does not exist while running.

## Null, dynamic and JSON
kind: types
when: late, dynamic, jsonDecode, Map<String, Object?, fromJson, toJson, .cast<, Null check operator, strict-casts, as Map, as List, as String
- `!` throws “Null check operator used on a null value” far from the cause. `if (x case final value?)`, `??`, or a parameter that does not accept null.
- A field is narrowed after a check only if it is `final` and private (3.2+): otherwise copy it into a local variable.
- `late` moves the check to when the program runs: only where the value surely comes before (`initState`). `late final x = compute();` is lazy, and that is its good use.
- `jsonDecode` gives `dynamic`, and with `dynamic` every mistake compiles. Give it a type at once: `final json = jsonDecode(body) as Map<String, Object?>;`.
- `json['tags'] as List<String>` throws: the list is of `dynamic`. `(json['tags'] as List).cast<String>()`, or `List<String>.from(…)`, which checks at once.
- A price that is `10` arrives as `int` and `10.5` as `double`: `(json['price'] as num).toDouble()`.
- In `analysis_options.yaml`: `strict-casts`, `strict-inference`, `strict-raw-types` under `analyzer: language:`.

## Errors
kind: errors
when: try, catch, rethrow, throw, Exception, Error, StackTrace, FormatException, StateError, onError, assert, runZonedGuarded
- `on FormatException catch (e, st)` for what can be handled, with `st` in the log: without the second parameter the trace is lost. `Error` (`TypeError`, `StateError`, `RangeError`) is a mistake in the program: repair it, do not catch it.
- `rethrow`, not `throw e`. To translate keeping the trace: `Error.throwWithStackTrace(StorageException(id, e), st)`.
- `int.parse` throws, `int.tryParse` gives null. `firstWhere` without `orElse` throws `StateError`: `where(…).firstOrNull` (3.0+).
- `assert` is not there in release: not for input.
- `try` around a future that is not awaited catches nothing.

## Futures, streams and isolates
kind: concurrency
when: Future, async, await, Stream, StreamController, listen(, Completer, unawaited, Future.wait, Isolate, compute, Timer, cancel(, timeout(, yield
- Every future is awaited, returned, or wrapped in `unawaited(…)` with a reason. The lints `unawaited_futures` and `discarded_futures` find the others. An error in a future nobody listens to ends in the zone, and on a server ends the process.
- `items.forEach((x) async { … })` waits for nothing: `for (final x in items) { await … }`, or `await Future.wait(items.map(save))`, a few dozens at a time.
- With records `final (user, orders) = await (loadUser(), loadOrders()).wait;` keeps the types.
- `future.timeout(…)` stops the waiting, not the work.
- `listen` returns a subscription: `cancel()` when it is no longer needed. A `StreamController` is closed. The ordinary stream accepts one listener; `broadcast` loses what happens before somebody listens.
- After each `await` the state may be another: check again before writing it.
- A long computation stops everything, `async` in front of it does not help: `await Isolate.run(() => parse(text))` (2.19+). What goes in is copied: do not capture the whole object in the closure. On the web there are no isolates.

## Numbers, dates and files
kind: data
when: DateTime, Duration, double, int, round, toStringAsFixed, DateFormat, File, IOSink, http, Client, utf8, substring, intl
- Compiled to JavaScript an `int` is a floating number: beyond 2^53 it loses digits. Identifiers of 64 bits travel as text.
- Money in whole cents or with `package:decimal`. `~/` for the division between whole numbers.
- `DateTime` is local or UTC and knows no other zone: store with `toUtc()`, and `package:timezone` for the rest. `add(Duration(days: 1))` is 24 hours: `DateTime(d.year, d.month, d.day + 1)`.
- `DateTime.parse` without `Z` or offset gives local time. `==` between a local one and a UTC one of the same instant is false: `isAtSameMomentAs`.
- `text.length` and `substring` count in UTF-16 and cut an emoji in two: `text.characters`.
- One `http.Client` for many requests, then `close()`; no time limit unless you give it one. Look at `statusCode` before reading the body: a 500 does not throw.

## Tests and tools
kind: tooling
when: pubspec.yaml, analysis_options.yaml, dart test, package:test, expectLater, mocktail, mockito, build_runner, dart analyze, dart fix, setUp, throwsA, pubspec.lock, fakeAsync
- `dart format`, `dart analyze --fatal-infos`, `dart test`, in this order. `dart fix --apply` for what is deprecated, in a change of its own.
- `package:lints` with `recommended.yaml`, or `flutter_lints`. An `// ignore:` has the name of the rule and the reason.
- Commit `pubspec.lock` in an application, not in a package. In CI `dart pub get --enforce-lockfile`.
- `expect(() => f(), throwsA(isA<OrderNotFound>()))`: the function is passed, not called. For futures `await expectLater(future, throwsA(…))`; without the `await` the test ends before.
- Streams: `await expectLater(stream, emitsInOrder([1, 2, emitsDone]))`, started before the events.
- Time with `fakeAsync` and `package:clock`; no real waiting.

## Security in Dart
kind: security
when: Random, Process.run, runInShell, badCertificateCallback, HttpClient, rawQuery, dart:mirrors, String.fromEnvironment, dart-define, File(, innerHTML, crypto, shelf
- `Random.secure()` for tokens; `Random()` can be predicted.
- `badCertificateCallback = (…) => true` accepts anybody. It is usually put there for a test and forgotten.
- `Process.run('git', ['show', '--', name])` with a list and without `runInShell: true`: on Windows a `.bat` passes through the shell anyway.
- SQL: `db.rawQuery('… WHERE id = ?', [id])`, never `$id` in the text.
- What is given with `--dart-define` or written in the code is in the program that is distributed: it is no place for a secret.
- Paths from outside: `p.canonicalize(p.join(root, name))`, then `p.isWithin(root, …)`.

## Where people go wrong
kind: pitfalls
- `var list = List.filled(3, [])` puts the same list three times: `List.generate(3, (_) => [])`.
- `const` lists throw when they are changed. `map` and `where` are lazy and run again at each reading: `toList()`.
- Text in `$a.name` prints `a` and then `.name`: `${a.name}`.
- Overriding `==` without `hashCode` loses the object in a `Set`.
- `Function` as a type accepts any call and checks nothing: `void Function(int)`.

## What changed between versions
kind: versions
when: environment, sdk, dart:html, dart:js, dart:js_util, package:web, dart:mirrors, migrate, legacy, upgrade
- 3.0: code without null safety no longer runs; records, patterns, `sealed` and the class modifiers.
- On the web `dart:html`, `dart:js` and `package:js` are deprecated and do not compile to WebAssembly: `package:web` with `dart:js_interop`.
- 3.7: the formatter decides the trailing commas; reformat in a change that does nothing else. `_` no longer declares a variable.
- 3.13: `final` and `var` are not accepted on ordinary parameters, they belong to primary constructors.
- 3.14: `dart:mirrors` is deprecated and will go: generate code instead.
- Raising the lower limit of `sdk` turns on the rules of that version for the whole package: raise it, run `dart fix --dry-run`, then the tests.
