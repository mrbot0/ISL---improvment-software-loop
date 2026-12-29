---
title: Swift
about: Swift without crashes on nil, without cycles in memory, and with the concurrency checked by the compiler that came with Swift 6.
language: swift
checked: 2026-12
versions: 6.4 is the newest (September 2026, Xcode 27); 6.2 is of September 2025. Look at swift-tools-version and swiftLanguageModes in Package.swift, or at SWIFT_VERSION in the Xcode project.
---
A Swift program stops on purpose when something impossible happens: nil forced open, an index out of range, a number that overflows. The other faults
are quieter: two objects that keep each other alive, and data used by two tasks. Swift 6 mode turns the second kind into errors of the compiler.

## How Swift is written today
kind: idiom
- `struct` and `enum` first; a `class` when identity matters or something must be shared, and then `final`. A `struct` that contains a class still shares it when it is copied.
- An `enum` with values for a closed set of states, and a `switch` without `default`: the compiler then points to every place a new case touches. Five `Bool` that exclude each other are an `enum`.
- `if` and `switch` give a value (5.9+): `let title = if open { "Close" } else { "Open" }`.
- `some Protocol` for a parameter or a result of one type, `any Protocol` for a box that can hold different ones and costs more. With `any` written out, one sees where it is paid.
- `guard` for what must hold, at the top and with an exit; the good path stays without indentation.
- Value semantics are not free: changing an array that somebody else also holds copies it. `reserveCapacity` when the size is known.

## Optionals
kind: types
when: nil, guard let, if let, try!, as!, as?, ??, IBOutlet, Optional, first, fatalError
- `!`, `try!` and `as!` end the program. Allowed where a programmer's mistake is the only cause (`URL(string: "https://example.com")!`), never on data that arrives from outside.
- `guard let user else { return }` (5.7+, no need to repeat the name). Do not hide the absence with `?? ""`: an empty name goes on to the database.
- In tests `let user = try #require(find(1))` in place of `!`: the test fails, the others go on.
- `dict[key] = nil` removes the key. For a dictionary with optional values, `updateValue(nil, forKey:)`.
- `array[i]` and `array[1...]` stop the program when out of range: `first`, `dropFirst()`, `indices.contains(i)`.
- A property with `!` in its type (`var service: Service!`) moves the crash far from its cause: give it in `init`.

## Errors
kind: errors
when: throws, throw, try, try?, catch, do, Result, Error, LocalizedError, precondition, assert, defer, fatalError
- `try?` throws the reason away: only where it does not matter why. Otherwise `do { } catch { logger.error("…\(error)") }`.
- An `enum` that conforms to `Error`, with the data that helps: `case notFound(id: Order.ID)`. For the text shown to people `LocalizedError` with `errorDescription`; `localizedDescription` alone gives “error 1”.
- Typed throws, `throws(ParseError)` (6.0+), inside a module or in generic code. In a public function plain `throws`: the type would be a promise.
- `catch is CancellationError` before the general `catch`: a cancelled task is not a failure to show. `URLSession` gives `URLError.cancelled` for the same thing.
- `assert` is checked only in debug, `precondition` also in release, `fatalError` always. None of the three for data from outside.
- `defer` right after opening, before the first `try`. `await` inside `defer` needs 6.4.

## Memory and cycles
kind: resources
when: weak, unowned, [weak self], self, deinit, delegate, Timer, NotificationCenter, closure, @escaping, sink, assign, retain
- An object is freed when nobody holds it strongly. Two that hold each other are never freed: `deinit` that does not run is the sign, and the memory graph of Xcode shows which object holds it.
- A delegate is `weak var`, and its protocol is limited to classes with `AnyObject`.
- A closure that an object keeps, and that uses `self`, needs `[weak self]`: `sink`, `onChange` callbacks, handlers saved in a property. A closure used and thrown away, as in `map`, does not.
- `Task { await self.load() }` holds `self` until it ends: for a loop that never ends `[weak self]`, with `guard let self` inside the loop and not before it, or a task cancelled by its owner.
- `unowned` crashes if the other is gone first: only when the lives are the same by construction.
- `Timer.scheduledTimer(target:…)` holds its target until `invalidate()`. The observers of `NotificationCenter` added with a block must be removed with the token.
- In Combine `assign(to:on: self)` makes a cycle; `assign(to: &$name)` does not.

