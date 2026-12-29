---
title: Secure design
about: The principles that change how code is written: refuse by default, one door, types that cannot be wrong, fewer rights, and rules decided by the server.
group: method
owasp: A06:2025
cwe: 657, 1188, 636, 501
checked: 2026-12
---
A check forgotten in one place out of forty is not a mistake of who wrote it: it is a design that asked people to remember it forty times.
The aim is that the wrong thing does not compile, does not start, or is refused, and that the right one is the shortest to write.

## Refuse by default, through one door
kind: safe
when: authorization, deny by default, middleware, guard, policy, allowlist, FallbackPolicy, anyRequest, before_action, skip_before_action, LoginRequiredMiddleware, no-restricted-imports
- What nobody has declared is refused: a route without a rule, a role not known, a state not foreseen, a field too many. The list is of what is allowed, never of what is forbidden.
- One door for each thing that matters: one function that loads the objects of a customer, one that sends mail, one that calls addresses from outside, one that writes files of users. The check is inside, once.
- The door is mandatory: the client of the database, `fetch`, `fs` are imported only by those modules. A rule of the linter (`no-restricted-imports`, ArchUnit, `import-linter`) keeps it so.
- The check is next to the datum, not next to the button: the same service is called tomorrow by a job, by another page, by an agent.
- An exception is visible: it has a name that can be searched for (`publicRoute`, `[AllowAnonymous]`, `asSystem(reason)`), and leaves a trace.
- The dangerous form is longer to write than the safe one: `unsafeRawHtml(…)` with a reason as a parameter, and not an option `escape: false`.

### for: javascript, typescript
```ts
export const route = (rule: Rule, handler: Handler) => ({ rule, handler }); // without a rule it does not compile
export const ordersOf = (s: Session) => ({ find: (id: OrderId) => db.order.findFirst({ where: { id, orgId: s.orgId } }) });
```

### for: python
FastAPI: `APIRouter(dependencies=[Depends(current_user)])` and a separate router for what is public. Django: the default manager filters on the tenant, the one without a filter has an ugly name (`all_tenants`); a middleware that asks for sign-in everywhere (`LoginRequiredMiddleware`, 5.1+).

### for: java, kotlin, csharp
Spring: the last rule is `anyRequest().denyAll()`. ASP.NET Core: `FallbackPolicy` with a signed-in user. In both, repositories that receive the tenant from the context of the request, and a test that refuses new classes outside the rule.

### for: go, rust, php, ruby
Go: a function `handle(rule, fn)`, the only one that writes on the mux. Rust: an extractor `CurrentUser` as a parameter, without which the handler has nothing to call. Laravel: global scopes and `Gate::before` that does not return `true` too easily. Rails: `before_action :require_user` in the base controller, and `skip_before_action` as the visible exception.

## Types that cannot be wrong
kind: safe
when: value object, newtype, branded, state machine, invariant, domain model, sealed, NewType, TryFrom, __post_init__, readonly record
- Turn the input into a precise type at the edge, once, and inside use only that: an `Email`, an `OrderId`, a `Quantity` from 1 to 100. Who receives it need not check, and cannot forget to.
- The constructor refuses; there is no way of building a value that is not good, nor of changing it afterwards.
- Clean and dirty have different types: `SafeHtml` is born only from the sanitiser, `Sql` only from the template with parameters, `VerifiedToken` only from the verification.
- States as separate types or as a closed list with the transitions written: `paid` comes only from `awaiting`. Not five booleans that together allow thirty-two states.
- Two identifiers with the same form (user, organisation) get two types: exchanging them does not compile.
- What comes in and what goes out are not the entity of the database.

### for: typescript
`type OrderId = string & { readonly __brand: 'OrderId' }`, given only by a function that checks. Remember that types disappear at run time: at the edge a schema is needed.

### for: python
`NewType('OrderId', UUID)` for the checker, `@dataclass(frozen=True)` with the check in `__post_init__`, or a pydantic model with `extra="forbid"`.

### for: java, kotlin, scala, csharp, fsharp
A `record` with the check in the constructor; `sealed` types for the states; in Kotlin `@JvmInline value class`. In C# `readonly record struct`: careful, `default` builds it without passing through the constructor.

### for: go, rust, swift
Rust: a tuple struct with a private field and `TryFrom`. Go: a type with fields that are not exported and `ParseOrderID(s) (OrderID, error)`; the zero value has to be refused by whoever uses it. Swift: a `struct` with a failable `init?`.

## Fewer rights, fewer things
kind: safe
when: least privilege, service account, retention, separation of duties, isolation, GRANT, feature flag, blast radius
- Every process with an account of its own and only the rights it uses: who reads reports does not write; who serves the pages does not change the tables; the migrations run with another account.
- What is dangerous is alone: conversion of files, code of others, headless browsers, in a process or container without network and without secrets.
- Separate who asks from who approves for money, roles, deletion, publication.
- Tokens short, for one thing, for one recipient. A stolen one must be worth little and for a short time.
- A datum not collected cannot be lost. A function not used is removed, not hidden. The same for ports, options, roles, dependencies.
- Imagine each part taken: what can be reached from there? If the answer is “everything”, a wall is missing there, not another filter in front.

## Rules that the server decides
kind: safe
when: price, discount, workflow, client side, hidden field, idempotency, quota, approval, checkout, business rule
- The client says what it wants, not how much it costs or who it is: from the request come the identifier of the product and the quantity; price, discount, owner and role are read on the server.
- For each step the server checks that the previous one was done, by reading its state: not by trusting that the page arrives from there.
- Every operation that moves something can be repeated without harm: an idempotency key with a unique constraint.
- A rule that must hold always is in the database as well: `UNIQUE`, `CHECK`, `FOREIGN KEY`, row-level security. It also holds for the script written in a hurry.
- Everything that grows has a limit from the first day: size, number, time, attempts, money.
- When the answer is not known (service down, unexpected error, expired rule) the action does not happen, and the message says to try again.
- For what is irreversible there is an interval: confirm, delay, possibility of cancelling, and a switch to stop everything.

## How to see that it holds
kind: check
- Add a route without a rule, or a query that does not pass through the door: a test, the compiler or the linter must stop it. If only the eye of the reviewer stops it, it is not a principle, it is a habit.
- Count the doors: search for the imports of the client of the database, of `fetch`, of `child_process`. More than those expected is a list of places to bring back.
- Take away a permission from each account and run the tests: if nothing fails, it was not needed.
- Switch off a service the program depends on (identity, permissions, limits): the sensitive actions must stop.
- Ask of each check: if I forget it in a new function, who notices?

## Where it goes too far
kind: not
- Layers and interfaces for a danger that this program does not have: the best design is the smallest one with the check in the right place.
- Three equal checks in three layers written by hand: they diverge. One that decides, and a second of a different nature (constraint of the database, rights of the account).
- Rewriting everything to introduce a principle. Begin with the door, bring there the functions as they are touched, and count how many are missing.
- A custom type for each string of the program: only where confusing them does harm.
