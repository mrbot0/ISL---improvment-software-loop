---
title: HTML
about: Markup that works with a keyboard and a screen reader, loads fast, keeps its layout still and gives no room to injected code.
language: html
checked: 2026-12
versions: HTML has no versions. What counts is the list of browsers of the project (browserslist, analytics); features marked “recent” need a check or a fallback.
---
The browser repairs wrong HTML without a word, so faults are not seen: they appear with a keyboard, with a screen reader,
on a slow telephone, or when somebody writes markup where a name was expected.

## The right element
kind: idiom
- `<button type="button">` for an action, `<a href>` for a place to go. A `<div onclick>` has no focus, no Enter, no Space, no role.
- Inside a form a `<button>` without `type` submits it.
- One `<main>`, `<nav>`, `<header>`, `<footer>`; `<section>` and `<article>` with a heading inside; `<search>` around the search form.
- One `<h1>`; the levels follow the structure, not the size of the letters: no jump from `h2` to `h4`.
- Lists in `<ul>`/`<ol>`, pairs in `<dl>`, tables only for data, with `<caption>`, `<th scope="col">` and `<th scope="row">`.
- No link or button inside another, no `<div>` inside `<p>`: the parser closes the outer one and the tree is not the one written. In server rendering this gives differences at hydration.
- An `id` is there once in the page: labels, anchors and `aria-*` take the first.
- Boolean attributes count by being there: `disabled="false"` is disabled.

## Forms
kind: web
when: <form, <input, <label, <select, <textarea, <button, autocomplete, required, type=, placeholder, novalidate, fieldset, enctype
- Every field has a `<label for="id">`, or is inside its label. `placeholder` is not a label: it disappears while one writes.
- Without `name` a field is not sent. A `disabled` one is not sent either, a `readonly` one is.
- The right type brings the right keyboard: `type="email"`, `tel`, `url`, `date`. Codes, cards and postcodes are text with `inputmode="numeric"`: `type="number"` drops leading zeros and changes with the wheel.
- `autocomplete` with the exact words: `email`, `name`, `street-address`, `username`, `current-password`, `new-password`, `one-time-code`. Do not block pasting in a password.
- Errors: text beside the field, `aria-describedby` that points to it, `aria-invalid="true"`, focus on the first wrong field after sending. Red alone is not a message.
- `required`, `min`, `maxlength`, `pattern` help the user; the server checks everything again.
- Files: `enctype="multipart/form-data"`, or only the name arrives. `accept` is a hint, not a check.
- What changes data is `method="post"`: a `get` puts the fields in the address, in the history and in the logs.

## Accessibility
kind: web
when: aria-, role=, tabindex, alt=, lang=, sr-only, <svg, <dialog, focus, skip, aria-label, aria-hidden, aria-live
- `<html lang="en">` with the true language; `lang` also on a passage in another one.
- `alt` says what the image is for; `alt=""` if it only decorates, never a missing `alt`. An image in a link: the `alt` is the text of the link.
- A button with only an icon needs a name: `aria-label="Close"`, with `aria-hidden="true"` on the `<svg>`. The name contains the visible text when there is some.
- First the native element, then ARIA. A `role` promises a behaviour: `role="menu"` or `role="tab"` without the arrow keys is worse than nothing.
- `tabindex="0"` or `-1`; a positive number upsets the order of the whole page.
- `aria-hidden="true"` never on something that can take the focus. To switch off a whole part: `inert`.
- News without a new page: a container with `role="status"` that is already there when the text changes.
- Do not write `maximum-scale=1` or `user-scalable=no`: zoom is needed.
- Check with the Tab key alone, with zoom at 200% and 400%, and with axe or Lighthouse, which find less than half of the faults.

