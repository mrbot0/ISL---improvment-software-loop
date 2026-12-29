---
title: Next.js
about: App Router applications: what runs where, what is cached and for whom, and server code that checks who is calling.
language: javascript, typescript
uses: next, next/link, next/navigation, next/server, next/headers, next/image, next/cache, next.config.js, next.config.mjs, next.config.ts, next-env.d.ts, eslint-config-next, next dev, next build
checked: 2026-12
versions: 16.5 is the newest (December 2026), 15.5 gets only maintenance, 14 and earlier nothing. 17 is announced for early 2027 without webpack. Look at next in package.json, at cacheComponents in next.config, and whether the project has app/ or pages/.
---
The same file may run while building, on the server at each request, and in the browser. Faults come from not knowing which:
a page built once that should change, a cache shared by two users, a secret sent to the browser, a check written where it can be avoided.

## What runs where
kind: idiom
when: 'use client', "use client", 'use server', server-only, layout.tsx, page.tsx, params, searchParams, cookies(, headers(, app/, connection(
- Files in `app/` are server components. `'use client'` only on the small parts with state or handlers; a layout or a page with it takes everything below into the browser.
- `params`, `searchParams`, `cookies()`, `headers()` and `draftMode()` are promises: `const { slug } = await params`. In 15 the direct access only warned, in 16 it is gone. In a client component `use(params)`.
- Types made by the framework: `PageProps<'/blog/[slug]'>`, `LayoutProps`, `RouteContext`, with `next typegen`.
- A layout does not run again when moving between its pages, and does not receive `searchParams`: no check of access and no “current page” there.
- `import 'server-only'` in files with queries and secrets. What is passed as a prop to a client component can be read in the page.
- `Link` and `next/image` in place of `<a>` for inside pages and of `<img>`; `useRouter` comes from `next/navigation`, not from `next/router`, which is for `pages/`.
- In a project with `pages/` stay with its functions (`getServerSideProps`, `getStaticProps`): the two models can live together, a single route cannot use both.

## Cache: ask who sees the result
kind: data
when: use cache, cacheLife, cacheTag, revalidateTag, revalidatePath, updateTag, cacheComponents, unstable_cache, fetch(, force-dynamic, revalidate, generateStaticParams
- First look for `cacheComponents` in the configuration: with it and without it the rules are opposite.
- With `cacheComponents: true` nothing is cached unless it says so. Data read without `'use cache'` and outside a `<Suspense>` is reported, and stops the build: cache it, or wrap the part that waits.

```tsx
async function getProducts(category: string) {
  'use cache';
  cacheLife('hours');
  cacheTag('products');
  return db.product.findMany({ where: { category } });
}
```

- Arguments and captured variables are the key. `cookies()` and `headers()` cannot be read inside: read them outside and pass the value. The identifier of the user then becomes part of the key, and that is what keeps users apart.
- By default the store is the memory of one process, emptied at every release; `'use cache: remote'` is shared, `'use cache: private'` stays in the browser.
- Without `cacheComponents`: a page that reads neither cookies nor `searchParams` is built once and served to all. `fetch` is not cached from 15 (it was in 14). `export const revalidate = 60`, or `dynamic = 'force-dynamic'`; both settings are not allowed with `cacheComponents`.
- After a change: `updateTag('products')` in a server action, and who made the change sees it at once; `revalidateTag('products', 'max')` elsewhere, and the old one is served while the new is made. With one argument it is deprecated.
- `React.cache(fn)` avoids asking twice in the same request: it is not a cache between requests.

## Server actions
kind: web
when: 'use server', "use server", useActionState, formData, action=, redirect(, revalidatePath, refresh(, allowedOrigins, bodySizeLimit
- An action is a public address that accepts a `POST` from anybody, also if no page shows it. In each: session, permission on that very object, schema for the arguments. Their TypeScript types prove nothing.
- What the client passes, `hidden` fields and arguments given with `bind` included, can be changed: load the price and the owner from the database.
- `redirect()` works by throwing: call it after the `try/catch`, not inside.
- Expected errors are returned (`{ error: 'Name taken' }`) and shown with `useActionState`; the text of thrown ones is hidden in production.
- Actions of one page run one after the other: they are for changes, not for reading data.
- Return only what the page needs, not the row of the database.
- Behind a proxy with another host name set `serverActions.allowedOrigins`, and do not switch the check off.

## Route handlers and proxy
kind: web
when: route.ts, NextRequest, NextResponse, middleware.ts, proxy.ts, matcher, export async function GET, runtime, webhook, NextResponse.next, HEAD
- `app/api/x/route.ts` with a function for each method. Server components do not call their own route with `fetch`: they call the same function.
- `middleware.ts` is called `proxy.ts` from 16, with the function `proxy`, and runs on Node only. Whoever needs the edge runtime keeps `middleware`.
- The proxy is for redirects, languages and headers. It is not the place of permissions: it has been passed by several times (CVE-2025-29927 in 2025), and since December 2026 the project no longer treats such cases as vulnerabilities. Check beside the data, in a module that all use (`verifySession()`).
- Webhooks: read `await request.text()` and check the signature on that text, before `JSON.parse`.
- A handler that sends a stream: stop producing when `request.signal` is aborted, and write a `HEAD` without a body.
- Long work after the answer: `after(() => …)` from `next/server`, or a queue if it must not be lost.

## Loading, errors and navigation
kind: errors
when: loading.tsx, error.tsx, not-found, global-error, notFound(, Suspense, default.tsx, parallel, generateMetadata, prefetch
- `error.tsx` is a client component and receives a reset function; it does not catch errors of the layout in the same folder: that one is caught above, and `global-error.tsx`, with its own `<html>`, is the last.
- `notFound()` for what does not exist. Once the page has begun to be sent, the status can no longer become 404: decide before the first `<Suspense>`.
- `loading.tsx` wraps the whole page; `<Suspense>` around the slow part shows the rest at once.
- Independent requests with `Promise.all`, or in sibling components: one `await` after the other adds the times.
- Each parallel slot `@modal` needs its `default.tsx`, or the build fails (16).
- Different result on server and browser (dates, `window`, random values): render that part after mounting, or with `use(browser())` (React 19.3).

## Speed
kind: performance
when: next/image, next/font, sizes, priority, dynamic(, next/script, bundle, images, remotePatterns, optimizePackageImports, Script
- `<Image>` with `width` and `height`, or `fill` with `sizes`: without `sizes` the largest is loaded. Only the main image of the page gets `preload` (16; before it was `priority`).
- From 16 only quality 75 is allowed unless `images.qualities` says otherwise; local addresses with a query need `images.localPatterns`.
- `next/font` for fonts; `next/script` with `strategy="lazyOnload"` for what can wait.
- `dynamic(() => import('./Chart'))` for heavy client parts.
- Weight: `next build` no longer prints it; use the bundle analyzer.
- Known pages with `generateStaticParams`.

## Security and configuration
kind: security
when: NEXT_PUBLIC_, process.env, remotePatterns, dangerouslyAllowSVG, Content-Security-Policy, nonce, serverActions, poweredBy, .env, ImageResponse, dangerouslyAllowLocalIP
- Raise the version within the month: there is a security release nearly each month. At least 16.5.2 or 15.5.31 (December 2026); before them, execution of code without signing in through server components (December 2025), `ImageResponse` and `use cache` (autumn 2026).
- `NEXT_PUBLIC_` is written into the files for the browser while building: no secrets, and changing it later has no effect without a new build.
- `images.remotePatterns` with exact hosts, never `**`: the optimizer fetches addresses for whoever asks. `dangerouslyAllowLocalIP` and `dangerouslyAllowSVG` stay off.
- `next.config` with `headers()`: CSP, `X-Content-Type-Options`, `Referrer-Policy`. A CSP with a nonce makes every page dynamic.
- Several instances: the same `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, and a shared store for the cache.
- `redirect(searchParams.next)`: only paths that begin with a single `/`; the same for the address given to `<Link>`.

## Tests and tools
kind: testing
when: vitest, jest, playwright, next lint, eslint, turbopack, webpack, next build, tsc, output: 'standalone', instrumentation
- Actions and query functions are tested as functions, with session and database replaced; client components with Testing Library; pages with server components in Playwright, on `next build && next start`: in development cache and errors behave differently.
- A test for each action called without a session and with the object of another user.
- `next lint` is gone in 16, and the build does not lint: ESLint or Biome with their own command in CI. The build checks the types, unless `typescript.ignoreBuildErrors` hides them: leave it off.
- Turbopack is the default from 16; a project with a `webpack` function in the configuration fails to build: move the rules to `turbopack`, or `next build --webpack` for now.
- In a container: `output: 'standalone'`, copying `public` and `.next/static` as well.
- To go from 14 or 15: `npx @next/codemod upgrade latest`, then `next-async-request-api`; read every comment that the tool leaves.
