---
title: React
about: Components that render from their data, with few effects, safe server functions and a page that everybody can use.
uses: react, react-dom, @types/react, @vitejs/plugin-react, babel-plugin-react-compiler, eslint-plugin-react-hooks, .jsx, .tsx
checked: 2026-12
versions: 19.3 is the newest (September 2026), 19.2 and 19.1 still get security repairs; the compiler is 1.0 and has to be switched on. Look at react, react-dom and babel-plugin-react-compiler in package.json.
---
A component is a function that React may call at any time, more than once, and whose result it may throw away. Most faults come from
forgetting it: work done while rendering, state that repeats other state, effects used to pass values from one place to another.

## Components
kind: idiom
- Pure while rendering: no requests, no writing to variables outside, no change of props or state, no reading of `ref.current`. In development Strict Mode calls everything twice to show it.
- Never define a component inside another: at each render it is a new type, and its state and the focus are lost.
- Hooks at the top level, in the same order: not after a `return`, in an `if`, in a loop. `use()` may be in an `if`, provided that the condition does not change while it waits (19.3 warns).
- Give children as `children` or as props, rather than passing the same prop through five levels. Context for what is truly everywhere (theme, user, language).
- From 19 a function takes `ref` as a prop, without `forwardRef`; `<ThemeContext value={x}>` without `.Provider`; `propTypes` and `defaultProps` of functions are ignored: default values in the parameters.
- Types: `function Row({ order }: { order: Order })`, not `React.FC`. For what wraps an element, `ComponentProps<'button'>`.
- A component that asks for data, decides and draws is three things: move the logic to a hook `useOrders()`, which can be tested alone.

## State
kind: idiom
when: useState, useReducer, setState, useContext, createContext, zustand, redux, useSyncExternalStore, searchParams, lifting
- Do not keep in state what can be computed from props and state: `const visible = items.filter(…)` in the body. Two states that must agree will disagree one day.
- `useState(prop)` reads the prop once. To start again when it changes, give the component a `key={id}`.
- When the new value depends on the old: `setCount((c) => c + 1)`. After `setCount` the variable of this render has not changed.
- Never change in place: `setItems([...items, x])`, `setUser({ ...user, name })`. `push`, `sort` or an assignment to a field leave the page as it was.
- States that exclude each other are one: `status: 'idle' | 'sending' | 'failed'`, not three booleans.
- An expensive first value as a function: `useState(() => parse(text))`.
- Several values that change together: `useReducer`, whose function is pure and tested without React.
- Filters, page and open tab belong to the address: they survive a reload and can be sent to somebody.
- State near where it is used; data of the server in a library made for it (TanStack Query, SWR, the framework), not copied into a global store.
- An outside store is read with `useSyncExternalStore`, whose `getSnapshot` returns the same object if nothing changed, or it renders for ever.

## Effects, refs and hooks of your own
kind: concurrency
when: useEffect, useLayoutEffect, useRef, useEffectEvent, exhaustive-deps, addEventListener, setInterval, cleanup, ref.current, custom hook, subscribe
- An effect keeps something outside React in step: a connection, a listener, a widget, the title. If nothing outside is involved, it is not needed.
- Not in an effect: computing a value (do it while rendering), answering a click (do it in the handler), telling the parent (call it in the same handler), resetting state (`key`), chains of effects that set each other's state.
- Return the cleaning: `removeEventListener`, `clearInterval`, `close()`. In development it runs twice on purpose: if that breaks something, the cleaning is missing. Do not silence it with a `useRef` flag.
- All the values that are read go in the list. Do not switch off `exhaustive-deps`: move the function inside, take the object out of the component, or read the last value with `useEffectEvent` (19.2+), called only from effects.
- Objects and functions made while rendering are new each time, and in the list they make the effect run each time.
- The function given to `useEffect` is not `async`: write one inside and call it, with its own `catch`.
- `useRef` for what is not shown (an identifier of a timer, a DOM element): changing it does not render. From 19 a `ref={(el) => { …; return () => … }}` may return its cleaning.
- `useLayoutEffect` only to measure before the paint.
- A hook of your own begins with `use`, calls other hooks, and shares logic, not state.

