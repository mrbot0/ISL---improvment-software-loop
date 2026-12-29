---
title: Observability
about: Logs, metrics, traces and alarms that answer questions during an incident, without drowning, without high costs and without personal data.
checked: 2026-12
---
What is recorded is worth what it answers at three in the morning: since when, for whom, in which version, waiting for what. Most
systems record a lot and cannot answer one of these; the rest is cost.

## Logs
kind: tooling
when: log, logger, logging, console.log, print(, console.error, slf4j, winston, pino, serilog, zap, slog, structlog, printStackTrace
- One line, one event, with fields: `event=payment_refused order_id=42 reason=expired_card duration_ms=180`. The text is constant and the values are fields: a sentence with values joined in cannot be counted or grouped.
- In every line: time in UTC with milliseconds, level, service, version, environment, identifier of the request or `trace_id`. Put them once in the context of the logger, not at each call.
- Levels: `error` somebody has to do something; `warn` it went on, but look if it repeats; `info` a fact of the business or a change of state; `debug` off in production. A wrong input from a user is not an `error`.
- An exception is logged once, where it is handled, with its stack and with what was being done to which object. Logged at each level it looks like five faults.
- At the end of each request one line with everything (route, status, duration, user as an identifier, number of queries) is worth more than ten in the middle.
- Never one line for each element of a loop: one at the end with the counts.
- A library does not configure logging and does not print: it uses the logger it is given.

## Metrics
kind: tooling
when: metric, counter, gauge, histogram, prometheus, statsd, micrometer, meter, labels, prom-client, increment, observe(, datadog
- For each service: requests, errors, durations. For each resource (pool, queue, processor, disk): use, waiting, errors. For the business: orders, payments, sign-ins a minute. The last find what the others do not see.
- Counter for what only grows, gauge for what goes up and down, histogram for durations and sizes. A mean kept in a gauge cannot be added up over machines, a histogram can.
- Name with the unit: `http_request_duration_seconds`, `queue_messages`, `orders_created_total`.
- Each combination of labels is a series that costs memory. Never as a label: user, order, full address, text of an error, time. Use the route `/orders/{id}` and not the path. Ten labels of ten values are not a hundred series but ten thousand million.
- Keep a metric under a few thousand series in all. One release with a free label can bring down the system of metrics.
- Choose the borders of a histogram around the promise: if it is 300 ms, there must be a border at 0.3. A percentile is only as fine as the borders.
- A counter starts again from zero with the process: look at its rate, over a window of at least four readings.
- Make the series exist with zero at the start (`result="error"` 0), otherwise the first error is not seen as an increase.

## Traces
kind: tooling
when: trace, span, opentelemetry, otel, tracer, traceparent, startSpan, jaeger, zipkin, context, propagation, baggage, instrumentation
- Use OpenTelemetry and its automatic instrumentation first: incoming requests, HTTP client, database, queue. By hand only the steps of the business.
- The context travels in the header `traceparent`. It gets lost in threads of a pool, in callbacks, in queues and in jobs: there pass it on by hand. For a message use a link to the span that sent it.
- Names of spans with few values: `GET /orders/{id}`, `SELECT orders`. The rest goes in attributes, with the common names: `http.request.method`, `http.route`, `http.response.status_code`, `db.query.text`.
- Close each span in a `finally`, and mark the error on it. A span not closed is not sent.
- Do not make a span for each small function or for each element of a loop: above a few hundred a trace cannot be read.
- Keep all those with errors or slow, and 1 to 10 per cent of the others. Deciding at the start is simple but loses the rare ones; deciding at the end needs a collector that waits.
- At shutdown send what is still in memory, or the last seconds before a crash are missing.
- Write the `trace_id` in the logs: it is the bridge between the two.

## Alarms
kind: errors
when: alert, alertmanager, pager, slo, sli, threshold, burn, on-call, oncall, runbook, rule, for:, monitor
- Wake a person only for what users feel and what somebody can do something about: errors, slowness, orders that stop. Processor at 90 per cent is a line in a panel, not an alarm.
- Each alarm says what it means, how bad it is, the first three things to look at, how to reduce the harm.
- From a promise of 99.9 per cent in 30 days: wake if in one hour errors go 14.4 times faster than allowed (2 per cent of the month used up) and it is still so in the last 5 minutes; also at 6 times over 6 hours. At exactly the allowed speed over 3 days: a task for working hours, nobody is woken.
- Nothing arriving is a fault too: an alarm for the absence of the metric, for a scheduled job without a success in twice its interval, for a system of alarms that has stopped.
- With few requests a percentage jumps: one error in three calls at night is 33 per cent. Ask for a minimum number of events.
- Look ahead at what ends: certificates 21 days before, disks, quotas, 32-bit keys.
- An alarm that was ignored three times is to be changed or removed. An alarm that is always there hides the next one.

## What to add to code that has nothing
kind: idiom
when: handler, middleware, client, consumer, job, cron, worker, catch, retry, cache, pool, release
- Begin from the borders: each request that comes in, each call that goes out (to whom, outcome, duration), each message consumed, each job (start, end, number of elements).
- Then where the program decides in silence: `catch` that goes on, fallback used, retry, value discarded, breaker opened, element skipped. Each with its counter.
- Then the waits: time spent waiting for a connection of the pool, length and age of the queue. The age of the oldest message tells more than the length.
- For a scheduled job: `last_success_timestamp`. Success and error counters say nothing when it has not even started.
- Mark every release and every change of a switch on the panels: most incidents begin there.
- Then ask: with only this, could I tell a slow database from a slow partner? A new version from an old one? One customer from all of them?

## Privacy and safety of what is recorded
kind: security
when: password, token, authorization, cookie, email, headers, body, request, redact, mask, pii, secret, query string
- Never whole requests, answers, headers or objects of a user: they contain `Authorization`, cookies, passwords, addresses. List the fields that may go in, do not list the ones to take out.
- Tokens are also in addresses (`?token=`), in messages of exceptions, in connection strings, in the text of queries with values joined in.
- A user is an internal identifier. Not the mail, also not its plain hash, which can be found by trying.
- Text from outside can contain line breaks and forge a line: the JSON format of the logger escapes them, a joined string does not.
- `baggage` and `traceparent` leave towards third parties with the calls: send them only to your own services.
- Pages of metrics, traces and profiles are not public: they show addresses, names of customers, versions.
- Logs have a term (30 to 90 days is usual) and access is limited: they are the largest copy of personal data that nobody has listed.

## Faults and false alarms
kind: pitfalls
- A log inside `if (debug)` whose argument is built anyway: an object serialised at each call for nothing. Pass the pieces or a function.
- An error reduced to its message: without type, stack and cause it cannot be found. Pass the exception to the logger.
- `error` for each 404 or refused password: nobody reads that level any more.
- A synchronous write of logs to a slow disk or service stops the program: use a buffer with a limit, that discards and counts.
- Not a finding: no traces in a program that is a single process with one database; no metric in a script; a `print` in a command whose output is that text.
