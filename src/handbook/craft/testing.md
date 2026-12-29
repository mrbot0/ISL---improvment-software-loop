---
title: Testing
about: Which tests are worth writing, which cases find faults, how to keep them reliable, and how to tell a test that protects from one that does not.
checked: 2026-12
---
A test is worth what it would notice. Most weak suites fail in the same three ways: they repeat the implementation, they try only the
easy case, or they fail now and then until nobody believes them.

## Where a test is worth writing
kind: testing
when: test, tests, unit test, integration test, e2e, spec, coverage, describe(, it(, TestCase, regression
- Order of value: code that moves money, decides permissions or changes data that cannot be made again; then code that changes often and has broken before; then branching logic. Accessors, wiring of a framework and generated code get none.
- Files that change most: `git log --since=1.year --format= --name-only | sort | uniq -c | sort -rn | head`. A file at the top and without tests comes first.
- Use the lowest level that can see the fault: a calculation in a unit test; SQL, mapping, serialisation and configuration with the real engine; a whole path of a user in a browser. Five to twenty end-to-end tests are enough for most products.
- Enter by the public door. A test that calls private functions or checks internal state breaks at every restructuring and finds nothing. A private function that seems to need its own tests wants to be a module.
- One behaviour for each test; several asserts on the same result are fine. The name says situation and outcome: `refund_of_a_cancelled_order_is_refused`.
- Write the expected value by hand. An expected value computed with the same formula as the code is always equal to it, also when both are wrong.
- Show in the test only the data that matter for it, and take the rest from a builder with defaults. A fixture of 200 lines shared by fifty tests can no longer be changed.

## Cases that find faults
kind: testing
when: parametrize, test.each, boundary, edge case, property, hypothesis, fast-check, quickcheck, proptest, fuzz, assertEquals, expect(
- For every limit L: L-1, L, L+1. For a number: 0, negative, the largest of its type. For a list: empty, one, two, duplicates, already sorted, exactly one page, one page plus one.
- For text: empty, only spaces, one character over the maximum, `O'Brien`, an accented letter in both Unicode forms, an emoji, a line break, right-to-left text.
- For dates: 29 February, 31 January plus one month, both changes of the clock, midnight in UTC and in the local zone, an expiry that falls exactly now.
- For every dependency: it refuses, it is slow, it answers half, it answers twice.
- For state: the same call twice, calls in the wrong order, a call after closing, two at the same moment.
- Options that combine: test every pair of values, not every combination. Ten options of four values are a million combinations and a few dozen tests by pairs; most faults of interaction need only two.
- Properties, with random input: decoding what was encoded gives the original; the fast version equals the slow and obvious one; twice gives the same as once; the parts add up to the whole; it never crashes.
- When a random test fails, add its input as an ordinary fixed test: the next run may not draw it again.

## Fakes and real things
kind: testing
when: mock, stub, spy, fake, jest.fn, vi.fn, Mockito, MagicMock, patch, testcontainers, sinon, nock, wiremock, H2, sqlite
- Replace what is slow, random or not yours: network, clock, randomness, mail, payments. Do not replace your own classes only to isolate them.
- Do not mock the types of a library directly: wrap the few calls you use in a function of the project and replace that.
- Prefer a small working fake (a repository in memory) to a stub with fixed answers, and a stub to a mock whose calls are checked. Check a call only when the call is the result: a mail sent, an event published.
- For the database use the same engine and major version as production, in a container. SQLite or H2 in place of PostgreSQL pass tests while hiding types, locks, constraints, upserts, JSON, collation and isolation.
- A test wrapped in a transaction that is rolled back is quick, but never sees deferred constraints, work done after the commit, or locks between connections. Test those with a real commit and a cleaned schema.
- A fake of somebody else's service grows old in silence. Compare it with the real one: a contract test, or its published schema, run on a schedule and not at every commit.
- A test where every collaborator is a mock and the asserts are about the mocks tests the mocks. Replace it with one that goes through two real layers.

## Tests that fail now and then
kind: pitfalls
when: flaky, sleep, retry, retries, waitFor, setTimeout, Thread.sleep, time.sleep, intermittent, race, random, now()
- Close to half of them wait for a time in place of a condition. The rest: state left by another test, shared port, file or database, the date of today, rows without `ORDER BY`, iteration order of a map, randomness without a seed, the real network.
- Replace a sleep by waiting for the condition, asked every 20 to 50 ms, with a limit of 5 to 10 seconds. Better still, give the code a clock that the test moves.
- To find the cause: run it alone 100 times; run the suite in random order and print the seed; give it half a processor; run with `TZ=Pacific/Kiritimati` and with `TZ=America/Los_Angeles`.
- Arithmetic: 300 tests that each fail once in a hundred give a green run only 5 times in 100. To be 95% sure that a fault seen once in N runs is gone, you need 3N clean runs: ten are no proof.
- Read the product code before blaming the test. A test that fails one time in fifty is often a real race that users meet too.
- Automatic repetition hides exactly those races. If the project has it, each repeated test must be reported and have an owner and a date.

## How good is the test
kind: testing
when: coverage, mutation, Stryker, PIT, mutmut, snapshot, toMatchSnapshot, assertNotNull, skip, xit, threshold
- Coverage tells what was never run. It does not tell that the rest is checked. Look at branches, not lines, and at the lines of the change: 80 to 90 per cent of those is a useful gate, while 100 per cent of a whole project produces tests without asserts.
- Quick trial by hand: turn `<` into `<=`, delete a line, return an empty value. If no test fails, nothing protects that line.
- Tools do the same on the files of a change: Stryker (JavaScript, C#, Scala), PIT (Java), mutmut (Python), Infection (PHP), cargo-mutants (Rust), mutant (Ruby). Some mutants change nothing visible, so 100 per cent cannot be reached.
- Signs of an empty test: no assert; only “is not null”; a `try` that swallows the failure; an `expect` inside a callback that never runs; a promise not awaited; a snapshot of hundreds of lines that is accepted at every change.
- See every new test fail once, for the right reason. A test that was never red may not even be run.

## The test of a repair
kind: testing
when: fix, bug, regression, issue, repair, hotfix, characterization, legacy, golden, snapshot
- Write it before the repair and see it fail with a message about the wrong behaviour, not about a missing import. Then repair. Then take the repair away for a moment and see it fail again.
- Use the smallest input that shows the fault, at the level where the cause is, and look for its siblings: the same mistake with other values or in other callers belongs in the same table of cases.
- Never go green by changing the expected value, widening a tolerance, skipping or deleting a test. If the old expectation was wrong, say so and say why: it is a change of behaviour.
- Old code without tests: first record what it does today, for many inputs, also where the answer looks wrong. Change it only afterwards, and decide on the odd answers one by one: somebody may rely on them.

## A suite that is quick enough to be used
kind: tooling
when: ci, pipeline, parallel, durations, slow, beforeAll, setUp, fixture, SpringBootTest, playwright, cypress, workers
- Aim at less than two minutes on the machine of who writes, less than ten in the pipeline. Beyond that people stop running it before they push.
- Look at the slowest twenty first: `pytest --durations=20`, `go test -json`, the report of the runner. A few tests usually take most of the time.
- Usual reasons: the application context started again for each class because each asks for different mocks; password hashing at production cost; fixed waits; a database built from zero every time instead of copied from a template.
- To run in parallel each worker needs its own database or schema, its own temporary folder, and port 0 so that the system chooses a free one.
- In a browser: find elements by role and label, not by CSS class or position; prepare the state through the API and use the screen only for what is being tested; keep trace and screenshot of failures only.

## Missing tests that are not a finding
kind: pitfalls
- Code without branches, wiring, constants, generated files, a call passed on to a library.
- A private helper that is already reached by the tests of the public function: check that before asking for one.
- Low coverage as a number. Name the behaviour that could break unnoticed and what it would cost; otherwise leave it out.
- Two asserts in one test, a style of naming, a test that could be shorter: only if the project has a rule about it.
