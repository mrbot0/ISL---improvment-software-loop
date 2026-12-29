---
title: Erlang
about: Writing Erlang in OTP form, with supervised processes, mailboxes that stay short and data from outside kept harmless.
language: erlang
checked: 2026-12
versions: OTP 29 is the newest (May 2026); 28 and 27 still get repairs. Look at `minimum_otp_vsn` in rebar.config and at `.tool-versions`.
---
Erlang expects parts to fail and starts them again. That works only if processes are under supervisors, if state can be rebuilt,
and if nobody hides errors. The faults of Erlang systems are full mailboxes, atoms that never go away and calls that block.

## How Erlang is written now
kind: idiom
- Use `gen_server`, `gen_statem`, `supervisor` and `application`, not loops of `receive` written by hand: those do not answer to `sys`, to upgrades or to an ordered stop.
- `init/1` returns quickly; long work in `{ok, State, {continue, setup}}` and `handle_continue/2`.
- Clauses and guards in the head of the function, `case` inside; `if` seldom.
- Maps for new data, records for state inside a module. `-spec` and `-type` on exported functions, `-export` with the list and never `export_all`.
- Binaries for text: `<<"città"/utf8>>`. `"abc"` is a list of numbers and costs 16 bytes for each letter.
- Send output as an iolist, without joining: `[<<"id=">>, Id]`.
- `?LOG_ERROR(#{what => pay_failed, reason => R})` of `logger`, not `io:format` nor `error_logger`.
- `maybe … end` (needs no option from OTP 27) for a chain of steps that may each fail.

## Errors
kind: errors
when: try, catch, throw, exit(, error(, erlang:raise, badmatch, {error, stacktrace, trap_exit, supervisor
- Let it crash where the state is wrong: `{ok, X} = f()`. A failure that is expected is `{error, Reason}` and is handled.
- `try … of … catch Class:Reason:Stack -> …`. The old `catch Expr` mixes results and errors, and warns from OTP 29.
- `catch _:_ -> ok` hides mistakes in the code too: name the class and the reason.
- `exit` of a `gen_server:call` that ran out of time is of class `exit`, not `error`.
- `process_flag(trap_exit, true)` only in who really handles the `'EXIT'` messages, otherwise they fill the mailbox.
- Supervisors: `intensity` and `period` chosen on purpose, `rest_for_one` when those after depend on the one before.

## Processes and messages
kind: concurrency
when: gen_server, gen_statem, receive, spawn, spawn_link, ets, monitor, link, handle_call, handle_cast, mailbox, pg, timer:sleep
- One `gen_server` handles one message at a time. After 5 seconds `call` exits in the caller, while the work goes on: slow work in another process, and `gen_server:reply/2`.
- `cast` and `!` have no brake: a process slower than its senders fills the memory. Use `call`, or a limit, and look at `process_info(Pid, message_queue_len)`.
- A selective `receive` goes through the whole mailbox at each message. Clean up unknown messages in `handle_info/2`.
- `spawn` alone loses errors: `spawn_link`, `spawn_monitor`, or a child of a supervisor.
- An `ets` table dies with its owner: a process that does nothing else owns it. Two operations in a row are not one: `ets:update_counter/3`, `ets:insert_new/2`.
- `timer:sleep` in a `gen_server` blocks it: `erlang:send_after/3`.

## Security in Erlang
kind: security
when: list_to_atom, binary_to_atom, binary_to_term, os:cmd, open_port, ssl:, rand:, cookie, file:consult, erl_eval, ssh:daemon
- Atoms are never freed (about a million, then the node stops): `binary_to_existing_atom/1` on input, also for the keys of JSON.
- `binary_to_term(B, [safe])` on data from outside, and refuse functions; JSON is better (`json` module, OTP 27+).
- `os:cmd` uses a shell: `open_port({spawn_executable, Path}, [{args, Args}, exit_status])`.
- `ssl:connect` checks the certificate by default only from OTP 26. Give always `{verify, verify_peer}` and `{cacerts, public_key:cacerts_get()}`.
- `crypto:strong_rand_bytes/1` for tokens, not `rand`. Compare with `crypto:hash_equals/2`, on binaries of the same length.
- Who has the cookie of the cluster controls every node: closed network, or distribution over TLS.

## Tests and checks
kind: testing
when: eunit, common_test, ct, proper, dialyzer, rebar3, xref, meck, init_per_testcase, ?assertEqual
- `rebar3 eunit`, `rebar3 ct` for what needs a system running, PropEr for properties. Start and stop processes in `init_per_testcase` and `end_per_testcase`.
- `rebar3 dialyzer` and `rebar3 xref` in CI, `erlfmt` if the project has it, `warnings_as_errors` in `erl_opts`.
- Wait for a message with `receive … after 1000 -> ct:fail(timeout) end`, not with `timer:sleep`.
- With `meck` always `meck:unload` at the end, and `passthrough` for what is not replaced. Commit `rebar.lock`.

## Where people go wrong
kind: pitfalls
- A variable already bound is compared, not assigned: `{ok, X} = f(), {ok, X} = g()` fails if they differ. In a `fun` or a comprehension the same name in the head is a new one.
- `=<` and `>=`; `=:=` compares without converting, `==` holds `1` equal to `1.0`. `#{}` as a pattern matches every map.
- `L ++ [X]` in a loop and `length(L) > 0` are linear: put in front and `lists:reverse/1`, `L =/= []`.
- `and`, `or` compute both sides and want booleans: `andalso`, `orelse`.
- A part of a large binary keeps it all in memory: `binary:copy/1`.
- A second load of new code kills the processes that still run the oldest: call yourself with `?MODULE:loop(S)`.
- OTP 29: the `ssh` daemon gives neither shell nor SFTP unless asked; the current folder is last in the code path; `catch`, `and`, `or` can warn.