## Data, waiting and errors
kind: errors
when: fetch(, useQuery, Suspense, ErrorBoundary, use(, useTransition, startTransition, useDeferredValue, isLoading, lazy(, componentDidCatch, onUncaughtError
- `useEffect` with `fetch` makes chains of requests, loses the cache, and shows late answers. Use the loader of the framework or a library; if you must, cancel in the cleaning:

```jsx
useEffect(() => {
  const c = new AbortController();
  load(id, c.signal).then(setOrder).catch((e) => { if (e.name !== 'AbortError') setError(e); });
  return () => c.abort();
}, [id]);
```

- Waiting, error with “try again”, empty and full: four views, all written.
- `use(promise)` needs a promise that stays the same between renders (from a cache, or from the server): one made while rendering starts again for ever.
- `<Suspense>` around the part that can come later, not around the page; the fallback takes the same room.
- An error boundary around each independent part. It catches errors of rendering and effects, not those of handlers, timers and promises: those need `try/catch` and a message, unless they run in a transition.
- `startTransition` or `useTransition` for updates that may wait, so that what is on screen stays. State of a text field is not updated in a transition.
- `lazy()` at the level of the module, for routes and heavy parts. After a new release the old file is gone: the boundary offers to reload.

## Server components and server functions
kind: web
when: 'use client', 'use server', "use client", "use server", RSC, server-only, useActionState, cache(, hydration, hydrateRoot, renderToPipeableStream, browser()
- With a framework that has them, components are of the server unless a file above says `'use client'`: they read the database directly, may be `async`, and have no state, effects or handlers.
- `'use client'` marks a border: all that the file imports goes to the browser. Put it low, on the button and not on the page; server components can still be passed in as `children`.
- What crosses the border as a prop is written in the page: pass the three fields that are shown, not the whole row of the user. Functions do not cross, unless they are server functions.
- `import 'server-only'` in modules with secrets or queries, so that a wrong import stops the build.
- `'use server'` makes public addresses, not “code of the server”: whoever knows the address calls them with any argument. In each one: who it is, whether it may, check of the arguments with a schema. Do not write it at the top of a file of internal helpers.
- The first render in the browser must equal that of the server: no `Date.now()`, `Math.random()`, `window`, `localStorage` or format of the local zone. For browser-only parts `use(browser())` from `react-dom` inside a `<Suspense>` (19.3+), before that an effect.
- `suppressHydrationWarning` only for a single text known to differ, such as an hour.

## Speed and the compiler
kind: performance
when: useMemo, useCallback, memo(, React.memo, react-compiler, 'use memo', 'use no memo', profiler, virtual, useDeferredValue, bundle
- See first whether the compiler is on (`babel-plugin-react-compiler`, `reactCompiler: true`). With it, `useMemo`, `useCallback` and `memo` in new code are nearly always superfluous. It skips components that break the rules of hooks or change values in place: the linter says which.
- Without it, `memo` helps only if all the props stay the same: one object or function written in place cancels it.
- Do not remove the existing ones only because the compiler is there: an effect may depend on that identity.
- Measure with the Profiler of the React tools, in a production build.
- Usual cures, in this order: move the state down to who uses it, pass the slow part as `children`, split a context that changes often from one that does not, virtual lists over some hundred rows.
- `useDeferredValue(text)` for a slow list that follows a text field, with the list in `memo` (or the compiler).
- Weight: `lazy` on routes, imports of single functions, no library of dates or icons imported whole.

## Lists, keys and other traps
kind: pitfalls
- `key` is the identifier of the thing. The index moves state and focus to another row when one is added or removed; `Math.random()` rebuilds everything each time.
- `{count && <X />}` shows `0`: `count > 0 && …`.
- `onClick={save()}` calls it while rendering: `onClick={() => save(id)}`.
- A `<Fragment key={id}>` when there are several elements for each row: the short form takes no `key`.
- A handler sees the values of its render: in a `setTimeout` or a socket the state is old. Functional update, or a ref.
- `value` without `onChange` makes a field that cannot be written in; `value={undefined}` that later has a text goes from uncontrolled to controlled: start with `''`.
- `setState` while rendering without a condition never ends.
- An object as value of a context, made at each render, updates all who read it (without the compiler).
- Two copies of `react` in `node_modules`: “Invalid hook call”. One version, `peerDependencies` in libraries.

## Forms
kind: web
when: <form, onSubmit, onChange, useFormStatus, useActionState, useOptimistic, formAction, FormData, react-hook-form, defaultValue, checked
- `<form action={fn}>` (19+) receives the `FormData`, runs in a transition and then empties the uncontrolled fields, also when your function returns a message of error. Return the typed values with the message, and put them back: `defaultValue={state.email}`.
- `const [state, submit, pending] = useActionState(fn, initial)`: `fn` receives the previous state first, then the `FormData`.
- `useFormStatus()` works in a component inside the form, not in the one that draws it.
- `useOptimistic` returns by itself to the true value when the action ends: show the error too.
- Uncontrolled fields are enough for most forms; controlled ones where each letter changes something else.
- With `onSubmit`: `event.preventDefault()`, a `type="button"` on the other buttons, no second sending while the first is under way.
- Checks in the browser are a courtesy: the same schema (zod, valibot) is applied on the server.

## Accessibility
kind: web
when: onClick, role=, aria-, tabIndex, <button, <label, htmlFor, useId, modal, dialog, focus(, alt=, jsx-a11y, toast
- `<button type="button" onClick>`, never `<div onClick>`; `<a href>`, or the `Link` of the router, to go somewhere.
- `<label htmlFor={id}>` with `useId()`; error texts tied with `aria-describedby`, `aria-invalid` on the field.
- A button with an icon only has an `aria-label`.
- Windows: `<dialog>` with `showModal()`, or a library that has solved focus and keyboard (Radix, React Aria, Headless UI), not a new one of your own.
- When the view changes without a page load, move the focus to the title, or announce it; when a row is deleted, put the focus in a sensible place.
- Messages that appear by themselves in a region with `role="status"` already in the page.
- `eslint-plugin-jsx-a11y` for what can be read in the code, `axe` in the tests, and the Tab key by hand.

## Tests
kind: testing
when: @testing-library/react, render(, screen, userEvent, fireEvent, act(, waitFor, renderHook, jest-dom, vitest, jsdom, msw
- Search as the user does: `getByRole('button', { name: /save/i })`, `getByLabelText`; `getByTestId` last. If the role is not found, often it is the component that is wrong.
- `const user = userEvent.setup(); await user.click(…)`: `fireEvent` skips focus and the other events.
- What appears later: `await screen.findByText(…)`. What must not be there: `queryBy…` with `not.toBeInTheDocument()`.
- In `waitFor` only the check, never the action.
- “not wrapped in act” means that something changed after the end of the test: wait for what is seen, do not add `act`.
- Answer the requests with `msw`; do not replace your own hooks. A new `QueryClient` for each test, with `retry: false`.
- Async server components are not rendered by Testing Library: test the functions they call, and the page in Playwright.
- Large snapshots are approved without reading: check two texts and a role.

## Security
kind: security
when: dangerouslySetInnerHTML, href=, src=, 'use server', innerHTML, DOMPurify, markdown, eval, localStorage, token, VITE_, react-server-dom
- Text between braces is escaped. Not escaped: `dangerouslySetInnerHTML` (only after DOMPurify, or a Markdown reader without raw HTML), and what is written in `ref.current.innerHTML`.
- `href={url}` with `javascript:`: React 19 replaces it with an error, earlier versions only warn. Check the protocol anyway, also for `<iframe src>`.
- `{...props}` with an object from outside can bring `dangerouslySetInnerHTML`: pass names, not a spread.
- State written in the page by the server: `JSON.stringify(x).replace(/</g, '\\u003c')`.
- Server components: remote execution without sign-in, December 2025 (`react-server-dom-*` 19.0.0 to 19.2.0), and other faults up to October 2026. At least 19.3.1, 19.2.9 or 19.1.10, and the matching release of the framework.
- Hiding a button is not a permission: the server decides.
- Session in an `httpOnly` cookie, not in `localStorage`; what the bundler puts in the page (`VITE_`, `NEXT_PUBLIC_`) is public.
