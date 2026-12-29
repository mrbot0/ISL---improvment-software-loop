---
title: Node servers: Express, Fastify, NestJS, Hono
about: HTTP servers in Node: where errors go, what checks the input, in which order things run, how the server stops.
language: javascript, typescript
uses: express, fastify, @nestjs/core, @nestjs/common, @nestjs/platform-express, @nestjs/platform-fastify, hono, @hono/node-server, @hono/zod-validator, fastify-plugin, body-parser, express-session, nest-cli.json
checked: 2026-12
versions: Express 5.3, Fastify 5, NestJS 12 (August 2026), Hono 5. Express 4 and NestJS 11 are still everywhere: read package.json first, the two majors differ in errors, paths and body.
---
One process serves everybody with one thread. A slow synchronous line, an error that nobody catches or a value kept in a module
belongs to all the users at the same time. The four frameworks differ in who catches errors and who checks the input.

## Where errors go
kind: errors
when: express, fastify, app.use, next(, errorHandler, setErrorHandler, onError, HTTPException, HttpException, ExceptionFilter, unhandledRejection, uncaughtException, res.status, reply.send
- Express 5: a handler that returns a rejected promise goes to the error handler by itself. Express 4: it does not, the request hangs and the process may end. There every async handler needs `try/catch` with `next(err)`, or a wrapper.
- The Express error handler has exactly four parameters, `(err, req, res, next)`, also when `next` is not used: with three it is an ordinary middleware. It is registered after all the routes.
- Errors born outside the promise are seen by no framework: events of a stream, `setTimeout`, a callback, a promise nobody awaits. Use `pipeline` from `node:stream/promises` and `await`. After `uncaughtException` log and exit.
- Fastify: in an async handler either `return value`, or `reply.send()` followed by `return reply`. Doing neither, or both, gives an empty or a double answer. One `setErrorHandler`, plus `setNotFoundHandler`.
- NestJS: throw `NotFoundException` and its sisters from services or controllers; anything that is not an `HttpException` becomes 500. One global filter to give errors a single shape.
- Hono: `throw new HTTPException(403, { message })`, one `app.onError`. In all four the client gets a code and a short message, the log gets the stack.

## Checking what comes in
kind: web
when: req.body, req.query, req.params, request.body, c.req, zod, ajv, joi, class-validator, ValidationPipe, schema, @Body, @Query, DTO, zValidator, safeParse
- TypeScript types check nothing while the program runs: `req.body as Order` is a wish. Parse with a schema at the edge and use only the result.
- A query parameter can be a string, an array (`?a=1&a=2`) and in Express 4 also an object (`?a[b]=1`). `req.query.id.trim()` fails, or a filter of MongoDB receives an operator.
- Express 5: `req.query` cannot be assigned any more, and nested brackets are not parsed unless `app.set('query parser', 'extended')`. `req.body` is `undefined` when no parser ran, for example with the wrong `Content-Type`: do not destructure it before checking.
- Fastify: declare `schema.body`, `schema.querystring`, `schema.params`. By default the validator changes the data: it converts types (`"5"` becomes 5) and removes what is not declared if `additionalProperties` is false. Version 5 wants full schemas, with `type: 'object'`.
- Fastify: declare `schema.response` too. Fields that are not in it are left out of the answer, which is faster and stops a password hash from going out.
- Hono: `zValidator('json', schema)` and then `c.req.valid('json')`. `await c.req.json()` alone has checked nothing.
- NestJS: `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. Without `whitelist` unknown fields arrive at the service, `isAdmin` included. The DTO must be a class, and imported as a value: with an interface or `import type` nothing is validated.
- Nested objects with class-validator need `@ValidateNested()` and `@Type(() => Item)`, otherwise the inside is not checked.
- Never pass the whole body to the database: `create({ data: req.body })` lets the client choose the owner.

## Order in which things run
kind: idiom
when: middleware, app.use, router, preHandler, onRequest, addHook, register, decorate, fastify-plugin, Guard, Interceptor, @Module, @Injectable, Scope.REQUEST, forwardRef, c.set, @UseInterceptors
- Express and Hono run in the order of registration: what is registered after a route does not protect it. Put parsers, authentication and limits before the routes.
- Paths of Express 5: a wildcard needs a name (`/*path`, and `req.params.path` is an array), an optional part is written `{/:id}`. `/*`, `/:id?` and regular expressions inside a string throw when the program starts.
- Fastify: what is registered inside a plugin (hooks, decorators, error handler) is valid only there and below. To share it with the parent wrap the plugin in `fastify-plugin`. An authentication hook that “does not run” is nearly always this.
- Fastify hooks: `onRequest`, `preParsing`, `preValidation`, `preHandler`. The body exists only from `preValidation` on. Check the token in `onRequest`, before spending time on the body.
- `decorateRequest('user', {})` throws in Fastify 5: one object would be shared by all requests. Declare `null` and fill it in a hook.
- NestJS: middleware, guards, interceptors, pipes, handler, interceptors again, filters. A guard therefore sees the body before it is validated.
- NestJS: `Scope.REQUEST` spreads to everything that depends on it, and rebuilds that whole chain at each request. For the current user use `AsyncLocalStorage`.

## Security of the server
kind: security
when: helmet, cors, trust proxy, session, cookie, jsonwebtoken, jwt, rate-limit, sendFile, redirect, render, multer, UseGuards, res.redirect, credentials, limit
- `trust proxy`: with `true` anybody can choose the address they appear to have with `X-Forwarded-For`, and the limits by address stop working. Give the number of proxies or their addresses. Without it, behind a proxy all the clients look like one.
- CORS: `origin: true` or a function that returns whatever arrives, with `credentials: true`, opens the API to every site. Use a list. CORS is not a control of access: curl ignores it.
- The memory store of `express-session` loses the sessions at each restart and grows for ever. The cookie: `httpOnly`, `secure`, `sameSite`, and a new session id after sign-in.
- Limit the size of the body for each route. JSON defaults: 100 kB in Express, 1 MiB in Fastify, none in Hono (`bodyLimit`).
- JWT: name the accepted algorithm in `verify`; `decode` checks nothing. Hono 5 wants `alg` in its `jwt` middleware.
- `res.redirect(req.query.next)`: accept only paths of the site, and refuse `//host` and backslashes.
- `res.sendFile(name, { root })`, never a path built by joining. `res.render(view, req.query)` gives the client the options of the template engine.
- NestJS: one global guard that closes everything and a `@Public()` mark for the exceptions. A guard on each controller is forgotten on the next one.

## Starting, limits of time and stopping
kind: resources
when: listen, SIGTERM, server.close, app.close, keepAliveTimeout, enableShutdownHooks, onClose, cluster, readFileSync, JSON.parse, worker_threads
- On `SIGTERM`: stop accepting, let the requests under way finish, close the pools, exit; with a time limit of its own shorter than the one of the platform. `server.close()` in plain Node, `app.close()` in Fastify and NestJS.
- NestJS calls `onModuleDestroy` on a signal only after `app.enableShutdownHooks()`. Fastify runs the `onClose` hooks: close the pool there.
- `keepAliveTimeout` of Node is 5 seconds in many versions, of Fastify 72. Behind a load balancer it must be longer than the idle time of the balancer (often 60 seconds): otherwise some requests end in 502 for no visible reason.
- Express 5 gives an error of `listen` (port in use) to the callback: read its argument, or the program looks started and is not.
- Synchronous work blocks everybody: `readFileSync`, `bcrypt.hashSync`, a large `JSON.parse`, a regular expression with nested repetitions. Use the asynchronous form or a `worker_threads` pool.

## Tests of a server
kind: testing
when: supertest, inject, app.request, createTestingModule, overrideProvider, vitest, jest, describe
- Build the application in a function that does not listen (`buildApp()`); the main file calls it and listens. Tests then need no port.
- Express: `supertest(app)`. Fastify: `await app.inject({ method, url, payload })`. Hono: `await app.request('/path', { method: 'POST', body })`.
- NestJS: `Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(fake)`, then `app.init()`. Global pipes, filters and guards added in `main.ts` are not there: put them in a function used by both, or register them as `APP_PIPE`, `APP_GUARD`.
- Test what fails: body missing, wrong type, unknown field, no token, token of another user, object of another user.

## Between one version and the next
kind: versions
when: "express": "4, "express": "^4, body-parser, asyncHandler, express-async-errors, res.json(, app.del, req.param, hono/bun, @nestjs/cli, nest upgrade
- Express 4 to 5: `req.param()`, `app.del()`, `res.redirect('back')`, `res.json(obj, status)` and `res.send(status)` are gone; `res.status()` wants a whole number from 100 to 999; `express-async-errors` and wrappers are no longer needed.
- Fastify 4 to 5: Node 20 or later, full JSON schemas, `listen({ port, host })` only as an object, `reply.redirect(url, code)` with the address first, `request.hostname` without the port.
- NestJS 11 to 12: packages are ESM only. A CommonJS application still works, with Node 20.19 or 22.12 at least, because of `require(esm)`; Jest needs Node 24.9. The order of the lifecycle hooks follows the levels of the modules. `nest upgrade` does the mechanical part.
- Hono 4 to 5: ESM only, Node 22.12 or later. Adapters moved from `hono/bun`, `hono/vercel` and so on to `@hono/bun`, `@hono/vercel`. `c.req.json()` returns `unknown`. Cookies signed by version 4 are no longer accepted.
