---
title: Svelte
about: Svelte 5 with runes, and SvelteKit - state that stays reactive, few effects, and server data that does not leak to the page or to others.
language: svelte
checked: 2026-12
versions: Svelte 5 (5.63 in December 2026); SvelteKit 3 since October 2026, 2 is still common. Look in package.json, and see whether a file uses runes ($state) or the form of Svelte 4 (export let, $:).
---
The compiler turns runes into signals: what was read is remembered while the program runs, not guessed from the text. Models still
write a lot of Svelte 4; in a file with runes `export let`, `$:` and `createEventDispatcher` are an error or a leftover.

## Runes
kind: idiom
- `let count = $state(0)`; `const double = $derived(count * 2)`; with more lines `$derived.by(() => { … })`. Props: `let { id, size = 10, onsave, ...rest } = $props()`.
- One file, one style: the first rune puts the whole component in runes mode, where `export let` and `$:` do not compile.
- `$derived` for everything that can be computed. It can also be assigned for a moment (5.25+), for an optimistic value: it is computed again when what it depends on changes.
- Events are properties: `onclick={save}`, not `on:click`; `preventDefault` is called in the handler. A component receives `onsave` as a prop instead of dispatching.
- `{#snippet row(item)}…{/snippet}` with `{@render row(x)}` in place of slots; the content between the tags is the prop `children`: `{@render children?.()}`.
- Shared logic goes in `.svelte.js` or `.svelte.ts`: runes work only there and in components.
- `bind:` only where the child was made for it, with `let { value = $bindable() } = $props()`.
- Types: `let { id }: { id: string } = $props()` with `<script lang="ts">`; check with `svelte-check`, the build checks nothing.

## State that stays reactive
kind: types
when: $state, $state.raw, $state.snapshot, $derived, $props, class, Map, Set, setContext, getContext, writable, readable, .svelte.js, .svelte.ts
- Objects and arrays in `$state` become proxies, deep: `items.push(x)` works. Destructured values are copies: `const { name } = user` stops following. Instances of classes are not proxied.
- `Map`, `Set`, `Date` and `URL` are not reactive by themselves: `SvelteMap`, `SvelteSet`, `SvelteDate`, `SvelteURL` from `svelte/reactivity`.
- An exported `let count = $state(0)` that is assigned again does not compile, because the importer would get a copy. Export an object, `export const counter = $state({ value: 0 })`, or functions and getters.
- In a class: `value = $state(0)` as a field, `double = $derived(this.value * 2)`. Methods used as handlers are arrow functions, or `this` is the button.
- Passing `count` to a function passes the number of that moment: pass `() => count`.
- `$state.raw` for large data replaced as a whole; `$state.snapshot(obj)` for `structuredClone`, logs and libraries.
- `getContext` and `setContext` only while the component starts; `createContext()` (5.40+) gives the typed pair. Put in it an object or getters, not the bare value.
- A prop is not to be changed: an object received may be, but Svelte warns (`ownership_invalid_mutation`). Call a function of the parent.

