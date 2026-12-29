---
title: TypeScript
about: Types that say the truth about the program, checked where data comes in, and a compiler set up so that it can find faults.
language: typescript
checked: 2026-12
versions: 7.1 is the newest (December 2026), 7.0 is the first compiler in Go; 6.0 is still needed by tools that use the old compiler API. Look at typescript in package.json and at tsconfig.json.
---
Types are checked before the program runs and then removed: nothing is checked while it runs. A type is a claim of the programmer,
and the faults are where the claim is false: at the border with data from outside, after `as`, after `any`, and in lists read out of bounds.

## How TypeScript is written today
kind: idiom
- Let the compiler infer local variables; write the types of parameters and of the results of exported functions, so that an error is reported where it is made.
- `interface` for objects others extend, `type` for unions and for computed types. Follow what the project does; mixing them is not a fault.
- A union of words instead of `enum`: `type State = 'open' | 'paid'`. When the values are needed at run time: `const STATES = ['open', 'paid'] as const; type State = (typeof STATES)[number]`.
- `const enum`, `namespace`, parameter properties (`constructor(private x)`) and `import x = require()` produce code: Node cannot run them by removing types. Avoid them in new code (`erasableSyntaxOnly`, 5.8+, forbids them).
- `import type { X }` for what is only a type.
- `readonly` fields and `readonly T[]` parameters for what a function must not change.
- Avoid as types: `Function`, `Object`, `String`, and `{}`, which accepts everything except `null` and `undefined`. For a dictionary `Record<string, X>`.

