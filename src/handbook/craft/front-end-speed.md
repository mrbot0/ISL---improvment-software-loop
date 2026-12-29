---
title: Front-end speed
about: Core Web Vitals: what the three numbers mean, how to measure them, what usually causes a bad one, and what to change in the code.
checked: 2026-12
---
The user waits on a phone of medium price, on a mobile network, with other pages open. The machine of who develops hides all of it.
Most of the loss is in the order in which things are asked for, in images, and in JavaScript that nobody has counted.

## The three numbers and how to measure them
kind: performance
when: lcp, inp, cls, web vitals, web-vitals, lighthouse, pagespeed, fcp, ttfb, tbt, performance, crux, PerformanceObserver
- LCP, when the largest thing in view is painted: good up to 2.5 s, bad over 4 s. INP, how long the page takes to show a reaction to a touch or a key: good up to 200 ms, bad over 500. CLS, how much things jump: good up to 0.1, bad over 0.25.
- They count at the 75th percentile of real visits, phones and desktops apart. The mean says nothing.
- Helpers, not goals: first byte within 0.8 s, first content within 1.8 s, total blocking time in the laboratory under 200 ms.
- Real visits decide: the library `web-vitals` in its version with attribution tells which element and which phase. The public data of Chrome cover the last 28 days: a repair is seen there after weeks.
- The laboratory (Lighthouse, WebPageTest) explains and compares. It cannot measure INP, because nobody touches the page. One run varies by some points: take the median of five, with a slowed processor and network.
- Pages behind a sign-in and changes of page inside an application are little or not at all in the public data: measure them yourself.
- Measure before and after, same page, same conditions, and write both numbers.

## The largest element arrives late
kind: performance
when: img, image, hero, background-image, fetchpriority, preload, loading="lazy", srcset, next/image, picture, LCP, banner
- Divide the time in four: first byte, wait before the image is asked for, download, wait before it is painted. In a good page the second and the fourth are almost nothing. Work on the longest.
- Asked for late: the image is in a CSS background, is added by JavaScript, or has `loading="lazy"`. The address must be in the HTML that arrives, in an `img`, without `lazy`.
- `fetchpriority="high"` on that one image, and only on one or two in the page. If it can only be in the CSS: `<link rel="preload" as="image" fetchpriority="high">`, with `imagesrcset` and `imagesizes` if there are sizes.
- Painted late: scripts and style sheets that block in the `head`, a text that waits for its font, an opening animation from `opacity: 0`, a page that is empty until JavaScript has run. Send the HTML already filled.
- First byte: cache of pages at the edge, no chain of redirects (each costs a round trip), one slow query on the server.
- Images from another domain need a new connection: serve them from your own, or `preconnect` to one or two at most.

## Slow to react
kind: performance
when: onclick, onChange, addEventListener, useEffect, useState, render, setState, scheduler, debounce, requestAnimationFrame, long task, INP, getBoundingClientRect, offsetHeight
- The time is the sum of three: wait until the main thread is free, your handlers, drawing of the next frame. Anything over 50 ms in one piece is a long task.
- First show the reaction (the button pressed, the panel open), then do the work: let the browser draw in between. `await scheduler.yield()` where it exists, otherwise `setTimeout` with 0. A promise already resolved does not leave room for drawing.
- Do not compute in the handler of each key: a list of 5000 filtered at each letter needs a pause of 150 to 250 ms, or a rendering that can be interrupted.
- Do not read sizes after having written styles, in a loop: `offsetHeight`, `getBoundingClientRect` force the layout again each time. First all the reads, then all the writes.
- A very large page makes each change dear: over some 1500 elements look at what can be left out. `content-visibility: auto` with `contain-intrinsic-size` for what is out of view, lists that draw only the visible rows over a few hundred.
- Heavy computation goes in a worker. Passing a large object to it costs a copy: transfer buffers.
- Scripts of others (chat, analytics, tests of variants) are often the cause: look in the profile at who owns the task, take away what nobody uses, load the rest after the page is usable.
- In a framework: a state at the top that changes at each key draws everything again. Bring the state down to where it is used.

