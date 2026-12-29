---
title: Denial of service from inside the code
about: Small requests that cost much: regular expressions that explode, bodies, archives and lists without a limit, waits without an end.
group: logic
cwe: 400, 770, 1333, 409, 674, 834
owasp: A06:2025, A10:2025, API4:2023
checked: 2026-12
---
This page is not about floods of traffic, which are stopped by the network. It is about one request of a few KB that keeps a
processor busy for minutes or fills the memory, because the cost grows with something the caller chooses.

## What goes wrong
kind: danger
- A regular expression that can match the same text in many ways: 28 letters and a wrong character keep a processor busy for half a minute, and each letter more doubles it. In Node and in every single-threaded server everybody waits.
- A zip of 40 KB that becomes gigabytes; an image of a few KB with 50 000 pixels on each side; XML with entities that repeat.
- `?limit=1000000`, or a list without a limit that was short on the first day.
- A slow service called without a time limit: the requests pile up, and the fault of one becomes the stop of all.
- Nested JSON or a deep tree: the recursion ends the stack and the process.
- Severity: high if one request without sign-in stops the service for everybody; medium behind a sign-in, or if only that request suffers.

## How to recognise it in the code
kind: signs
when: new RegExp, re.compile, re.match, Pattern.compile, preg_match, Regex.IsMatch, express.json, bodyParser, io.ReadAll, ReadAllBytes, readAllBytes, file_get_contents, zipfile, ZipInputStream, tarfile, gunzip, zlib, Image.open, sharp(, req.query.limit, Promise.all, ReadHeaderTimeout, http.ListenAndServe, max_depth, XMLParser
- Regular expressions with a repetition inside a repetition, or two near that accept the same characters: `(\w+\s?)*$`, `(a|a)*`, `(.*,)*`, `\s+$` on long texts. Typical places: mail, address, name, comment, trimming, parsing of headers.
- An expression that comes from the user, or is built from the text of the user without escaping.
- Whole body, whole file, whole result of a query in memory. `SELECT` without `LIMIT`; `limit` of the request without a maximum.
- Decompression without counting the bytes that come out. The size declared inside the archive is written by who made it.
- Loops, allocations, `repeat`, `padStart`, `new Array(n)`, dimensions of an image, number of pages of a PDF with a number from the request.
- `Promise.all` or one goroutine or thread for each element of a list from outside.
- A cache or a `Map` with keys from outside that nobody empties.
- Work with a square cost: `includes` or `in list` in a loop, concatenation of strings, nested comparison of all with all.
- GraphQL without limits on depth, aliases and cost.
- Calls without a time limit: `requests.get(url)`, `http.Get`, `fetch` without `signal`, `HttpURLConnection`, queries, locks.

## The safe way
kind: safe
when: limit, timeout, size, depth, page, stream, regex, max, pool, queue, abort, decompress
- For each thing that comes from outside a limit: bytes of the body, number of elements, length of each text, depth, pages, pixels, bytes after decompression. Check the length before the regular expression.
- Expressions without ambiguity: one way only to match. `[\w ]*` instead of `(\w+\s?)*`. Or an engine that grows with the length only: RE2, the ones of Go and Rust, `NonBacktracking` of .NET. For mail and addresses the parser of the library.
- Lists always by pages, with a maximum chosen by the server; large ones by a cursor and not by `OFFSET`.
- Streams instead of whole files; count while reading, and stop when the limit is passed, deleting what was written.
- A time limit on every call outside, on every query (`statement_timeout`), on the whole request; and stop the work when the caller has gone.
- A fixed number of works at once, a queue with a maximum length, and 429 or 503 when it is full: refusing soon is better than all being slow.
- Heavy work (conversion, reports, models) in a separate process with limits on memory and processor.
- Recursion on data from outside: a counter of depth, or a loop with a stack of its own.

### for: javascript, typescript
```js
app.use(express.json({ limit: '100kb' }));
const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
```
A slow expression stops the whole process: package `re2`, or `RegExp.escape` (Node 24+) for text put in an expression. `sharp(input, { limitInputPixels: 40e6 })`. `zlib.gunzip(buf, { maxOutputLength: 10e6 }, cb)`. Limit parallel work with `p-limit`.

### for: python
`re` has no time limit: `google-re2`, or the package `regex` with `timeout=`. Django has a limit on the body in memory (2.5 MB), Flask has `MAX_CONTENT_LENGTH` with no value, FastAPI none: put it there and in the proxy. Zip: read by pieces and count, do not trust `file_size`. `Image.MAX_IMAGE_PIXELS` warns, and raises only at double: make the warning an error.

### for: java, kotlin
`Pattern` has no time limit: possessive quantifiers (`\w++`) or RE2/J. Spring limits uploads (`spring.servlet.multipart.max-file-size`), not the JSON body: limit it in the proxy. Jackson has limits on depth and length from 2.15 (`StreamReadConstraints`). Time limits on `HttpClient`, on the pool and on the query.

### for: csharp
`new Regex(p, RegexOptions.NonBacktracking)` (.NET 7+), or the constructor with `matchTimeout`. Kestrel accepts bodies of about 30 MB: `MaxRequestBodySize`. `CancellationToken` from the request passed down to the query.

### for: go
`regexp` is linear: no danger there. `http.ListenAndServe` has no time limits: `&http.Server{ReadHeaderTimeout: 5 * time.Second, ReadTimeout: …, IdleTimeout: …}`. `http.MaxBytesReader(w, r.Body, 1<<20)`, `io.LimitReader` on decompressors, `errgroup` with `SetLimit(8)`, `http.Client{Timeout: …}`.

### for: php
`pcre.backtrack_limit` stops the expression and `preg_match` returns `false`, which looks like “does not match”: compare with `=== false`. `memory_limit`, `max_input_vars`, `post_max_size`; `json_decode` with its depth.

### for: ruby
`Regexp.timeout = 1.0` (3.2+), and many expressions are linear from 3.2: `Regexp.linear_time?(re)`. Rack limits the parameters, not the JSON body: limit it in the proxy. `Timeout.timeout` can cut anywhere: use the time limits of the client.

## How to prove it
kind: check
when: test, timeout, slow, regex, limit
- For the expression: a text that almost matches, of 1 000 and of 10 000 characters, against the old and the new one. The time must grow with the length; the test has a ceiling of, for example, 100 ms. Start with few characters: with 30 the old one can take minutes.
- The body one byte above the limit: 413, and the memory of the process does not grow. The same without `Content-Length`, in pieces.
- An archive made in the test with a file of 100 MB of zeros: refused, and the folder is empty afterwards.
- `limit=1000000`: it gets the maximum, or 400.
- A service that never answers, in the test: the call ends within the limit, and other requests go on meanwhile.
- JSON nested 100 000 times: 400, and the process is alive.
- Tools: `safe-regex`, `recheck`, the rules of the linter for expressions. They signal, the measure decides.

## What looks like it and is not
kind: not
- A bad expression that runs only on constants of the code or on short texts already limited in length.
- Everything in memory in a command used by operators on their own files.
- A slow page for whoever asks for it and for no other: performance, not security.
