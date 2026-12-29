---
title: Ruby
about: Writing Ruby that stops on nil early, rescues only what it knows, and holds up under threads and new versions.
language: ruby
checked: 2026-12
versions: 4.1 is the newest (25 December 2026); 4.0 and 3.4 get repairs, 3.3 only those of security until March 2027. Look at `.ruby-version`, `required_ruby_version` and the Gemfile.
---
In Ruby nearly everything is decided while the program runs: a wrong name, a nil and a method that somebody else changed show up only
when that line is reached. What helps is code that fails near the cause, tests on every branch, and few tricks with metaprogramming.

## How Ruby is written now
kind: idiom
- `# frozen_string_literal: true` at the top of every file, if the project does so. Then `+""` or `String.new` for a text that grows. From 3.4 changing a literal warns (with `-W:deprecated`) also without the comment.
- Follow `.rubocop.yml` or Standard as they are; do not reformat files that you are not changing.
- `&.` where nil is a normal answer, not on every call: a chain `a&.b&.c` hides which one was missing.
- `fetch(:key)` for what must be there, `[]` for what may not. `ENV.fetch("DATABASE_URL")` at the start.
- `Data.define(:id, :total)` (3.2+) for values that do not change; `Struct` with `keyword_init: true` only in old code.
- Two arguments of the same type or a boolean: keywords, `def ship(order, express: false)`.
- `case … in { status: "paid", total: Integer => t }` (3.0+) to take JSON apart; without an `else` it raises when nothing fits.

## Errors
kind: errors
when: rescue, raise, ensure, retry, StandardError, Exception, throw, begin, rescue nil, exception:, Timeout
- `rescue => e` catches `StandardError`. Never `rescue Exception`: it also takes `Interrupt`, `SystemExit` and `NoMemoryError`.
- `value rescue nil` swallows everything, also the wrong name of a method (`NameError` is a `StandardError`).
- Rescue the exact class, around the line that can raise: `rescue Net::ReadTimeout, Errno::ECONNREFUSED => e`.
- Raising inside a `rescue` keeps the first error in `cause`: `raise PaymentFailed, "order #{id}"`. A `raise` alone repeats the same one with its trace.
- `retry` with a counter and a pause that grows, and only on work that may be done twice.
- `Timeout.timeout` interrupts at any line, also in the middle of an `ensure`: use the limits of the client (`open_timeout`, `read_timeout`, `write_timeout`).
- Methods with `!` raise or change in place, those without return false or nil: `save` without looking at the answer loses data, `save!` does not.