## Effects and clean-up
kind: concurrency
when: $effect, onMount, onDestroy, $effect.pre, untrack, setInterval, addEventListener, fetch, tick, use:, {@attach, svelte:window
- `$effect` is for what is outside Svelte: canvas, a chart, a title, a timer. Not for keeping one state in step with another: that is `$derived`, or the handler that made the change.
- What it returns is called before the next run and at the end: `$effect(() => { const t = setInterval(tick, 1000); return () => clearInterval(t); })`.
- It follows what is read synchronously: values read after an `await` or in a `setTimeout` do not count. Read them first.
- Reading and writing the same state inside runs for ever (`effect_update_depth_exceeded`): `untrack(() => …)`, or think again.
- An `$effect` cannot be `async`. In a request made there, cancel the previous with an `AbortController` in the returned function.
- It does not run on the server. For data of the page, `load` or a remote function, not `$effect` with `fetch`.
- Listeners on window and document with `<svelte:window onkeydown={…} />`: they remove themselves.
- For an element, `{@attach fn}` (5.29+) in place of `use:action`: it runs again when what it reads changes.

## Errors and waiting
kind: errors
when: {#await, svelte:boundary, error(, handleError, +error.svelte, fail(, redirect(, try, catch, isHttpError, pending
- `<svelte:boundary onerror={report}>` with a snippet `failed(error, reset)` contains the errors of render and effects. Those in handlers and in `setTimeout` do not get there: `try/catch`.
- In SvelteKit `error(404, 'Not found')` is for what is expected and is shown by the nearest `+error.svelte`. What is unexpected goes through `handleError`: log it there, and return a message without details.
- `redirect()` and `error()` throw: do not call them inside a `try` whose `catch` swallows everything.
- `fail(400, { email, missing: true })` from an action returns the form with its message, and never the password that was typed.
- `await` directly in components and in `$derived` is behind `compilerOptions.experimental.async`: use it only if the project already has it on.

## SvelteKit: load, forms and the server
kind: web
when: load, +page.server, +page.ts, +layout, +server, actions, use:enhance, $env, $lib, hooks.server, event.locals, $app/state, cookies
- `+page.server.ts` for secrets, database and cookies; `+page.ts` runs on the server and in the browser: nothing private in it. What `load` returns ends in the page: choose the fields.
- Use the `fetch` that `load` receives: it carries the cookies and is not repeated at hydration.
- Promises that do not depend on each other: `Promise.all`. `await parent()` goes last, or it makes a queue.
- Changes go through form actions with `<form method="POST" use:enhance>`: they work without JavaScript, and `load` runs again.
- `depends('app:orders')` and `invalidate('app:orders')` to load one thing again.
- `load` of a layout does not run at every navigation: a check on access written only there is skipped. Check in `hooks.server.ts` and in each `load`, action and `+server`.
- `page` from `$app/state`, without `$`; `$app/stores` is gone in Kit 3.
- `$env/static/private` (`$app/env/private` in Kit 3) and files with `server` in the name cannot be imported by the page: put there what must not leave the server.

## Security
kind: security
when: {@html, innerHTML, cookies.set, checkOrigin, trustedOrigins, $env, PUBLIC_, event.locals, formData, href=, writable(, export const
- `{@html}` does not escape: only on text cleaned with a sanitizer. `href={url}` accepts `javascript:`: check the protocol.
- State at the level of a module is one for all visitors on the server: a store or a `$state` exported with the user in it shows it to others. Use `event.locals`, `load` and context.
- Actions and `+server` are public addresses: in each, who it is (`locals.user`), whether it may, and the shape of `formData` with a schema.
- Do not switch off the check of the origin of forms (`csrf.checkOrigin: false`); in Kit 3 the exceptions are listed in `csrf.trustedOrigins`.
- `cookies.set` is `httpOnly` and `secure` by default: leave it so. In Kit 2 `path` is required.
- Variables that begin with `PUBLIC_` are in the page.

## Tests
kind: testing
when: vitest, @testing-library/svelte, vitest-browser-svelte, flushSync, mount(, playwright, render(
- Logic in `.svelte.ts` is tested without a component; the test file too is named `x.svelte.test.ts` if it uses runes, with `$effect.root` for effects and `flushSync()` to run them.
- Components with `@testing-library/svelte` or `vitest-browser-svelte`: by role and text. In Vitest `resolve.conditions: ['browser']`, otherwise the server version is loaded and `mount` fails.
- A `load` and an action are functions: call them with a small fake `event`; `redirect` and `error` are tested as exceptions.

## Where people go wrong
kind: pitfalls
- `{#each items as item (item.id)}`: without the key the state of a row passes to another.
- `console.log(state)` shows a proxy: `$inspect(state)`, which disappears in production.
- `window` or `localStorage` while the component starts: it breaks on the server. In `onMount`, or behind `browser` from `$app/environment` (`$app/env` in Kit 3).
- Styles are of the component: for the content of `{@html}` or of a child, `:global(.x)` inside a selector of your own.

## Versions
kind: versions
when: export let, on:click, createEventDispatcher, <slot, $$props, $app/stores, svelte.config.js, upgrade, sv migrate, beforeUpdate, new Component
- 4 to 5: `npx sv migrate svelte-5` does most; look at what it leaves as `run()` from `svelte/legacy`. `new App({ target })` becomes `mount(App, { target })`.
- The old form still compiles in 5: convert a file when you work on it, whole.
- Kit 2 to 3: `npx sv migrate sveltekit-3`. Node 22.17, Svelte 5.57, Vite 8, TypeScript 6; the options move from `svelte.config.js` to the plugin in `vite.config.js`; `$lib` becomes `#lib`; `base` and `resolveRoute` become `resolve()`; matchers go to `src/params.ts`.
- Remote functions (`query`, `form`, `command` in `*.remote.ts`) are still experimental in Kit 3.
