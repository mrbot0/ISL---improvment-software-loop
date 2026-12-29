---
title: Access to functions and pages
about: Routes, actions and methods open to who should not call them: missing or skipped checks of sign-in and role, matchers that miss, defaults that open.
group: access
cwe: 862, 863, 285, 425, 306
owasp: A01:2025, API5:2023
checked: 2026-12
---
Here the question is not whose the data is, but who may call this function at all. The check usually exists, and the fault is in the way it
is attached: one route outside the group, a rule that comes too late, a method that nobody thought could be called.

## What goes wrong
kind: danger
- An ordinary account calls `/admin/users`, `POST /api/refunds`, a job, a maintenance or debugging page. The button is hidden, the address is not.
- A function without sign-in at all: a route added in a hurry, a webhook without signature, an endpoint for metrics, health or documentation that also changes something.
- Raising one’s own role: the function that assigns roles checks that the caller is an administrator, not that the role given is within what they may give.
- A check only in the interface or only in the gateway: who reaches the service from inside, or by another host name, meets none.
- Rules by address are skipped by variants of the address: a final slash, capital letters, `//`, `%2e`, `;x=1`, an extension, another method.
- Severity: critical for administration, payments, creation of accounts and keys, execution of tasks without the right role; high for the rest that writes.

## How to recognise it in the code
kind: signs
when: router., app.get, app.post, app.use, @app.route, @router., @RequestMapping, @GetMapping, @PostMapping, permitAll, requestMatchers, antMatchers, @PreAuthorize, @Secured, [AllowAnonymous], [Authorize], MapGet, MapPost, login_required, permission_classes, AllowAny, before_action, skip_before_action, Route::, middleware(, HandleFunc, isAdmin, is_admin, user.role, hasRole, IsInRole, 'use server', matcher
- A route registered before, or outside, the middleware that checks. The order in the file is part of the rule.
- An exception larger than needed: `permitAll` on `/api/public*`, `except: [:show, :index, :export]`, a `matcher` that leaves out what has a dot in the name.
- `[AllowAnonymous]` on a class, which cancels every `[Authorize]` of its methods. `skip_before_action` in a parent controller.
- A comparison of roles by text with `includes` or `startsWith`: `'non-admin'.includes('admin')`. A role read from the body, from a cookie that is not signed, or from a token never verified.
- `if (user.role = 'admin')`, `if (isAdmin)` where `isAdmin` is a function and is always true, a check without `await`.
- A refusal without a way out: `res.status(403).send()` and then the code goes on; a redirect in PHP without `exit`.
- A default that says yes: `catch { return true }`, an unknown role that falls into the last branch, a flag such as `AUTH_ENABLED=false` that remains in production.
- Consumers of queues, handlers of GraphQL, gRPC, WebSocket and scheduled functions: the middleware of HTTP does not run for them.

## The safe way
kind: safe
when: authorize, authentication, role, permission, policy, middleware, guard, matcher, deny, anyRequest, fallback, scope, admin
- Closed by default: a rule on everything, and a short written list of what is open. A route forgotten must answer 401 or 403.
- Check where the work is done (service, action, resolver) and not only in front of it. The gateway and the middleware are the first wall, not the only one.
- Ask for a permission (`refund:create`) and not for a role: roles change, and are translated into permissions in one place.
- Decide on what the server knows: the session or the verified token, and the current state in the database for what counts (disabled account, role removed an hour ago).
- Whoever gives rights can give only those they have, not to themselves, and not above a level. Heavy actions ask for the password or a second factor again.
- An error during the check is a refusal.
- Remove from production what is not needed: consoles, documentation of internal functions, test routes. A secret address does not replace a check.

### for: javascript, typescript
```js
const api = express.Router();
api.use(requireSession);                       // before every route of the group
api.post('/refunds', requirePermission('refund:create'), createRefund);
```
An asynchronous function that refuses must stop: `return res.sendStatus(403)`. Next.js: a function with `'use server'` is an address anyone can call with any arguments, also if no page uses it; a check in a layout is not repeated at each navigation; `proxy` (before 16 `middleware`) is only a first filter. NestJS: a global guard with `APP_GUARD` and a `@Public()` decorator for the exceptions.

### for: python
Django: `LoginRequiredMiddleware` (5.1+) closes everything and `@login_not_required` opens. Django REST Framework allows everybody unless `DEFAULT_PERMISSION_CLASSES` is set: put `IsAuthenticated` there. FastAPI: `APIRouter(dependencies=[Depends(require_admin)])` for the group; a dependency that returns `False` and does not raise stops nothing. Flask: a `before_request` that refuses, with a list of exceptions; `@app.route` must be the outermost decorator, above `@login_required`, otherwise the function without the check is the one registered.

### for: java, kotlin, scala, groovy
```java
http.authorizeHttpRequests(a -> a
    .requestMatchers("/login", "/assets/**").permitAll()
    .requestMatchers("/admin/**").hasRole("ADMIN")
    .anyRequest().authenticated());
```
The first rule that matches wins: from the narrow to the wide, and always an `anyRequest()`. `@PreAuthorize` works only with `@EnableMethodSecurity`, through the proxy (not from `this.method()`), and on methods that can be overridden: in Kotlin the class must be open (plugin `spring`). `hasRole("ADMIN")` looks for `ROLE_ADMIN`, `hasAuthority` for the exact text. `web.ignoring()` takes away all protection, the headers too. Actuator: expose only `health`.

### for: csharp, fsharp, vbnet
```csharp
builder.Services.AddAuthorizationBuilder().SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
app.UseAuthentication(); app.UseAuthorization();
```
The fallback covers what has no attribute, minimal APIs included: `MapGroup("/admin").RequireAuthorization("Admin")`. `[Authorize(Roles = "A,B")]` means one of the two, two attributes mean both. `AllowAnonymous` always wins.

### for: go
```go
admin := http.NewServeMux()
admin.HandleFunc("POST /admin/refunds", createRefund)
mux.Handle("/admin/", requireRole("admin", admin))
```
Wrap the whole group, not one function at a time. Never the `DefaultServeMux`: importing `net/http/pprof` or `expvar` adds public routes to it. In gRPC two interceptors are needed, unary and stream.

### for: php
Laravel: `Route::middleware(['auth', 'can:refund'])->group(…)`, and `php artisan route:list -v` to see what is outside. A `FormRequest` with `authorize()` that returns `true` checks nothing. Symfony: the first line of `access_control` that matches wins; add `#[IsGranted]` on the method. After `header('Location: …')` always `exit`.

### for: ruby
`before_action :authenticate_user!` in `ApplicationController`, and `skip_before_action … only:` with few names. Controllers that inherit from `ActionController::Base` or `API` directly are outside. In the routes, `authenticate :user, ->(u) { u.admin? } do mount Sidekiq::Web => "/sidekiq" end`.

### for: graphql
Check in the resolver or with a directive that denies by default. A mutation is reached with any query: hiding it from the documentation or switching off introspection does not close it.

## How to prove it
kind: check
when: test, security, route, role, admin, 401, 403, permission
- A table of who and what: nobody, ordinary user, user of another team, operator, administrator, for each route. Written as a test with parameters, it takes one line for each new route.
- A test that lists the routes of the framework and calls each one without a session: only those of the open list answer something other than 401, 403 or a redirect to the sign-in.
- Variants of an address that must be closed: final slash, capital letters, `//`, `HEAD` and `OPTIONS`, `X-HTTP-Method-Override`, the port of the service without the gateway.
- The role taken away while the session is open: the next call is refused.
- An administrator of one team tries to give the role of administrator of the whole installation: refused.
- The refusal has no effects: after a 403 look at the database, at the queue and at the mails.

## What looks like it and is not
kind: not
- Routes open by nature: sign-in, registration, password reset, health check without details, webhooks that verify a signature. They need other protections (limits, signature), not a session.
- A route without a check of its own inside a group that has one. Check that the group is really applied to it.
- Hidden buttons and routes guarded in a single page application: useful for the person, not a finding as long as the server checks.