## Nil, types and equality
kind: types
when: nil?, eql?, equal?, def hash, is_a?, respond_to?, sorbet, sig, rbs, steep, Integer(, to_i, attr_accessor, Comparable
- Only `nil` and `false` are false: `0`, `""` and `[]` are true. `blank?` and `present?` exist only with ActiveSupport.
- `"12abc".to_i` is 12 and `nil.to_i` is 0: for data from outside `Integer(v, 10)`, which raises, or `Integer(v, exception: false)`.
- An object used as a key of a Hash needs `eql?` and `hash`, both: `Data` and `Struct` have them.
- Symbols and strings are different keys: convert at the edge with `symbolize_keys` or `JSON.parse(s, symbolize_names: true)`, and not everywhere.
- If there are Sorbet signatures (`# typed:`, `sig`) or `sig/*.rbs`, update them with the code: `bundle exec srb tc`, `steep check`.

## Files, connections and blocks
kind: resources
when: File.open, IO, Tempfile, Net::HTTP, popen, connection, ObjectSpace, at_exit, fork, close, Open3, Faraday
- `File.open(path, "r:UTF-8") { |f| … }`: with the block it closes by itself, also on an exception.
- Large files by lines: `File.foreach(path)`. `File.read` and `readlines` keep all in memory.
- `Open3.capture3("git", "log", ref)` gives output, errors and status: look at `status.success?`. `system(..., exception: true)` raises.
- `Net::HTTP.start(host, port, use_ssl: true, open_timeout: 5, read_timeout: 10) { |http| … }`. The defaults are 60 seconds each. A 500 raises nothing: `response.is_a?(Net::HTTPSuccess)`.
- From 4.0 `Net::HTTP` no longer sets the type of a form by itself: give `Content-Type`.
- After a `fork` (Puma cluster, Spring, a Resque worker) connections must be opened again: the child has inherited the sockets of the parent.

## Threads, fibers and Ractors
kind: concurrency
when: Thread, Mutex, Queue, Ractor, Fiber, Concurrent, ConnectionPool, Sidekiq, Puma, Async, thread_variable_get, synchronize, perform_async
- Only one thread at a time runs Ruby, but it can change at any point: `@count += 1` and `@cache[k] ||= compute` are several steps. `Mutex#synchronize`, or `Concurrent::Map`.
- Puma and Sidekiq have threads: class variables, `@x` of a class, and constants with a Hash inside are shared by all requests. Freeze them, or do not write in them.
- `Thread.new` does not show its error until `join` or `value`, except as a line on the console. Limit how many: a `Queue` with n workers.
- `Thread.current[:x]` belongs to the fiber, `thread_variable_get` to the thread. What is left there is found by the next request: clean in an `ensure`.
- One connection for each thread: `ConnectionPool`, of the size of the threads. A client that says nothing about threads is not safe.
- A job may run twice: pass the id and not the object, and make the second time harmless.
- `Ractor` runs really in parallel but takes only objects that cannot change; `Ractor.yield` and `take` are gone in 4.0 (`Ractor::Port`, `value`). For heavy computing processes remain simpler.

## Speed and memory
kind: performance
when: include?, gsub, slow, memory, ObjectSpace, GC.start, benchmark, yjit, zjit, memory_profiler, pluck, sort_by, lazy, stackprof
- Measure with `stackprof` or `vernier`, `benchmark-ips`, `memory_profiler`. YJIT (`--yjit`, or `RubyVM::YJIT.enable` from 3.3) usually gives more than an afternoon of small repairs; ZJIT is declared ready for production from 4.1.
- `list.include?(x)` in a loop is quadratic: `Set`, or `index_by`, `group_by` once.
- `<<` for a text that grows, not `+=`, which copies all each time.
- `@x ||= …` computes again when the result is nil or false: `return @x if defined?(@x)`.
- Memory that grows in a server with many threads: often the allocator. `MALLOC_ARENA_MAX=2` or jemalloc.

## Time, money and text
kind: data
when: Time, Date, DateTime, strftime, parse, BigDecimal, Float, round, encoding, force_encoding, JSON.parse, CSV, Time.now
- In Rails `Time.current`, `Time.zone.parse`, `Date.current`: `Time.now` and `Date.today` use the zone of the machine. `DateTime` is only for old interfaces.
- `Time.parse("10:00")` fills in what is missing with today: `Time.iso8601(s)`, `Date.strptime(s, "%d/%m/%Y")`, which refuse wrong data.
- Money in whole cents or `BigDecimal("0.1")` from a string. `round` of a Float rounds halves away from zero: `round(half: :even)`. `7 / 2` is 3.
- `force_encoding` only changes the label, `encode` converts. For dirty text `s.scrub`. Check `valid_encoding?` on what comes in.
- `JSON.parse` for data from outside, never `JSON.load`: it gives nil for an empty text and may build objects.

## Tests
kind: testing
when: RSpec, describe, let(, before, expect(, Minitest, assert_equal, allow(, instance_double, FactoryBot, VCR, WebMock, fixtures
- RSpec or Minitest, the one there is. One behaviour for each example, with a name that says it.
- `instance_double(Mailer)` and not `double`: it refuses methods that do not exist. `allow_any_instance_of` says that a dependency should have been passed in.
- `expect { pay }.to raise_error(PaymentFailed, /limit/)`: never `raise_error` alone, which is happy also with a `NameError`. The same for `not_to raise_error` with a class.
- `build_stubbed` or `build` before `create`: most of a slow suite is records written for nothing.
- `travel_to` or `Timecop` for the time, `WebMock` with `disable_net_connect!` for the network. No `sleep`.
- Minitest 6 has no `minitest/mock` inside: add the gem `minitest-mock`.

## Security in Ruby
kind: security
when: eval, send(, constantize, Marshal, YAML.load, system(, %x, backtick, open(, html_safe, raw, where(, params, redirect_to, instance_eval, permit!, find_by_sql, ERB
- `Marshal.load`, `YAML.unsafe_load` and, in old versions, `JSON.load` on data from outside create objects of any class. `YAML.safe_load(s, permitted_classes: [Date])`; with Psych 4 (Ruby 3.1) `YAML.load` is already the safe one, before it was not.
- `eval`, `instance_eval` with text, `send(params[:x])`, `params[:type].constantize`: names from outside go through a map written in the code. `public_send` does not call private methods, and is not enough.
- `system("convert #{name}")` and backticks open a shell: `system("convert", name, "out.png")`, with `--` before a value that can begin with `-`.
- `open(v)` of `Kernel` with a text that begins with `|` runs a program on versions before 4.0: `File.open`, `URI.open` only on addresses you have checked.
- In regular expressions `^` and `$` are the ends of a line: to check a whole value `\A` and `\z`.
- `where("name = '#{v}'")`, `order(params[:sort])`: `where("name = ?", v)`, and columns from a fixed list. `html_safe` and `raw` on text of a user switch the protection off. `permit!` accepts every field.
- `SecureRandom.hex(32)`, never `rand`. Compare tokens with `OpenSSL.fixed_length_secure_compare` or the one of ActiveSupport.

## Bundler and checks
kind: tooling
when: Gemfile, gemspec, bundle, rake, rubocop, brakeman, .ruby-version, bin/, bundler-audit, require, autoload, Zeitwerk
- An application commits `Gemfile.lock` and installs with `BUNDLE_FROZEN=true` or `BUNDLE_DEPLOYMENT=true`. A gem declares ranges in its gemspec, and `required_ruby_version`.
- To raise one gem: `bundle update --conservative name`. With `bundle update` alone everything changes.
- Several sources: put the private gems in a `source "…" do` block, otherwise one with the same name on the public site can take their place.
- Commands through `bundle exec` or `bin/`. Order: `rubocop`, types, tests, `brakeman` (Rails), `bundle-audit check --update`.
- With Zeitwerk the file is named like the constant (`HTTPClient` wants an inflection), and no `require` of files of the application: `bin/rails zeitwerk:check`.

## Where people go wrong
kind: pitfalls
- `Hash.new([])` gives the same array for all the keys, and saves none: `Hash.new { |h, k| h[k] = [] }`. The same for `Array.new(3, [])`.
- `def f(list = [])` is new at each call, but a constant is not: `DEFAULTS.merge(x)`, not `merge!`. `freeze` protects only the outside.
- `return` inside a `proc` or a block leaves the method around it; in a `lambda` only the lambda. `next` to leave a block.
- `and` and `or` bind less than `=`: `a = b or c` assigns `b`.
- `puts [1].map do |x| … end` gives the block to `puts`: braces when the result is used.
- `dup` copies the outside. `gsub!`, `uniq!`, `compact!` return nil when nothing changed: do not chain them.
- Opening classes of others (`class String`) changes them for all gems: a refinement, or a module of functions.

## What changed between versions
kind: versions
when: ruby ', required_ruby_version, deprecated, Fixnum, URI.escape, logger, ostruct, csv, base64, prism, upgrade, SortedSet, CGI
- 3.0: keywords and a final hash are no longer the same thing: `f(**opts)`. 3.1: `Hash` short form `{x:, y:}`. 3.2: `Data`; `File.exists?` and `Dir.exists?` are gone: `exist?`.
- 3.4: `it` in blocks with one parameter; `csv`, `base64`, `bigdecimal`, `drb`, `mutex_m` are gems to put in the Gemfile; the text of errors has `'name'` and no longer a backtick, and `Hash#inspect` changes: tests that compare them break.
- 4.0: `Set` is built in; `logger`, `ostruct`, `pstore`, `benchmark`, `irb`, `rdoc`, `fiddle` go in the Gemfile; `CGI` is gone, except the escaping (`require "cgi/escape"`); `SortedSet` needs its gem.
- 4.1: `prism` and `tsort` go in the Gemfile, `net-ftp` and `net-pop` are no longer included; `Symbol#to_s` returns a frozen text; `ObjectSpace._id2ref` and `Socket.gethostbyname` are gone; `sort` may leave equal elements in another order.
