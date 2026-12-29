---
title: Vue
about: Vue 3 components whose reactivity is not lost on the way, that clean up after themselves and do not run markup sent by others.
language: vue
checked: 2026-12
versions: 3.5 is the stable line (3.6, with Vapor mode, is a release candidate in December 2026). Vue 2 is out of support since the end of 2023. Vue Router 5, Pinia 4, Nuxt 4.
---
Vue follows which reactive value each piece of the page has read. Its peculiar faults come from there: a value taken out of its
reactive container is a plain copy, and nothing on the screen says that it stopped changing.

## How Vue is written today
kind: idiom
- `<script setup lang="ts">` with the Composition API. In a file with the Options API stay with it: do not mix the two in one component.
- `const props = defineProps<{ id: string; size?: number }>()`. From 3.5 `const { id, size = 10 } = defineProps<…>()` stays reactive; before, a destructured prop is a copy, and defaults need `withDefaults`.
- `const model = defineModel<string>()` (3.4+) in place of `modelValue` with `update:modelValue`.
- `defineEmits<{ save: [order: Order] }>()`: an event that is not declared also lands on the root element as a native listener.
- `useTemplateRef('name')` (3.5+) for an element of the template; before, a `ref(null)` with the same name.
- Logic used by two components goes into a composable `useX()`, called at the top of `setup` and not after an `await`, in a callback or in an `if`.
- Computed values are `computed`, not a `ref` kept up to date by a `watch`.

