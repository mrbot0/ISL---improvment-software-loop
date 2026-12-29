---
title: Debugging
about: From the symptom to the cause: reproducing, halving, reading traces and codes, faults that come and go, production, and proving the cause.
checked: 2026-12
---
Finding a fault is an experiment: a guess that foretells something, a trial that can prove it wrong. Time is lost in two ways:
changing several things hoping, and stopping at the first change that makes the symptom disappear.

## The method
kind: idiom
when: bug, error, fail, crash, broken, wrong, debug, investigate, reproduce, unexpected, issue, fix
- First make it happen at will: exact input, version, configuration, user, hour. Without this no repair can be proved. If it cannot be repeated, add what will tell more the next time and say so.
- Read the whole message, and the first error and not the last: the following ones are often consequences.
- Two minutes on the obvious: is it this version that runs, this file, this environment, this database? Put a wrong word in the code: if nothing changes, you are looking at another copy (old build, cache, second process, another container).
- What has changed since it worked: code, dependencies, configuration, data, certificate, load, date. Nothing changes by itself, but it may have changed outside the repository.
- Write the guess with what follows from it: “if it is the cache, then with an empty cache it works”. Try what would disprove it. One change at a time, and take it back if it did not help.
- Make it smaller: take away data, options and steps while it still fails. With ten lines left, the cause is usually visible.
- After three guesses that were wrong the picture is wrong: go back to the facts, and check the one “of which we are sure”.

## Halving
kind: tooling
when: git bisect, regression, since, worked before, commit, version, upgrade, compare, good, bad
- Any long path can be divided: look in the middle whether the value is still right, then in the half that contains the change from right to wrong. A thousand steps take ten looks.
- In time: `git bisect start BAD GOOD`, then `git bisect run ./try.sh`. The script gives 0 for good, 1 for bad, 125 for “cannot be judged”. A thousand commits need ten runs. At the end `git bisect reset`.
- In the data: half of the file, half of the rows, until one row remains.
- In the dependencies: the lock file of when it worked, then update half of the packages.
- In the configuration: the good and the bad environment side by side; bring over half of the differences.
- With two environments that behave differently, compare versions, variables, locale, time zone, architecture, size of the data, rights, before reading the code.
- Print at the borders between parts what goes in and what comes out, before going inside one of them.

## Reading traces and codes
kind: errors
when: stack trace, traceback, Caused by, exception, ECONNREFUSED, ECONNRESET, ETIMEDOUT, 502, 504, 137, 139, SIGSEGV, EMFILE, ENOSPC, exit code, panic
- In a stack look for the first line of the project; in Java for the last `Caused by`; in Python begin from the bottom. The line where it breaks is where the wrong value is used, not where it was born: go back to who made it.
- `ECONNREFUSED`: the machine answers and nobody listens on that port (service down, wrong port, or `localhost` inside a container). `ETIMEDOUT`: no answer (firewall, wrong address). `ENOTFOUND`: the name.
- `ECONNRESET`, “broken pipe”: the other side closed; often it closes idle connections before the client does. The client must keep them for less time than the server.
- 502: the proxy got a bad answer or none; look whether the application died. 504: it was too slow. 503: nobody ready, or refused.
- Exit codes: 137 killed from outside, nearly always for memory; 139 access to wrong memory; 143 asked to stop; 127 command not found; 126 not executable.
- `EMFILE`: files or connections that are opened and not closed. `ENOSPC`: disk full, or no more inodes, or no more file watchers.
- “Works with curl, not in the browser”: CORS, cookies, certificate. “Works by address, not by name”: DNS. Certificate valid only on some clients: an intermediate one is missing.
- A trace without names comes from minified code or without symbols: apply the source map or the symbols of that very version.

