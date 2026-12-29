---
title: JavaScript
about: Writing JavaScript for Node and the browser that waits for its promises, does not block its one thread and trusts no input.
language: javascript, typescript
checked: 2026-12
versions: Node 26, 24 and 22 are LTS; 20 is out of support. Read "engines" in package.json, .nvmrc and the browsers list before using anything marked with a version.
---
JavaScript runs one piece of code at a time, converts values without asking, and lets a promise fail with nobody watching.
Its faults are mostly these three: something not awaited, a value of another type than expected, an object shared or changed by mistake.

## How modern JavaScript is written
kind: idiom
- Follow the project: module system, quotes, test runner and formatter are read from `package.json`, `eslint.config.*`, `biome.json`, `.prettierrc`. Add no second tool.
- `a ?? b` when absence is meant; `a || b` also throws away `0`, `''` and `false`.
- `?.` only where the value may rightly be missing: everywhere else it turns a fault into an `undefined` found three files later.
- Return a new array instead of changing the one received: `toSorted`, `toReversed`, `with` (Node 20+). `sort`, `reverse` and `splice` change the original.
- `Map` and `Set` for keys that come from data, a plain object for fixed fields. `Object.hasOwn(o, k)`, not `o.hasOwnProperty(k)`.

## Modules: import and require
kind: tooling
when: require(, module.exports, exports, import.meta, __dirname, __filename, createRequire, "type": "module", .mjs, .cjs, ERR_REQUIRE_ESM, ERR_MODULE_NOT_FOUND
- `.mjs` is ESM, `.cjs` is CommonJS, `.js` follows `"type"` in the nearest `package.json`. Do not mix `require` and `import` in one file.
- In ESM run by Node a relative import needs the extension, `./user.js`, and a folder does not become its `index.js`. Bundlers forgive both.
- `__dirname` does not exist in ESM: `import.meta.dirname` (Node 20.11+), before that `path.dirname(fileURLToPath(import.meta.url))`.
- `require()` of an ES module works from Node 22.12, unless it has a top-level `await`. Earlier: `await import()`.
- Two modules that import each other: what is used while loading is `undefined`, or raises “Cannot access before initialization”. Move what is shared to a third file.
- What a module does when loaded, it does in tests too: export a function that starts the server, do not start it on import.
- JSON: `import data from './x.json' with { type: 'json' }`; the older `assert { … }` is refused. Built-in modules with their prefix, `node:fs`.

## Promises and async
kind: concurrency
when: async, await, Promise, Promise.all, Promise.allSettled, .then(, .catch(, forEach, AbortController, AbortSignal, unhandledRejection
- Every promise is awaited, returned, or given a `.catch`. One left alone that fails ends the Node process.
- `array.forEach(async …)` waits for nobody. In order: `for (const x of xs) await f(x)`. Together: `await Promise.all(xs.map(f))`.
- Independent calls start together inside `Promise.all([getA(), getB()])`. Started earlier and awaited one by one, the second can fail while the first is awaited, and counts as unhandled.
- `Promise.all` gives up at the first failure and the others go on. `Promise.allSettled` when each result counts: look at every `status`.
- Limit how many run at once: a thousand `fetch` or queries exhaust the connections. Work in groups, or with `p-limit`.
- Inside `try` write `return await f()`: with `return f()` the `catch` here does not see the failure.
- `new Promise(async (resolve) => …)` loses what the inner function throws. Wrap only callbacks.
- Between two `await` other code runs: read, check and write shared state without an `await` in the middle.
- Time limit: `fetch(url, { signal: AbortSignal.timeout(5000) })`. `Promise.race` with a timer answers in time but does not stop the work.

```js
let opening;                       // one connection, even with ten callers at once
export const db = () => (opening ??= connect().catch((e) => { opening = undefined; throw e; }));
```

## The one thread and the event loop
kind: performance
when: readFileSync, execSync, scryptSync, JSON.parse, reduce, process.nextTick, setImmediate, worker_threads, Worker, performance.now, cpu-prof
- While a function runs, no other request, timer or click is served. Suspect loops on large arrays, `JSON.parse` of many megabytes, `*Sync` functions, regular expressions with nested repetition.
- `*Sync` is right while starting and in command-line tools, wrong inside a request.
- `await` does not move computing elsewhere: heavy work goes to a `Worker`, another process or a queue. In a long loop, `await setImmediate()` from `node:timers/promises` every few hundred elements.
- `{ ...acc, [k]: v }` or `[...acc, x]` inside `reduce` copies everything at each step. `xs.includes(y)` inside a loop is quadratic too: build a `Set` first.
- Memory that grows: a `Map` used as a cache without a limit, listeners added at every request, timers never cleared.
- Measure first: `node --cpu-prof app.js`, `monitorEventLoopDelay()` from `node:perf_hooks`, two heap snapshots compared.

## Errors
kind: errors
when: try, catch, throw, new Error, finally, uncaughtException, process.on, .catch(, cause, AggregateError, console.error, next(err)
- Throw only `Error` objects, and keep the origin: `throw new Error('order not saved', { cause: err })`.
- Distinguish by `err.code` or by class, never by the words of the message. What is caught may be anything: `err instanceof Error` before `.message`.
- An empty `catch`, or one that logs and goes on, gives the caller an `undefined` to trip over. Repair, translate, or let it pass.
- `return` inside `finally` replaces the result and hides the exception.
- `JSON.stringify(err)` is `{}`: give the logger the error itself, or `err.stack`.
- A stream or an `EventEmitter` that emits `'error'` with no listener ends the process: add the listener where the object is made.
- After `uncaughtException` the state is unknown: log, stop accepting work, exit with a code other than 0 and let the supervisor restart.
- Express 4 does not catch what an `async` handler throws, Express 5 does. In 4: `.catch(next)`.

## Conversions, equality and copies
kind: pitfalls
when: parseInt, Number(, isNaN, NaN, typeof, .sort(, Object.assign, structuredClone, JSON.stringify, .fill(, .replace(
- `===` always; `x == null` is the useful exception, true for `null` and `undefined`.
- `Number('')` and `Number(null)` are `0`, `parseInt('12abc')` is `12`. From outside: refuse empty text, then `Number(s)`, then `Number.isFinite`.
- `Number.isNaN`, not `isNaN`, which converts first. `typeof null` is `'object'`; for arrays `Array.isArray`.
- `[10, 9, 1].sort()` gives `1, 10, 9`: it compares text. `sort((a, b) => a - b)`; for words `localeCompare`.
- `['1', '2'].map(parseInt)` gives `1, NaN`: `map` passes the index as second argument.
- `{ ...o }` and `Object.assign` copy one level. `structuredClone` copies deep, throws on functions and loses the class.
- `JSON.stringify` drops `undefined` and functions, writes a `Map` as `{}` and `NaN` as `null`, and throws on `BigInt`.
- `Array(3).fill([])` is three times the same array: `Array.from({ length: 3 }, () => [])`.
- A `RegExp` with the flag `g` remembers `lastIndex`: `test` on a shared one is true, then false.
- In `s.replace(a, b)`, `$&` and `$1` inside `b` are special: with text from outside pass `() => b`.

## Objects, prototypes and this
kind: pitfalls
when: prototype, class, extends, bind(, __proto__, Object.create, for (const k in, constructor, Object.freeze, hasOwnProperty, merge
- `this` depends on the call. `setTimeout(obj.run)` and `button.onclick = this.save` lose it: `() => this.save()`, or a field `save = () => { … }`.
- `for…in` walks inherited keys too, and gives indexes as text: use `Object.entries` and `for…of`.
- Keys from outside: `__proto__` and `constructor` reach the prototype shared by all objects, and a recursive merge that follows them changes the whole process. Use a `Map`, `Object.create(null)`, or refuse those keys.
- `cache[userInput]` on a plain object finds `constructor` and `toString`: `Object.hasOwn` first, or a `Map`.
- Fields of a class are set after `super()` returns: a method called by the parent constructor sees them `undefined`.

## Numbers, money, dates and text
kind: data
when: new Date, toISOString, getMonth, setMonth, toFixed, BigInt, Intl, toLocaleString, .length, Temporal, dayjs, moment, price
- Money in whole cents, or with a decimal library: `(1.005).toFixed(2)` is `'1.00'`.
- Whole numbers above 2^53 lose digits, also in `JSON.parse`: identifiers of 64 bits travel as text.
- `new Date('2026-03-01')` is midnight in UTC, `new Date('2026-03-01T00:00')` is midnight of the machine. A day without an hour stays text `YYYY-MM-DD`, or `Temporal.PlainDate`.
- Months count from 0 and overflow: January 31 with `setMonth(1)` becomes March 3.
- Store UTC with `toISOString()`, show with `Intl.DateTimeFormat(locale, { timeZone })`. A day is not 24 hours twice a year.
- `Temporal` is built in from Node 26; before, and in some browsers, it needs a polyfill. No `moment` in new code.
- `length` counts UTF-16 units: one emoji may be 4. Cut text for people with `Intl.Segmenter`.

## Files, processes and shutdown in Node
kind: resources
when: fs, readFile, writeFile, child_process, spawn, execFile, SIGTERM, process.exit, process.env, setInterval, clearInterval, AsyncLocalStorage, existsSync
- No `existsSync` before opening: open and handle `ENOENT`. Write what others read to a temporary name in the same folder, then `rename`.
- Programs: `execFile` or `spawn` with an array of arguments; `exec` goes through a shell. On Windows `.cmd` files (also `npm`) do not start without a shell. Listen for `'error'` (not found) besides the exit code.
- On `SIGTERM`: `server.close()`, finish within a limit, close pools, set `process.exitCode`. `process.exit()` cuts what is still being written.
- `process.env` holds text: `'false'` is true. Read and check all variables once at start, and fail there with the name of what is missing.
- A timer over 2^31 ms (about 24.8 days) fires at once. `timer.unref()` for those that must not keep the process alive.
- Data of one request: `AsyncLocalStorage`, never a variable of the module, which all requests share.

## Streams
kind: resources
when: pipe(, pipeline, createReadStream, createWriteStream, Readable, Writable, Transform, ReadableStream, drain, for await, TextDecoder
- `await pipeline(source, transform, target)` from `node:stream/promises` passes errors on and closes everything. `a.pipe(b)` does neither: when `b` fails, `a` stays open.
- `write()` that returns `false` means wait for `'drain'`; ignoring it puts the whole file in memory.
- A chunk may end in the middle of a character or a line: `setEncoding('utf8')`, `readline` for lines, never `chunk.toString()` one at a time.
- Limit the size while reading: count the bytes and `destroy` over the maximum. `Content-Length` is only what the sender says.
- Once the headers are sent an error cannot become a 500: destroy the connection, so that the client sees it cut.

## Requests and the browser
kind: web
when: fetch(, axios, response.ok, addEventListener, removeEventListener, localStorage, querySelector, postMessage, retry
- `fetch` rejects only when there is no answer: 404 and 500 pass. Check `response.ok`, and expect a body that is not JSON.
- Repeat only what does no harm twice, with growing pauses, and respect `Retry-After`.
- Answers arrive out of order: cancel the previous request with an `AbortController`, or ignore what is not the answer to the last one.
- In Node read or cancel every body, also on errors: the connection stays busy otherwise.
- `addEventListener(type, fn, { signal })` and one `abort()` remove all listeners; `removeEventListener` needs the same function.
- `localStorage` is read by every script of the page and can throw: no session tokens, and inside a `try`.
- `postMessage`: check `event.origin` on arrival, name the target origin when sending.

## Tests
kind: testing
when: describe, it(, test(, expect, assert, jest, vitest, vi.mock, jest.mock, node:test, beforeEach, toEqual, useFakeTimers, supertest
- Use the runner of the project. Without one: `node --test` with `node:test` and `node:assert/strict`, or Vitest in a Vite project.
- Promises: `await expect(f()).rejects.toThrow(NotFound)`, `await assert.rejects(f, { code: 'E_X' })`. Without `await` the test passes whatever happens (Vitest 5 makes it fail).
- `expect(() => f()).toThrow()`: the function, not its result. `toEqual` ignores fields that are `undefined`, `toStrictEqual` does not.
- `vi.mock` and `jest.mock` are moved above the imports: variables of the file do not exist yet in the factory. Use `vi.hoisted`, or names that start with `mock` in Jest.
- Calls of mocks add up between tests: `clearMocks` is on by default only from Vitest 5.
- Replace time: `vi.useFakeTimers()`, `t.mock.timers.enable()`; with promises in between, `await vi.advanceTimersByTimeAsync(1000)`.
- Replace the network at the edge (`msw`, a local server on port 0 closed in `after`), not your own functions.
- An `expect` inside an `if` or a `catch` may never run: the test is green.

## Security in JavaScript
kind: security
when: eval(, new Function, innerHTML, child_process, exec(, __proto__, Math.random, jwt, req.query, req.body, path.join, RegExp, vm, redirect, cors
- `eval`, `new Function` and the module `vm` run what they are given: `vm` is not a cage.
- `innerHTML` with anything not written in the code needs a sanitizer; for text, `textContent`.
- `exec` with a value from outside runs commands: `execFile(cmd, ['--', value])`.
- `req.query.x` may be a list or an object: `?x[$ne]=1` becomes a Mongo operator. Check the shape with a schema (zod, valibot, ajv).
- `Object.assign(user, req.body)` lets the sender set `isAdmin`: copy only the expected fields.
- `path.join(root, name)` follows `../`: resolve, then check that the result starts with `root + path.sep`.
- Tokens with `crypto.randomUUID()` or `randomBytes`, never `Math.random`. `timingSafeEqual` throws when the lengths differ: compare hashes.
- `jwt.verify` with the list of `algorithms`; `jwt.decode` checks nothing.
- Redirects: `//evil.example` and `/\evil.example` leave the site. Compare the `origin` of `new URL(next, origin)`.
- `RegExp.escape(text)` (Node 24+) before building an expression from a value; limit the length of what is matched.

## Packages and checks
kind: tooling
when: package.json, npm, pnpm, yarn, bun, package-lock.json, node_modules, postinstall, eslint, prettier, biome, dependencies, devDependencies
- The lock file says which tool is used: `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`. Never two. In CI `npm ci`, or `pnpm install --frozen-lockfile`.
- What runs in production goes in `dependencies`: a package in `devDependencies` works on your machine and is missing there.
- Check the exact name, age and owner of a package before adding it: names invented by models or one letter off have been registered by others.
- A library: `"exports"`, `"files"`, `peerDependencies` for the framework of the host. Look at `npm pack --dry-run`.
- Rules that find real faults: `no-floating-promises` (typescript-eslint, needs types), `eqeqeq`, `import/no-cycle`.

## What changed between versions
kind: versions
when: engines, nvmrc, node-version, deprecated, DeprecationWarning, url.parse, new Buffer, node-fetch, ts-node, dotenv, nodemon, upgrade
- Node 22: `require()` of ES modules (22.12+), iterator methods, `union` and `difference` on `Set`, `Array.fromAsync`; `.ts` files run without a flag (22.18+).
- Node 24: `using`, `RegExp.escape`, `Error.isError`, `Promise.try`.
- Node 26: `Temporal`, `Map.prototype.getOrInsert`, `Iterator.concat`. Gone: `_stream_readable` and similar, `--experimental-transform-types`.
- No longer needed: `node-fetch`, `uuid` for v4, `rimraf`, `mkdirp`, `dotenv` (`--env-file`, `process.loadEnvFile()`), `nodemon` (`--watch`).
- Replace when you touch them: `new Buffer()`, `url.parse()` (use `new URL`), `fs.exists`, `substr`.
- To upgrade: tests with `node --trace-deprecation`, then `engines`, `.nvmrc`, the container image and the CI together.