## Reactivity
kind: types
when: ref(, reactive(, toRefs, toRef, computed(, shallowRef, markRaw, toRaw, storeToRefs, .value, unref, readonly(
- `ref` by default. `reactive` only holds objects, cannot be assigned again (`state = other` breaks the link), and loses the link when it is destructured: `toRefs(state)`.
- From a Pinia store: `const { user } = storeToRefs(store)` for state and getters; actions can be taken directly.
- Passing `props.id` or `count.value` to a function hands over a number, once. A composable that must follow it takes a getter, `useOrder(() => props.id)`, and reads it with `toValue()` (3.3+).
- In the template a `ref` at the top level needs no `.value`; inside an array or a `Map` it does.
- `computed` only computes: no requests, no assignments, no `sort()` on the original list (`toSorted`, or a copy).
- A proxy is not the object: `reactive(x) !== x`, and `structuredClone` or `postMessage` refuse it: `toRaw` first.
- Instances of libraries (maps, charts, editors) and large lists that are replaced as a whole: `shallowRef`, or `markRaw`. Deep proxies slow them down and break classes with private fields.

## Watching and effects
kind: concurrency
when: watch(, watchEffect, immediate, deep, flush, nextTick, onWatcherCleanup, async, fetch, debounce
- `watch(() => props.id, …)`: with `watch(props.id, …)` it receives a value and never runs.
- The request of the previous value may arrive last. Cancel it:

```ts
watch(() => props.id, async (id, _old, onCleanup) => {
  const c = new AbortController();
  onCleanup(() => c.abort());
  order.value = await load(id, c.signal);
}, { immediate: true });
```

- `watchEffect` follows only what is read before the first `await`.
- `deep: true` walks the whole object at each change: watch the field, or give a depth (`deep: 1`, 3.5+).
- The page is updated after the current code: read the DOM after `await nextTick()`, or in a watcher with `flush: 'post'`.
- A watcher that changes what it watches runs again: a `computed`, or a writable one, is nearly always what was meant.
- Watchers and hooks created after an `await` in `setup` are not tied to the component and are never removed. In `<script setup>` the compiler repairs top-level `await`; in an ordinary function it does not.

## Templates
kind: web
when: v-for, v-if, :key, v-model, v-bind, slot, KeepAlive, Transition, Teleport, <template, $attrs, v-memo
- `:key` is the identifier of the thing, not the index: with the index, the state of a field moves to another row when one is removed or sorted.
- `v-if` and `v-for` on the same element: `v-if` is evaluated first and does not see the variable. Filter in a `computed`, or put a `<template v-for>` around.
- Attributes not declared as props go to the root element; with several roots choose with `v-bind="$attrs"` and `defineOptions({ inheritAttrs: false })`.
- `useId()` (3.5+) for `for`/`id` and `aria-describedby`: the same on server and browser.
- `scoped` styles reach the root of a child and not its inside: `:deep(.x)`. Markup in a slot belongs to the parent.

## Clean up, errors and async components
kind: errors
when: onMounted, onUnmounted, addEventListener, setInterval, errorHandler, Suspense, defineAsyncComponent, try, catch, IntersectionObserver
- What `onMounted` opens, `onUnmounted` closes: listeners on `window`, timers, observers, sockets, instances of charts. Under `<KeepAlive>` use `onActivated` and `onDeactivated` too.
- `app.config.errorHandler` collects errors of renders, hooks, watchers and handlers, async ones when their promise is returned. What fails in a `setTimeout` or in a promise left alone does not get there.
- Every request has three outcomes in the template: waiting, failed with a way to try again, empty. A `ref` for each, or a library such as TanStack Query.
- `defineAsyncComponent({ loader, errorComponent, timeout })`: after a new release the old piece is no longer on the server, and the load fails. Offer to reload the page.
- `<Suspense>` is still marked experimental: do not build a new architecture on it.

## Speed
kind: performance
when: v-for, v-memo, v-once, shallowRef, virtual, KeepAlive, () => import(
- Give children stable props: `:active="id === activeId"`, not `:active-id="activeId"`, which updates every row.
- Lists over some hundred rows: a virtual list (`vue-virtual-scroller`, TanStack Virtual) or pages.
- Routes loaded when needed: `component: () => import('./Orders.vue')`.

## Tests
kind: testing
when: mount(, shallowMount, @vue/test-utils, flushPromises, wrapper, vitest, createTestingPinia, @testing-library/vue, nextTick
- Look at what the user sees: text, role, events emitted. Not `wrapper.vm.something`.
- After an action `await wrapper.find('button').trigger('click')`; after requests `await flushPromises()`. Without `await` one checks the page of before.
- `global: { plugins: [router, createTestingPinia({ createSpy: vi.fn })] }`; actions are replaced unless `stubActions: false`.
- `shallowMount` replaces all children: it hides broken props and slots. Prefer `mount` and stub only the heavy ones.

## Security
kind: security
when: v-html, innerHTML, :href, :src, compile(, template:, createSSRApp, useState, import.meta.env, VITE_, runtimeConfig, domProps
- `{{ }}` and `:attr` escape. `v-html` does not: only on text cleaned with DOMPurify, and never on a value of a user as it is.
- `:href="user.site"` accepts `javascript:`: check the protocol. The same for `:src` of an `<iframe>` and for `<component :is>` with a name from outside.
- A template is code: never one that contains text of a user, neither in `template:` nor by mounting Vue on HTML made by a server with such text inside.
- `VITE_…` and `runtimeConfig.public` end in the browser: no keys there.
- A guard of the router hides a page, it does not protect the data: the server checks each request.
- On the server a `ref` or a store at the level of the module is shared among all visitors: make app, router and Pinia for each request; in Nuxt `useState`.
- State written in the page for hydration goes through `devalue` or an escaping serializer, not `JSON.stringify` inside a `<script>`.

## Where people go wrong
kind: pitfalls
- `const { user } = useStore()` or `const { a } = reactive(…)`: a copy that never changes.
- `ref` in a condition without `.value`: `if (open)` is always true.
- Changing a prop, or an object received as prop: the parent does not know. Emit, or copy to a local `ref`.
- `Date.now()`, `Math.random()`, `window` or `localStorage` during the render: different on server and browser. Read them in `onMounted`, or in `<ClientOnly>`.
- Default objects of props with `withDefaults` need a function, `() => []`; with the destructuring of 3.5 they do not.

## Versions
kind: versions
when: Vue.set, $listeners, filters, mixins, beforeDestroy, vue-demi, createApp, vuex, vue-cli, @vue/compat, upgrade, defineProps
- 2 to 3: `new Vue` becomes `createApp`, `beforeDestroy` becomes `onBeforeUnmount`; gone are filters, `$on`/`$off`, `$listeners`, `Vue.set`, `.native`. `v-model` on components uses `modelValue`.
- Vuex and Vue CLI are only maintained: new code with Pinia and Vite.
- 3.4: `defineModel`, `v-bind` short form `:id`. 3.5: reactive destructuring of props, `useTemplateRef`, `useId`, `onWatcherCleanup`, lazy hydration of async components.
- 3.6 brings Vapor (components compiled without virtual DOM, only with `<script setup vapor>`): not in production while it is a release candidate.
