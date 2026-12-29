---
title: Clojure
about: Writing Clojure where nil does not travel, laziness does not bite, and state and Java are handled with care.
language: clojure
checked: 2026-12
versions: 1.12 is the newest stable series (1.12.8, December 2026), 1.13 is in alpha. Look at deps.edn, project.clj or shadow-cljs.edn; ClojureScript has its own version.
---
Clojure is data, functions and very little checking: a wrong key gives nil, and the nil explodes far away, inside Java. The habits
below catch it at the edges, and keep lazy sequences and side effects apart.

## How Clojure is written now
kind: idiom
- Plain maps with qualified keywords (`:order/id`); records and protocols only when speed or a choice by type asks for them.
- Pure functions in the middle, effects at the edges, with a `!` in the name of what changes something.
- `->` for maps, `->>` for sequences; no thread of ten steps with anonymous functions in the middle.
- `(:id m)` for what may be missing; for what must be there a check at the entrance and not twenty `nil?`.
- `mapv`, `filterv`, `into`, `reduce` when the result is wanted now; `run!` or `doseq` for effects.
- State in few places: one `atom` for the application or `component`, `integrant`, `mount`. No `def` inside a function, no connection opened by a `def`.
- `(:require [clojure.string :as str])`; not `:use`, nor `:refer :all` outside tests.

## Errors and data from outside
kind: errors
when: try, catch, ex-info, ex-data, throw, spec, s/def, malli, schema, assert, :pre, parseLong, with-open, ex-message
- `(throw (ex-info "Order not found" {:type ::not-found :id id} cause))`: the map lets the caller choose with `ex-data`, and the cause is not lost.
- `(catch Exception e …)` and not `Throwable`, which also takes the end of memory. Never an empty one.
- A lazy sequence made in a `try` or in a `with-open` is read after they have ended: `doall` or `mapv` inside.
- `malli` or `spec` on what comes in, at the edge. `s/fdef` checks only with `stest/instrument`, in development and in tests.
- `:pre` and `assert` can be switched off: not for data of users.
- `(Long/parseLong s)` raises; `parse-long`, `parse-double`, `parse-uuid` (1.11+) give nil.

## State and concurrency
kind: concurrency
when: atom, swap!, reset!, ref, dosync, agent, future, promise, core.async, go-loop, <!, pmap, deref, locking, chan
- The function of `swap!` may run several times: no effects inside, and no `(reset! a (f @a))`, which loses changes of others.
- Two atoms that must agree: one atom with a map, or `ref` with `dosync`.
- An exception in a `future` is seen only at the `deref`; `(deref f 5000 :timeout)` with a limit. End with `shutdown-agents`, or the program stays alive for a minute.
- In a `go` block nothing that blocks (`<!!`, JDBC, HTTP): the threads are few. `thread` for those. `<!` does not work inside a `fn` or a `for` in the block. Channels with a size and a rule for when they are full.
- `binding` holds for the thread: a lazy sequence read elsewhere does not see it (`bound-fn`).

## Speed and Java
kind: performance
when: *warn-on-reflection*, ^String, transient, lazy-seq, loop, recur, transducer, count, interop, criterium, nth
- `(set! *warn-on-reflection* true)`: calls to Java without a type are found by reflection, tens of times slower. Hint with `^String`; `:param-tags` and `Class/.method` from 1.12.
- Transducers (`(into [] (comp (filter f) (map g)) xs)`) in place of many lazy steps on large data.
- `nth`, `last`, `count` on a lazy sequence go through it; keeping its head in a `def` or a `let` keeps it all in memory.
- `reduce conj` with `transient` only where measured, with `criterium`.
- Lazy sequences are computed 32 at a time: do not use them to decide when an effect happens. `concat` repeated in a loop overflows the stack.

## Security in Clojure
kind: security
when: read-string, eval, load-string, slurp, sh, clojure.java.jdbc, next.jdbc, hiccup, raw-string, ring, ObjectInputStream, wrap-params
- `clojure.edn/read-string` for data from outside: that of `clojure.core` can run code with `#=`.
- SQL as a vector: `["SELECT * FROM orders WHERE id = ?" id]`, or HoneySQL; never `str` or `format`.
- `clojure.java.shell/sh` with separate arguments, not `(sh "sh" "-c" …)`.
- Hiccup 2 escapes texts, the first version does not without `h`: look which one it is. `raw-string` only on your own HTML.
- `keyword` on keys from outside fills nothing for ever (they are collected), but `(resolve (symbol v))` lets others choose a function.
- `slurp` on an address or a path given by a user reads internal files and services. In Ring `wrap-anti-forgery` and safe cookies (`ring-defaults`).

## Tests and checks
kind: testing
when: deftest, thrown?, use-fixtures, test.check, with-redefs, kaocha, clj-kondo, cljfmt, stest/instrument
- `clj-kondo --lint src test` finds wrong arities, names that do not exist and unused requires: the first check. Then `cljfmt check` and the tests with the tool of the project (Kaocha, `lein test`, `clj -X:test`).
- `(is (= expected actual))` in this order. `(is (thrown-with-msg? ExceptionInfo #"not found" (f)))`.
- `with-redefs` changes the function for all threads: not with tests in parallel; pass the function or the component instead.
- `test.check` with generators taken from the specs for functions on data.

## Where people go wrong
kind: pitfalls
- `()` is true: `(when (seq xs) …)`. `(contains? [1 2] 2)` looks for the position, not the value: `some` with a set.
- `(= 1 1.0)` is false, `(== 1 1.0)` true. `(/ 1 3)` is a ratio. Money with `1.10M`; `with-precision` for the division.
- `conj` adds at the end of a vector and at the front of a list; `map` on a vector returns a sequence. `assoc` on nil makes a map.
- `defonce` for the state that must survive a reload. After renaming, the old name still lives in the REPL: start again before trusting it.
- In ClojureScript numbers are those of JavaScript and there are no threads. Advanced compilation renames the properties of `js`: `^js` hints or `goog.object`.