## Faults that come and go
kind: concurrency
when: intermittent, sometimes, random, flaky, race, occasionally, load, leak, sporadic, heisenbug, production only
- The pattern is the clue. Only under load: race, pool, time limit. Only the first time: start-up, empty cache. Only for some users: their data, language, permissions, age of the account. Only on one machine: its version, clock, disk.
- After hours or days: leak, expired token, connection closed for idleness, full disk. After about 24.8 days: milliseconds in 32 bits with sign; after 49.7: without sign.
- Always at the same hour: a scheduled job, a backup, midnight in UTC, a change of the clock.
- Disappears when you print or debug: a race, or memory that was never set.
- One in N regularly: one of N copies is different. Record which copy answered.
- To catch it: give it more occasions (many in parallel, half a processor, delays put in at the suspected points), and record in memory the last events, to be written out when it happens.
- Count: seen once in 50 trials, 50 clean ones prove little. For 95 per cent of certainty 150 are needed.

## In production
kind: resources
when: production, incident, outage, prod, restart, rollback, heap dump, thread dump, live, customer, support
- First stop the harm, then understand: go back to the previous version, switch off the function, limit the traffic. The cause can be looked for on a copy.
- Before a restart collect what it would destroy: stacks of the threads, memory, open connections, last lines of the log. `jcmd PID Thread.print`, `py-spy dump`, `kill -QUIT` for the JVM (in Go the same signal prints the goroutines and ends the program), `dotnet-dump collect`, `pg_stat_activity`.
- Only read. Write statements, more verbose logs for everybody, a debugger that stops the process are new incidents.
- Keep a list with hour in UTC, what was seen, what was done. Memory puts things in the wrong order.
- What happened just before: release, switch, configuration, job, peak, update of a supplier. Most incidents begin with a change.
- Real data to reproduce are taken without names, mails and tokens.

## Tools that show what the code does not say
kind: tooling
when: strace, lsof, tcpdump, gdb, valgrind, sanitizer, curl, dig, devtools, perf, breakpoint, profiler, EXPLAIN, openssl
- Is it stuck? Look at the stacks two or three times some seconds apart: the same line each time is a lock or a wait, always different is a loop that works.
- System calls: `strace -f -p PID` (Linux) shows which file is missing, which address it calls, where it waits. On Windows Process Monitor. Open files and ports: `lsof -p PID`, `ss -tlnp`.
- Network: `curl -v` for the whole exchange, `dig` for names, `openssl s_client -connect host:443 -servername host` for certificates, the network panel of the browser with “keep the log” on.
- Memory in C and C++: compile with `-fsanitize=address,undefined`, and `thread` in a separate build. They name the line that spoils the memory, not the one that dies later.
- Database: the log of slow statements, and what is waiting for whom.
- A breakpoint with a condition, or one that only prints, in place of a hundred stops. A watch on the data tells who changes a value.
- The simplest often wins: a print with an unusual word, at the entrance and at the exit.

## Is it really the cause
kind: testing
when: root cause, cause, fix, repair, verify, regression test, workaround, null check, retry, sleep
- It explains all the symptoms: also why only now, why only there, why not always. One that is left out means there is another cause.
- It can be switched on and off: with the condition it fails, without it does not, several times.
- A test fails before the repair and passes after. Then take the repair away, and it fails again.
- It is one level deeper than the place that broke. “Was null” is not a cause: who was to fill it, and why did it not?
- These hide and do not repair: a check for null where it broke, a wider `catch`, a retry, a longer wait, a restart every night. Allowed as a stop, said as such, with the real cause still open.
- Then look for the same mistake elsewhere, by searching for its form and not for the name.
- Last question: what would have found it earlier? A type, a constraint, a test, an alarm. Add one, not five.

## Where people lose time
kind: pitfalls
- Blaming the compiler, the library or the network first. It is the project's own code in nearly all cases; to say otherwise you need ten lines that show it without the project.
- Believing the report word for word: “it does not work” can be a slow page, a wrong password, an old tab. Ask for what was seen and what was expected.
- Looking for one cause where there are two: a fault that was always there and a change that made it visible.
- Reading code for an hour in place of a trial of a minute.
- Leaving in place the prints, delays and changes made while searching: look at the whole diff before finishing.
