---
title: Go
about: Writing Go whose errors keep their cause, whose goroutines end, and whose slices and interfaces do not surprise.
language: go
checked: 2026-12
versions: 1.27 is the newest (August 2026); only the last two, 1.27 and 1.26, get repairs. The `go` line of go.mod decides which language and which defaults apply.
---
Go is small, compiles strictly and says little when something goes wrong while it runs. Its faults come from errors dropped or left
without context, goroutines nobody stops, memory shared through slices and maps, and clients and servers without time limits.

## How Go is written now
kind: idiom
- Read the `go` line of `go.mod` first: a newer feature does not compile, and the meaning of a loop variable depends on it.
- The standard library before a helper of your own: `slices`, `maps`, `min`, `max`, `log/slog` (1.21+), `for i := range n` and `cmp.Or` (1.22+).
- Accept small interfaces, return concrete types. Define the interface in the package that uses it, with the one or two methods it needs.
- The methods of a type take all a pointer or all a value; a pointer when one changes it or it holds a `sync.Mutex`.

## Errors and their context
kind: errors
when: err != nil, errors.Is, errors.As, errors.New, fmt.Errorf, %w, errors.Join, panic, recover, log.Fatal, os.IsNotExist
- Say what you were doing and wrap with `%w`: `fmt.Errorf("load order %d: %w", id, err)`. Small letters, no “failed to” at each level.
- Test with `errors.Is(err, fs.ErrNotExist)` and `errors.As(err, &target)`, or `errors.AsType[*fs.PathError](err)` (1.26+). `err == sql.ErrNoRows` and `os.IsNotExist` stop working as soon as somebody wraps the error.
- Log an error or return it, not both. `%w` makes the inner error part of what the package promises. At its edge use `%v` for inner details, and an error of your own that callers can test: `var ErrNotFound = errors.New("order: not found")`.
- Errors that get lost: `Close` on a written file, `rows.Err()`, `tx.Commit`, `bufio.Writer.Flush`, `scanner.Err()`, `Encode`. `_ = f()` needs a reason beside it.
- Never `return nil, nil`: the caller checks `err`, finds none and uses the nil.
- A panic in a goroutine ends the whole process: `recover` works only in a deferred function of that same goroutine; the one of `net/http` covers only the goroutine of the handler.
- `log.Fatal` and `os.Exit` skip every `defer`: only in `main`, around a `func run(ctx context.Context) error`.