## Things that jump
kind: performance
when: width, height, aspect-ratio, font-display, font-face, iframe, ad, banner, cookie, skeleton, CLS, insert, prepend
- `width` and `height` on each `img`, `video` and `iframe`, and in the CSS `height: auto`: the browser reserves the room from their ratio. For what has no fixed size, `aspect-ratio` or `min-height`.
- What arrives later (notices, cookie banner, advertisements, recommendations) goes over the page or in a room already kept, never above what is being read.
- Fonts: when the real one takes the place of the other the lines move. Preload the one or two used at the top, and give the substitute the same proportions with `size-adjust` and `ascent-override`. With `font-display: optional` a font that arrives late is not used on that visit, so nothing moves.
- Placeholders as tall as what will come: a skeleton of three rows in place of twenty is itself a jump.
- Animate `transform` and `opacity`. `top`, `height` and `margin` move the others and are drawn at each frame.
- What happens within half a second of a touch or key does not count; what happens while scrolling does.

## How much JavaScript
kind: tooling
when: import, bundle, webpack, vite, rollup, esbuild, lazy(, dynamic import, script, defer, async, tree-shaking, splitChunks, package.json, moment, lodash
- Look at what is inside before deciding: `rollup-plugin-visualizer`, `webpack-bundle-analyzer`, `source-map-explorer`. The surprise is usually a library taken whole, two versions of the same one, or all its languages.
- A budget to begin from: 150 to 200 KB of compressed JavaScript for the first page. Compressed is what travels, three or four times as much is what the phone has to read and run. Put the limit in the pipeline, so that it fails when it is passed.
- Divide by page, and load on demand what opens later: editor, charts, maps, dialogs. Ask for it already on hover or when the browser is idle, not at the click.
- Many small pieces one after the other are worse than one: each `import()` that discovers another is a round trip. Look at the chain.
- `import { x } from "lib"` drops the rest only if the library has ES modules and declares `sideEffects`. A file `index` that exports everything brings everything into development and sometimes into production.
- No polyfills and no old syntax for browsers that nobody uses: check the list of targets.
- Scripts with `defer` or `type="module"`; `async` only for what depends on nothing. A plain `<script>` in the `head` stops the page.

## Images and fonts
kind: resources
when: png, jpg, jpeg, webp, avif, svg, woff2, @font-face, google fonts, video, gif, srcset, sizes, picture
- Send the size that is shown, at most doubled for dense screens: `srcset` with 4 or 5 widths and a true `sizes`. Without `sizes` the browser believes the image is as wide as the window.
- AVIF or WebP in place of JPEG and PNG: from a third to a half less. SVG for drawings, cleaned. An animated GIF becomes a video without sound, ten times smaller.
- `loading="lazy"` and `decoding="async"` for what is under the first screen, and only for that.
- Fonts in WOFF2, from your own domain, only the alphabets that are used, at most two families; one variable font in place of five files.
- Video: `preload="none"` or `metadata`, and a `poster`.

## Network and caches
kind: web
when: Cache-Control, cdn, etag, max-age, immutable, gzip, brotli, http2, preconnect, prefetch, service worker, bfcache, unload, no-store, speculationrules
- Files with a hash in the name: `Cache-Control: public, max-age=31536000, immutable`. The HTML: `no-cache`, which means “ask each time if it has changed”, not “do not keep”.
- After a release somebody still has the old page and asks for the old files: keep them for some days, and on an error loading a piece reload the page once.
- Compression for all text: Brotli or zstd for what is made in advance, a lower level for what is made at each request. Images and WOFF2 are already compressed.
- The way back in the browser is immediate if the page can be put aside whole. An `unload` handler prevents it, `Cache-Control: no-store` often does: use `pagehide`.
- Pages likely to be opened next: `<link rel="prefetch">`, or speculation rules in Chromium. Do not do it for addresses that change something.
- `preload` of more than two or three things takes bandwidth away from what matters.
- A service worker with a mistake keeps an old version for months: give it a way to update and to be switched off.

## What is not worth reporting
kind: pitfalls
- The score of Lighthouse as such. Report the number of the metric, its cause and the visits it touches.
- `memo` and `useCallback` everywhere: they cost and rarely help. Only where the profile shows a costly component drawn again for nothing.
- Milliseconds saved in a page of administration used by five people on a desktop.
- Images inlined in the HTML as base64 “to save a request”: they grow by a third and are never kept in cache.
- Worth reporting always: a `lazy` on the main image, images without size, a blocking script of others, a list without an end, a library of 200 KB for one function.