## Narrowing
kind: types
when: typeof, instanceof, asserts, null, undefined, filter(, type guard, strictNullChecks, Object is possibly
- Narrow with real checks: `typeof`, `instanceof`, `Array.isArray`, `'key' in x`, `x === null`, or a comparison of the discriminating field.
- `if (value)` also excludes `0`, `''` and `false`: for absence write `value !== undefined` or `value != null`.
- A narrowing of a `let` that is assigned again is lost inside a callback; one of `obj.prop` survives a call that may have changed it. In both cases copy the value to a `const`.
- `xs.filter((x) => x !== undefined)` gives the narrow type from 5.5. `filter(Boolean)` does not: use an explicit comparison.
- A guard `(x: unknown): x is User` is believed without proof: if its body checks only one field, the type lies. Check all the fields that will be used, or derive the guard from a schema.
- `function assertUser(x: unknown): asserts x is User` must throw when it is false; called through a variable, the variable needs an explicit type.
- `x!` says “trust me”: replace it with a check that throws an error with a name, or with a type in which the value is always there.

## any, unknown and assertions
kind: types
when: any, unknown, as any, as unknown as, @ts-ignore, @ts-expect-error, noImplicitAny, no-explicit-any
- `any` switches the checker off for everything it touches, results included. In place of it: `unknown` and a check, a generic, or the true type.
- Where `any` comes in unseen: `JSON.parse`, `response.json()`, `catch` without `useUnknownInCatchVariables`, packages without types, `Object.values` of an `any`. Give the result a type `unknown` at once.
- `as X` is not a conversion: `'5' as unknown as number` is still text. It is right when you know more than the compiler (a DOM element just queried, a branded value just checked) and it is written once, next to the check.
- `{} as Config` hides every missing field: build the whole object, or use `Partial<Config>` until it is complete.
- `@ts-expect-error` with a reason, never `@ts-ignore`: the first tells you when it is no longer needed.
- When repairing an error of types, do not silence it with `any`, `as` or `!`: find which of the two sides is wrong.

## Discriminated unions
kind: types
when: kind:, type:, switch, never, union, assertNever, Extract, Exclude, discriminated
- States that exclude each other are a union, not a handful of optional fields: with `{ loading?, data?, error? }` impossible combinations are allowed.

```ts
type Load<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'failed'; error: Error };

function text(l: Load<string>): string {
  switch (l.state) {
    case 'loading': return '…';
    case 'ready': return l.data;
    case 'failed': return l.error.message;
    default: { const missing: never = l; throw new Error(`unknown state ${JSON.stringify(missing)}`); }
  }
}
```

- The assignment to `never` makes the compiler report every `switch` left behind when a case is added. The rule `switch-exhaustiveness-check` does the same.
- `Omit` and `Pick` on a union melt it into one object: distribute, `type OmitEach<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never`.
- A newer server may send a case that the type does not know: keep the `default` branch also when the compiler says that it is unreachable.
- Excess fields are reported only on literals written on the spot: an object that passes through a variable may bring more than the type says.

## Generics and computed types
kind: types
when: <T, extends, infer, keyof, ReturnType, Parameters, Record<, Partial<, Pick<, Omit<, satisfies, as const, NoInfer
- A type parameter has to link two things, a parameter and the result, or two parameters. If it appears once, it is not needed: `f<T>(x: T): void` is `f(x: unknown)`.
- `get<T>(url): Promise<T>` is an assertion in disguise: the caller chooses the type and nobody checks. Pass a schema, and derive `T` from it.
- Constrain what you use: `<K extends keyof T>(o: T, k: K): T[K]`.
- `satisfies` checks a value without widening it: `const routes = { home: '/' } satisfies Record<string, string>` keeps the key `home`; with `: Record<string, string>` any key would be accepted.
- `as const` keeps literals and makes the value read-only; together, `[…] as const satisfies readonly Route[]`.
- `NoInfer<T>` (5.4+) stops a parameter, such as a default value, from deciding the type.
- Derive instead of repeating: `Pick<User, 'id' | 'name'>`, `Awaited<ReturnType<typeof load>>`, `(typeof X)[keyof typeof X]`.
- Identifiers that must not be confused: `type UserId = string & { readonly __brand: 'UserId' }`, made by one function that checks.

## Where the types lie: data from outside
kind: data
when: JSON.parse, response.json, fetch(, zod, valibot, ajv, process.env, req.body, localStorage, searchParams, z.infer, parse(, safeParse
- Request bodies, answers of services, environment variables, files, `localStorage`, messages of queues, rows of raw queries: the type written in the code is a hope. Check them with a schema at the point where they come in, and use the derived type from there on.

```ts
const Order = z.object({ id: z.string(), cents: z.number().int(), note: z.string().optional() });
type Order = z.infer<typeof Order>;
const order = Order.parse(await response.json());      // throws here, not three screens later
```

- One source of truth: the type comes from the schema (`z.infer`, or `z.output` and `z.input` when they differ), or both from OpenAPI or GraphQL by generation. Two written by hand drift apart.
- A schema by default drops unknown fields (`z.object`) or refuses them (`z.strictObject`, zod 4): for updates sent by a client, refuse.
- `safeParse` where a bad input is normal, `parse` where it is a fault. Report the field, not the whole value.
- Dates arrive as text: `createdAt: Date` in the type of an answer is false until somebody converts it. In zod 4, `z.iso.datetime()`.
- `z.coerce.boolean()` turns `'false'` into `true`; `z.coerce.number()` turns `''` into `0`.

## Errors and promises
kind: errors
when: try, catch, throw, Promise, async, await, Result, unknown, instanceof Error, floating, neverthrow
- What is caught is `unknown` with `strict`: `const message = e instanceof Error ? e.message : String(e)`.
- The signature does not say what a function throws. For failures that the caller must handle (not found, payment refused), return a union `{ ok: true; value: T } | { ok: false; reason: 'refused' | 'expired' }`; throw for faults.
- Switch on `no-floating-promises` and `no-misused-promises`: the compiler alone does not report a promise nobody awaits, nor `users.filter(async (u) => …)`, which keeps them all.
- A function typed `() => void` accepts an async one, and its errors are lost: event handlers, `forEach`, `setInterval`.

## tsconfig
kind: tooling
when: tsconfig, compilerOptions, strict, moduleResolution, noUncheckedIndexedAccess, exactOptionalPropertyTypes, skipLibCheck, paths, baseUrl, verbatimModuleSyntax, types
- `strict` is the default from 6.0; before, it has to be written. Never switch off one of its parts to make an error go away.
- Not in `strict` and worth it: `noUncheckedIndexedAccess` (`xs[0]` may be `undefined`), `noImplicitOverride`, `noFallthroughCasesInSwitch`; `exactOptionalPropertyTypes` in new projects.
- Bundled application: `module: esnext`, `moduleResolution: bundler`, `noEmit`. Code run by Node or published: `module: nodenext`, with the extensions in imports.
- `verbatimModuleSyntax` keeps the imports as written, so that types imported without `type` are an error and not a surprise at run time.
- From 6.0 `types` is empty: without `"types": ["node"]` names such as `process` and `Buffer` are not found.
- `paths` changes only what the compiler sees: Node, the bundler and the test runner need the same alias. `"imports"` in `package.json` (`#lib/*`) is understood by all.

## Running and checking
kind: tooling
when: tsc, ts-node, tsx, esbuild, swc, --noEmit, strip-types, typescript-eslint, vue-tsc, isolatedModules, incremental, vite
- Vite, esbuild, swc, Babel, Node and `tsx` remove the types and check nothing: `tsc --noEmit` has to be a step of its own in CI, and of the tests.
- Node runs `.ts` files directly (22.18+, 24+) if the syntax can be erased, with imports that name the `.ts` file (`allowImportingTsExtensions`, or `rewriteRelativeImportExtensions` to compile them). It ignores `paths` and does not enter `node_modules`.
- typescript-eslint and other tools read the program through the old compiler API, which 7 does not have. They need 6.0 installed as `typescript`, with the new compiler beside it under another name (npm alias), or `@typescript/typescript6` for the old one. Check the `peerDependencies` of the tool before raising the version.

## Declaration files and libraries
kind: tooling
when: .d.ts, declare module, declare global, @types, exports, declaration, module augmentation, tsup, attw
- A package without types: look for `@types/name`; otherwise write a `.d.ts` with what is used, not `declare module 'x'` alone, which makes everything `any`.
- A `.d.ts` is believed, not checked against the code: generate it from the source (`declaration: true`), never by hand beside a `.ts`.
- `declare global { … }` works only in a file that is a module: add `export {}`. The same for adding fields to `Express.Request` or to a module.
- In `"exports"`, `types` goes first in every condition; a package with ESM and CommonJS needs `.d.mts` and `.d.cts`. Check with `attw --pack` (Are The Types Wrong).
- Types that appear in your public API belong to `dependencies` or `peerDependencies`, `@types/…` included.
- Widening a parameter or adding an optional field is compatible; narrowing a parameter, or adding a member to a returned union, breaks who uses it.

## Tests
kind: testing
when: expectTypeOf, assertType, ts-jest, vitest, jest, mock, vi.mocked, tsd, as unknown as, @ts-expect-error, satisfies
- The runner does not check types: add `tsc --noEmit` on the test files too, or a fake that no longer matches the real object passes.
- Fakes: `const repo = { find: vi.fn<OrderRepo['find']>() } satisfies Pick<OrderRepo, 'find'>`, not `{} as any`. For a mocked module `vi.mocked(fn)` or `jest.mocked(fn)`.
- Types that are part of the product deserve a test: `expectTypeOf(f).returns.toEqualTypeOf<string>()` with `vitest --typecheck`, or `// @ts-expect-error` on the line that must not compile.
- Test also the values that the types forbid but the world sends: `null`, a missing field, a word outside the union.

## Security in TypeScript
kind: security
when: req.body, req.query, as any, Object.assign, JSON.parse, zod, password, isAdmin, role, sql, innerHTML
- A type is no protection: `req.body as CreateUser` lets every field through, `isAdmin` included. Check with a schema that refuses or drops unknown fields.
- `req.query.id` typed `string` can be a list or an object at run time: that is how operators reach a query and checks on length are avoided.
- An object typed with fewer fields still contains them all: `const pub: PublicUser = user; res.json(pub)` sends the hash of the password. Build the answer field by field, or with the schema of the output.
- `private` is only for the compiler, and disappears; `#field` is private also at run time.
- `Record<string, X>` filled with keys from outside: `__proto__` and `constructor` are keys too. Use a `Map`.

## Where people go wrong
kind: pitfalls
- `xs[i]` and `record[key]` have the type of the element even when nothing is there, unless `noUncheckedIndexedAccess` is on.
- `Object.keys(o)` gives `string[]`, on purpose: the object may have more keys than its type. Do not force it with `as` on data from outside.
- `f(x?: string)` and `f(x: string | undefined)` differ: the second must be passed.
- Methods written `save(x: Dog): void` accept a function that wants less than any `Animal`; written as a property, `save: (x: Dog) => void`, they are checked strictly.
- A field added to a class without a value and with `!` is `undefined` until somebody sets it.
- `Object.values` of a numeric `enum` gives names and numbers together.

## What changed between versions
kind: versions
when: typescript, ignoreDeprecations, baseUrl, moduleResolution, target, esModuleInterop, outFile, downlevelIteration, upgrade, tsc6
- 6.0 (March 2026): `strict` true, `module` esnext, `target` es2025, `types` empty, `rootDir` the folder of `tsconfig.json`, `noUncheckedSideEffectImports` true. `esModuleInterop` cannot be false.
- Deprecated in 6.0 and an error in 7.0: `target: es5`, `downlevelIteration`, `moduleResolution: node` or `classic`, `module` amd, umd, systemjs or none, `baseUrl`, `outFile`, `module Foo {}` for a namespace, `assert` on imports. `"ignoreDeprecations": "6.0"` silences them only in 6.
- `baseUrl` with `paths`: remove it and write the paths relative to `tsconfig.json`, `"@/*": ["./src/*"]`.
- 7.0 (July 2026): the compiler in Go, many times faster, the same language. JavaScript with JSDoc is checked more strictly: no `@enum`, no Closure function types, `typeof` to use a value as a type. No API for programs.
- 7.1 (December 2026): a new API, different from the old one, under `typescript/sync` and `typescript/async`; `target: es2026`.
- To upgrade: first 6.0 with no `ignoreDeprecations`, then 7, with the tools that need the old API kept on 6. Write in `tsconfig.json` the values you rely on instead of the defaults.