## Dialogs, menus and panels without a library
kind: idiom
when: <dialog, showModal, popover, popovertarget, commandfor, command=, modal, overlay, <details, inert, closedby, dropdown
- `<dialog>` opened with `showModal()` gives focus inside, Esc, the page behind inert, and the top layer with no `z-index`. Opened with `show()` or the attribute `open` it blocks nothing behind it.
- Give it a name with `aria-labelledby`, and a visible button that closes: `<form method="dialog">` closes without JavaScript.
- `popover` with `popovertarget="id"` for menus, hints and panels that do not block the page: closed by Esc and by a click outside. `popover="manual"` for messages that stay.
- `commandfor="id" command="show-modal"` opens a dialog without JavaScript (recent: keep a listener as fallback).
- `closedby="any"` closes a dialog with a click outside (recent, not everywhere).
- A `popover` has no role of its own: `role="menu"`, `listbox` or `dialog` according to the content, with the keyboard that belongs to it.
- After closing, the focus goes back to what opened it: the native elements do it, handmade ones must.

## Loading: images, scripts, fonts
kind: performance
when: <img, <script, <link, loading=, srcset, sizes, fetchpriority, preload, preconnect, async, defer, <picture, <video, <iframe
- Every `<img>`, `<video>` and `<iframe>` has `width` and `height` (the true proportions): the place is kept and the page does not jump.
- The largest image above the fold: no `loading="lazy"`, `fetchpriority="high"`, in the HTML and not in a CSS background or added by JavaScript. All those below: `loading="lazy"`.
- `srcset` with widths and `sizes` that says how wide it is shown; without `sizes` the browser assumes the whole window and takes the largest.
- `<picture>` with AVIF or WebP first and `<img>` last.
- Scripts: `type="module"` and `defer` run in order after the parsing; `async` as soon as they arrive, only for independent ones. A plain `<script src>` in the head stops everything.
- `preload` only for what is needed at once and found late, with the right `as`; fonts need `crossorigin` even from the same site, or they are loaded twice.
- `<meta charset="utf-8">` in the first 1024 bytes; `<meta name="viewport" content="width=device-width, initial-scale=1">`.

## Head and search engines
kind: web
when: <title, <meta, og:, canonical, robots, hreflang, ld+json, sitemap, description, noindex, favicon
- A `<title>` and a `description` of their own on every page; the title starts with what changes.
- `<link rel="canonical">` with the full address, the same that is in the site map. Two pages that name each other as canonical cancel out.
- Languages: `hreflang` in both directions, each page naming itself too, plus `x-default`.
- `noindex` works only if the page may be read: blocked in `robots.txt`, it is never seen.
- Structured data in `<script type="application/ld+json">` says only what is visible on the page. The value is JSON inside HTML: `<` is written `\u003c`, or a name with `</script>` closes the block.

## Security in the markup
kind: security
when: innerHTML, <script, onclick, onerror, <iframe, sandbox, target="_blank", nonce, integrity, javascript:, srcdoc, <base, Content-Security-Policy, csrf, |safe
- Text from outside is escaped for the place where it goes: content, attribute (always in quotes), address, script and style have different rules. The automatic escape of a template covers content and quoted attributes only.
- `href` and `src` from outside: allow `https:`, `http:`, `mailto:`; `javascript:` runs, and escaping does not stop it.
- Data for a script goes into `<script type="application/json">` or a `data-` attribute, not into a line of JavaScript put together by the template.
- No `onclick=` and no scripts in the page without a `nonce`: with them a Content-Security-Policy has to allow `unsafe-inline`, and then protects nothing.
- Files from another origin: `integrity` with `crossorigin="anonymous"` and a fixed version, or a copy on your own server.
- `<iframe>` of others: `sandbox` with the fewest words. `allow-scripts allow-same-origin` together, on content of your own origin, lets it remove the cage.
- `target="_blank"` is `noopener` by default in today's browsers; write `rel="noopener"` for older ones, `noreferrer` to hide the address.
- Every form that changes something carries the token against forged requests, or the cookie is `SameSite` and the server checks `Origin`.
- `hidden`, `disabled`, `type="hidden"` and comments hide nothing: whoever receives the page reads them and changes them.

## Where people go wrong
kind: pitfalls
- `<div/>` and `<script/>` are not closed: only void elements (`img`, `br`, `input`, `meta`, `link`) have no end.
- `<a>` without `href` is not a link and has no focus.
- Text in `title=` is not seen with touch or keyboard: it cannot be the only place of an information.
- Check with the validator of the W3C or `html-validate` in CI: a page that is shown well proves nothing.