## async, await and tasks
kind: concurrency
when: async, await, Task, Task {, Task.detached, TaskGroup, withTaskGroup, async let, withCheckedContinuation, withCheckedThrowingContinuation, AsyncStream, DispatchQueue, DispatchSemaphore, Task.sleep, isCancelled
- Cancellation is a request: a long loop calls `try Task.checkCancellation()`. What waits in the library (`Task.sleep`, `URLSession`) already answers it.
- `async let` for two or three things together, `withThrowingTaskGroup` for many. In a group add only n at the start and one for each that ends: a thousand downloads at once help nobody. `withThrowingDiscardingTaskGroup` (5.9+) for a server that never ends.
- `Task { }` is not a child: it is not cancelled together with the code that created it. Keep it and call `cancel()`. In SwiftUI `.task` does it.
- `Task { }` takes the actor of where it is written: heavy work inside a `@MainActor` class still blocks the interface. Move it to a function marked `@concurrent` (6.2+), or `nonisolated` and `async` before.
- `withCheckedThrowingContinuation` is resumed exactly once, on every way out: never means a task that waits for ever, twice is a crash.
- Never `DispatchSemaphore.wait()` or `DispatchGroup.wait()` in async code: the threads are few, and it deadlocks.
- `AsyncStream`: set `onTermination` to stop the source, call `finish()`, and choose `bufferingPolicy`, because without a limit it grows.
- `try await Task.sleep(for: .seconds(1))`, not `try?`: with it a cancelled loop turns without pause.

## Actors and Sendable
kind: concurrency
when: actor, @MainActor, Sendable, @unchecked Sendable, nonisolated, isolated, @preconcurrency, sending, Mutex, nonisolated(unsafe), @concurrent, NSLock, defaultIsolation
- An actor protects its state between one `await` and the next, not across: after each `await` another call may have changed it. Read, decide and write without `await` in the middle, or save the running `Task` in the actor, so that two calls do not load the same thing twice.
- `Sendable` comes for free to a `struct` of `Sendable` values, when it is not public. A `final class` with only `let` can declare it.
- `@unchecked Sendable` and `nonisolated(unsafe)` are promises: only with a lock that is there to be seen, and a comment. They are not the way to make an error disappear.
- To protect a value without an actor: `Mutex` of the `Synchronization` module (6.0+, iOS 18, macOS 15), or `OSAllocatedUnfairLock` (iOS 16). Never hold a lock across an `await`.
- Everything that touches the interface is `@MainActor`, on the type and not with a `DispatchQueue.main.async` here and there. In new projects of Xcode 26 and later the whole application module is on the main actor by default.
- With `NonisolatedNonsendingByDefault` (6.2+) a `nonisolated async` function runs on the actor of the caller, before it ran elsewhere: check the setting of the target before reasoning on which thread something runs.
- To move to Swift 6: `SWIFT_STRICT_CONCURRENCY = complete` and warnings first, one module at a time starting from those that depend on nobody, then the language mode 6.

## Dates, numbers, text and JSON
kind: data
when: Codable, Decodable, JSONDecoder, CodingKeys, Decimal, Double, DateFormatter, Calendar, dateDecodingStrategy, .count, NSRange, ISO8601, Int(, NumberFormatter
- `JSONDecoder` wants dates as seconds from 2001 unless you set `dateDecodingStrategy`: `.iso8601` refuses fractions of a second.
- A property with a default value is still required in the JSON: make it optional, or write `init(from:)` with `decodeIfPresent`. One new case in an `enum` sent by the server breaks the whole answer: foresee an unknown one.
- `Decimal(string: "0.1")` for money: `Decimal(0.1)` passes through a `Double`.
- `Int(x)` with a `Double` that is infinite or too large stops the program: `Int(exactly:)`. Arithmetic that overflows stops as well; `&+` only where wrapping is meant.
- `DateFormatter` for a fixed format needs `locale = Locale(identifier: "en_US_POSIX")` and a time zone: otherwise it fails on telephones set to 12 hours. For people, `date.formatted(…)`.
- “One day later” is `calendar.date(byAdding: .day, value: 1, to: date)`, not 86400 seconds.
- `string.count` goes through the whole text and counts what people see as letters. `NSRange` counts in UTF-16: `NSRange(range, in: text)`.

## Tests
kind: testing
when: @Test, #expect, #require, @Suite, XCTest, XCTAssertEqual, XCTestCase, confirmation, setUp, XCTestExpectation, swift test, parameterized
- Swift Testing (with Xcode 16 and Swift 6) for new tests: `@Test(arguments: [0, 1, 99]) func accepts(n: Int) { #expect(rule.accepts(n)) }`. XCTest stays for the interface and for measuring; the two live in the same target.
- `#expect` goes on after a failure, `try #require` stops. For errors: `#expect(throws: OrderError.self) { try place(order) }`.
- Tests run together and in any order, each with a new instance of the suite: no shared files or `UserDefaults.standard`. `@Suite(.serialized)` puts them in a row only within that suite.
- Things that call back: `await confirmation { confirm in … }`. In XCTest `await fulfillment(of: [e], timeout: 1)`, because `wait(for:)` blocks in async code.
- Pass clocks, network and storage as protocols or closures; `URLProtocol` to answer in place of the server. No `sleep`.
- `swift test`, or `xcodebuild test -scheme App -destination 'platform=iOS Simulator,name=…'`.

## Security in Swift
kind: security
when: UserDefaults, Keychain, SecItemAdd, CryptoKit, NSKeyedUnarchiver, NSPredicate, URLSessionDelegate, serverTrust, WKWebView, NSAllowsArbitraryLoads, Logger, os_log, sqlite3_exec, Process, onOpenURL
- Tokens and passwords go in the Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`; `UserDefaults` is a readable file and enters the backups. Keys written in the application can be read by anybody who downloads it.
- `NSPredicate(format: "name == '\(name)'")` is injection: `NSPredicate(format: "name == %@", name)`. In SQLite `sqlite3_bind_text`, not text joined for `sqlite3_exec`.
- `NSKeyedUnarchiver.unarchivedObject(ofClass:from:)` with secure coding, never `unarchiveObject(with:)`.
- An answer to the server trust challenge that always gives `.useCredential` accepts anybody. `NSAllowsArbitraryLoads` opens the whole application: an exception for one domain only.
- `AES.GCM.seal` and `SymmetricKey(size: .bits256)` from CryptoKit; `isValidAuthenticationCode` to compare. MD5 and SHA-1 are under `Insecure` for a reason.
- In the log `\(email, privacy: .private)`: `Logger` hides strings by itself, `print` and `NSLog` do not.
- A link that opens the application (`onOpenURL`) is a request from outside: check scheme, host and values, and do nothing irreversible without asking.

## Where people go wrong
kind: pitfalls
- A method of an extension of a protocol, not declared in the protocol, is chosen by the type written in the code: the version of the concrete type is ignored.
- `for x in items { x.done = true }` does not compile on a `struct`; `var x` changes a copy. `for i in items.indices { items[i].done = true }`.
- `==` made by the compiler compares all the stored properties: a new one changes what is equal, and what a `Set` holds twice.
- `#available` for the system the user has, `#if canImport` and `#if os()` for where it is compiled. On Linux Foundation is in part another implementation: `URLSession` is in `FoundationNetworking`.

## What changed between versions
kind: versions
when: swift-tools-version, swiftLanguageModes, SWIFT_VERSION, SWIFT_STRICT_CONCURRENCY, @c, InlineArray, Span, Subprocess, enableUpcomingFeature, upgrade
- 6.0: mode 6, where data races are errors; the version of the compiler and the language mode are two things: with a 6.4 compiler the mode can still be 5.
- 6.2: default isolation for a module, `@concurrent`, `InlineArray`, `Span`; strict memory safety as an option.
- 6.3: `@c` in place of `@_cdecl`, `Module::name` when two modules export the same name, the official SDK for Android.
- 6.4: `await` in `defer`, `withTaskCancellationShield` for a cleaning that must finish, Subprocess 1.0, the new build system by default in the package manager.
- What the language offers and what the system has are different: `Mutex`, `Span` and others depend on the minimum version of iOS or macOS.