## Goroutines, channels and cancellation
kind: concurrency
when: go func, chan, select, make(chan, WaitGroup, errgroup, close(, goroutine, worker, time.After, NewTicker, context.Context, ctx, WithTimeout, WithCancel, context.Background, ctx.Done
- Before writing `go`, answer: who waits for it, what ends it, where its error goes.
- The commonest leak: a goroutine sends on a channel without a buffer and the receiver has already returned for a timeout. Leave room for the result, `make(chan result, 1)`, or `select` between the send and `ctx.Done()`.
- Several jobs with errors: `golang.org/x/sync/errgroup`. The first error cancels the context of the others, and `SetLimit` bounds how many run.
```go
g, ctx := errgroup.WithContext(ctx)
g.SetLimit(8)
for _, u := range urls {
	g.Go(func() error { return fetch(ctx, u) }) // u is new at each turn with go 1.22 or later in go.mod
}
if err := g.Wait(); err != nil { return err }
```
- `wg.Add(1)` goes before `go`, not inside the goroutine. From 1.25 `wg.Go(func() { … })` does both.
- Only the sender closes a channel, once: sending on a closed one panics, receiving gives the zero value at once (`v, ok := <-ch`). A nil channel blocks for ever.
- `ctx` is the first parameter of whatever waits, and is never kept in a struct. `ctx, cancel := context.WithTimeout(ctx, 5*time.Second); defer cancel()`: without the call the timer and the children stay until the parent ends.
- `context.Background()` in the middle of a request cuts the chain: the work goes on after the client has left. Work that must outlive the request: `context.WithoutCancel(ctx)` (1.21+) with a time limit of its own, because `r.Context()` is cancelled when the handler returns.
- `QueryContext`, `http.NewRequestWithContext`, `exec.CommandContext`: the forms without a context cannot be stopped. A long computation must look at `ctx.Err()` by itself.
- To find leaks: `/debug/pprof/goroutine?debug=2`, `go.uber.org/goleak` in tests, and the profile `goroutineleak` (1.27+).

## Locks and races
kind: concurrency
when: sync.Mutex, RWMutex, sync.Map, atomic, Lock(), Unlock, sync.Once, race, concurrent map writes
- Two goroutines, one variable, at least one writing without a lock or a channel: a race, also for a `bool`. A map read and written together stops the process, and `recover` does not catch it.
- `go test -race ./...` sees only what the run goes through, and what it reports is always a fault.
- Mutex right above the fields it guards; `defer mu.Unlock()`; no network or database call while it is held.
- Do not return the inner map or slice from a locked method: `maps.Clone`, `slices.Clone`.
- Never copy a value that holds a `Mutex`, a `WaitGroup` or an atomic (`go vet`: copylocks).
- The same goroutine cannot lock twice: a public method that calls another public method blocks for ever.
- “Check, then act” in two separate locks is a race that `-race` does not see.

## Interfaces, nil and generics
kind: types
when: interface, interface{}, .(type), type assertion, comparable, constraint, embedding, generic, *MyErr, MarshalJSON, nil
- An interface is nil only when it holds neither a type nor a value. So a nil pointer returned as an interface is an error that is not there:
```go
func check() error {
	var e *MyErr // nil
	return e     // the caller sees err != nil
}
```
- Functions return `error`, never `*MyErr`, and the good path returns the word `nil`.
- `x.(T)` panics when it is something else: `v, ok := x.(T)`, or a `switch` with a `default`.
- Comparing two interfaces with `==`, or using one as a key, panics if they hold a slice, a map or a function.
- Embedding a struct exports all its methods: callers can lock an embedded `sync.Mutex`, and an embedded `MarshalJSON` writes the outer struct as the inner one.

## Slices, maps and strings
kind: data
when: append, make([], copy(, map[string], []byte, rune, strings.Builder, slices., maps., bytes., [:
- A slice is a window on an array. `b := a[:2]; b = append(b, x)` overwrites `a[2]`. Before handing a part to others: `slices.Clone(a[:2])`, or `a[:2:2]`, which forces the copy at the first `append`.
- Copy a slice you keep if who gave it may use it again. The `[]byte` of `scanner.Bytes()` is valid only until the next call.
- A small piece of a large slice or string keeps the whole in memory: `strings.Clone`.
- `make([]T, n)` followed by `append` leaves n empty elements first: `make([]T, 0, n)`.
- Writing in a nil map panics. Absent and zero are told apart by `v, ok := m[k]`.
- The order of a map changes at each run: for output and tests `slices.Sorted(maps.Keys(m))` (1.23+).
- `len(s)` counts bytes and `s[:10]` can cut a letter in half; `range` goes by runes.

## HTTP servers and clients
kind: web
when: net/http, http.Get, http.Client, ListenAndServe, http.Server, ServeMux, HandleFunc, ResponseWriter, resp.Body, http.Transport, Shutdown, r.Body
- `http.ListenAndServe`, `http.Get` and `http.DefaultClient` have no time limits: a slow peer holds a connection for ever.
```go
srv := &http.Server{Addr: ":8080", Handler: mux, ReadHeaderTimeout: 5 * time.Second,
	ReadTimeout: 30 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 2 * time.Minute}
var client = &http.Client{Timeout: 10 * time.Second} // one for the whole program
```
- `WriteTimeout` cuts streams: there use `http.NewResponseController(w).SetWriteDeadline` (1.20+).
- `defer resp.Body.Close()` after the check of `err`; up to 1.26 the connection is used again only if the body was read to the end. A 500 is not an `err`: look at `resp.StatusCode`.
- A `Transport` keeps two idle connections per host: raise `MaxIdleConnsPerHost` for one busy service, and never make a `Transport` per request.
- Limit what comes in with `http.MaxBytesReader(w, r.Body, 1<<20)`, what comes back with `io.LimitReader`.
- After `http.Error` there must be a `return`. Headers set after `WriteHeader` are ignored.
- `Shutdown(ctx)` waits for the requests under way, but `ListenAndServe` returns at once with `http.ErrServerClosed`: `main` must wait for `Shutdown`.

## Files, rows and what has to be closed
kind: resources
when: defer, Close(), os.Open, os.Create, sql.Open, QueryContext, rows.Next, BeginTx, bufio, Rollback
- `defer f.Close()` right after the check of the error. It runs at the end of the function, not of the turn of a loop: put the body in a function.
- On a file you wrote, return the error of `Close`: a full disk may show only there.
- `defer rows.Close()`, the loop, then `rows.Err()`: without it a list cut short by the network looks complete.
- `defer tx.Rollback()` right after `BeginTx`: after a commit it does nothing. Inside a transaction use `tx`, not `db`: with a full pool the second waits for ever.
- One `*sql.DB` for the program. Open connections have no limit by default and only two stay idle: `SetMaxOpenConns`, `SetMaxIdleConns`, `SetConnMaxLifetime`.

## JSON, dates and numbers
kind: data
when: encoding/json, json.Unmarshal, json.NewDecoder, omitempty, time.Parse, time.Now, time.Duration, strconv, float64, MarshalJSON
- A number read into `any` is a `float64`, and an id above 2^53 changes: a struct with `int64`, or `dec.UseNumber()`.
- Unknown fields are ignored in silence: `dec.DisallowUnknownFields()` for configuration. Absent against zero: a pointer field; `omitzero` (1.24+) works for `time.Time`, `omitempty` never did.
- A nil slice is written `null`. `encoding/json/v2` (1.27+) writes `[]`, tells capital letters apart and refuses repeated keys: changing package changes the answers.
- Compare instants with `t.Equal(u)`, not `==`. `time.Parse` without a zone gives UTC: `time.ParseInLocation`. In an image `FROM scratch`, `import _ "time/tzdata"`.
- Money in whole cents, never `float64`. `int32(n)` cuts without a word: `strconv.ParseInt(s, 10, 32)`.

## Speed and memory
kind: performance
when: Benchmark, pprof, alloc, sync.Pool, GOMAXPROCS, GOGC, GOMEMLIMIT, reflect, Sprintf
- Measure: `go test -bench=. -benchmem -count=10` with `benchstat`, `pprof` for a service, `go tool trace` for what waits. `for b.Loop()` (1.24+) in place of `b.N`.
- Most of the cost is allocation: give the size (`make([]T, 0, n)`), `strings.Builder` in loops, `-gcflags=-m` to see what goes to the heap. Pointers to small structs are not faster than values.
- In containers set `GOMEMLIMIT` a little under the limit. The number of threads follows the processor limit from 1.25; before, set `GOMAXPROCS`.

## Tests
kind: testing
when: testing.T, t.Fatal, t.Run, t.Parallel, httptest, t.Helper, t.Cleanup, testify, synctest, testing.F, testdata
- A table of cases with `t.Run(tc.name, …)`: empty, one, many, at the limit, wrong. Message: `t.Errorf("Parse(%q) = %v, want %v", in, got, want)`.
- `t.Parallel()` in a table with a `go` line older than 1.22 needs `tc := tc`, otherwise all test the last case and pass.
- `t.Fatal` only in the goroutine of the test. `t.Helper()`, `t.TempDir()`, `t.Setenv`, `t.Context()` (1.24+).
- `synctest.Test` (1.25+) gives a false clock that moves when all wait: no `time.Sleep` to wait for something.
- `func FuzzParse(f *testing.F)` for what reads input from outside; commit the cases it leaves in `testdata/fuzz`.

## Security in Go
kind: security
when: os/exec, exec.Command, html/template, text/template, template.HTML, filepath.Join, InsecureSkipVerify, math/rand, unsafe, ReverseProxy, os.Root, md5, SELECT *, INSERT INTO, db.Query, http.Redirect
- SQL with placeholders, never `fmt.Sprintf`. HTML with `html/template`: `text/template` escapes nothing, and `template.HTML(v)` switches the protection off.
- A program is started with its list of arguments and never through a shell; a value that begins with `-` is still an option, so `--` before it.
- `filepath.Join(dir, name)` does not confine: `../` gets out. `os.OpenRoot(dir)` (1.24+), or `filepath.IsLocal(name)` (1.20+). The same for names inside zip and tar.
- Tokens from `crypto/rand` (`rand.Text()` from 1.24), never `math/rand`. Secrets compared with `subtle.ConstantTimeCompare`. Passwords with bcrypt or argon2 of `golang.org/x/crypto`. Never `InsecureSkipVerify`: `RootCAs`.
- `import _ "net/http/pprof"` adds its pages to `http.DefaultServeMux`: do not show that one to the public.
- An address chosen by a user is checked in `net.Dialer.Control`, which sees the resolved IP, redirects included.
- `httputil.ReverseProxy`: `Rewrite`, not `Director`, which lets a client take away headers you added. Forms with cookies: `http.CrossOriginProtection` (1.25+).
- `govulncheck ./...` reports only the known faults the code really reaches.

## Modules and checks
kind: tooling
when: go.mod, go.sum, go mod, go get, replace, go.work, golangci, go vet, staticcheck, go generate, toolchain
- After changing imports `go mod tidy`; in CI `go mod tidy -diff` (1.23+). Commit `go.sum`.
- The `go` line is a minimum that is enforced from 1.21: raising it in a library obliges all who use it.
- Order of the checks: `gofmt -l .`, `go vet ./...`, `staticcheck` or `golangci-lint run` as the project sets them, `go test -race ./...`.
- `go fix ./...` (1.26+) brings old forms to the modern ones: in a change of its own.

## Where people go wrong
kind: pitfalls
- `:=` inside an `if` or a block makes a new variable: the outer `err` or `tx` stays nil.
- With a `go` line up to 1.21 the loop variable is one for all turns: `go func() { use(v) }()` and `&v` see the last. Raising the line changes how the code behaves.
- `break` inside `select` or `switch` leaves only that one: a label for the loop around it.
- `bufio.Scanner` stops at a line longer than 64 KB: look at `scanner.Err()`, enlarge with `scanner.Buffer`.
- `fmt.Sprintf("%s:%d", host, port)` breaks with IPv6: `net.JoinHostPort`.
- `copy` copies the shorter of the two lengths: into an empty slice, nothing. `os.Chmod(p, 644)` is not `0o644`.

## What changed between versions
kind: versions
when: go 1.19, go 1.20, go 1.21, go 1.22, go 1.23, GODEBUG, toolchain, ioutil, deprecated, rand.Seed, upgrade, GOEXPERIMENT
- 1.22: a loop variable for each turn, methods in `ServeMux`, `math/rand/v2`. 1.23: `range` over functions, timers that leave no old value in their channel.
- 1.26: `new(expr)` makes a pointer to a value, `errors.AsType`. `url.Parse` refuses a host with extra colons; `ServeMux` redirects with 307 and not 301.
- 1.27: methods with type parameters, `encoding/json/v2`, `uuid`. The settings `tls10server`, `tls3des`, `tlsrsakex`, `asynctimerchan` are gone: with the old value in `go.mod` or `//go:debug` the build fails.
- `ioutil` is deprecated: `os.ReadFile`, `io.ReadAll`, `os.CreateTemp`.
