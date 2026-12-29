---
title: Accessibility
about: WCAG 2.2 level AA in practice: native elements, names, ARIA, keyboard, focus, colours, forms, and how to check what tools cannot see.
checked: 2026-12
---
A page is accessible when it can be used with the keyboard only, at 400 per cent of size, without colours and by hearing. Most
faults come from elements built by hand where a native one existed, and from ARIA used to cover them.

## What is asked for
kind: versions
when: wcag, a11y, accessibility, axe, compliance, EN 301 549, ada, section 508, level AA, audit
- The usual reference is WCAG 2.2 level AA. In Europe the Accessibility Act has applied since 28 June 2025 to shops, banks, transport, telephony and e-books for the public; the European standard EN 301 549 refers to WCAG 2.2 AA since its version 4.1.1 (September 2026), the earlier one to 2.1 AA.
- New in 2.2 at levels A and AA: the element with the focus is not wholly hidden by bars that stay in place (2.4.11); whatever is done by dragging can be done with single clicks (2.5.7); targets of at least 24 by 24 CSS pixels, or with enough room around (2.5.8).
- Also new: help in the same place on every page (3.2.6); do not ask again in the same process what was already given (3.3.7); sign in without a test of memory: allow paste and password managers (3.3.8).
- Criterion 4.1.1 (valid markup) is gone in 2.2: do not report it. 44 by 44 pixels and contrast 7:1 are level AAA: good advice, not a fault.
- Say for each fault the number of the criterion, who is stopped and at what. Order: it cannot be done at all; it can be done with great effort; it annoys.

## Native elements first
kind: idiom
when: div, span, onClick, onclick, button, a href, role=, tabindex, dialog, details, table, nav, main, heading, h1, h2, click
- What does something is a `<button type="button">`, what goes somewhere is an `<a href>`. A `<div onclick>` lacks focus, Enter, Space, role, disabled state, high contrast: rebuilding them takes twenty lines, and one is always missing.
- A link without `href`, or with `href="#"` and a script, has to become a `<button>`.
- One `h1`, headings without jumps, chosen for the structure and not for their size: people move through a page by headings.
- `header`, `nav`, `main`, `footer` once each; if there are two `nav`, each has its name (`aria-label`).
- `<dialog>` with `showModal()` gives the trap of the focus, Esc and the inert background. It does not give a name: `aria-labelledby` to its title.
- Tables of data: `<th scope="col">` and `<caption>`. Never `display: block` or `flex` on `table` and `tr` without checking: some browsers then no longer see a table.
- `lang` on `<html>`, and on parts in another language: without it a voice reads Italian with English sounds.
- `list-style: none` can remove the list for VoiceOver in Safari: `role="list"` if the number of elements matters.

## Names, alternative text and ARIA
kind: types
when: aria-label, aria-labelledby, aria-hidden, aria-expanded, aria-live, role, alt, svg, icon, title, aria-describedby, sr-only, visually-hidden, tooltip
- The name of a control is taken in this order: `aria-labelledby`, `aria-label`, the label or the text inside, last `title`. Whoever uses the voice says what is seen: the name must contain the visible text.
- A button with only an icon: `aria-label="Delete invoice 42"`, and `aria-hidden="true"` on the drawing. Ten buttons called “Edit” cannot be told apart.
- `aria-label` on a `div` or `span` without a role is ignored or read badly.
- `aria-hidden="true"` never on something that can take the focus, nor on what contains it: the voice goes silent. To take away a whole part use `inert` or `hidden`.
- `alt` says what the image does there: for a link, where it goes; for a chart, what it shows; for decoration `alt=""`. An `img` without `alt` is read as the name of the file.
- State goes on the control: `aria-expanded` on the button and not on the panel, `aria-current="page"`, `aria-pressed`, `aria-selected` only in tabs, lists and grids. Change it when the state changes.
- Messages that appear by themselves: an element with `role="status"` that is in the page already empty, in which the text is then written. Added together with its text it is often not read. `role="alert"` only for what must interrupt.
- A role is a promise of keyboard behaviour: `role="menu"` in a navigation of links is wrong; `nav` with a list is right.

## Keyboard and focus
kind: idiom
when: focus, tabindex, tabIndex, keydown, onKeyDown, outline, modal, menu, tabs, escape, Enter, :focus-visible, autofocus, trap, router
- Everything that can be done with the mouse can be done with Tab, Enter, Space, Esc and arrows, in the order in which it is seen. No `tabindex` above 0.
- The focus is always visible: never `outline: none` without something in its place. With `:focus-visible` it appears for the keyboard only; contrast 3:1 with what is around it.
- Dialog: the focus goes in when it opens, stays in, Esc closes, and it returns to the button that opened it. If that no longer exists, to a sensible place near it.
- When what has the focus is removed (a deleted row), move it to the next row or to the title of the list: otherwise it starts again from the top.
- Change of page in an application with one page: change `document.title` and move the focus to the `h1` with `tabindex="-1"`.
- Tabs, menus, trees, grids: one stop for Tab and arrows inside (one element with `tabindex="0"`, the others `-1`).
- A bar fixed at the top covers the element with the focus: `scroll-padding-top` as high as the bar.
- A link “go to content” as the first element. Single-letter shortcuts can be switched off or changed.
- What appears on hover appears on focus too, closes with Esc, and stays while the pointer is on it.

## Colour, size and movement
kind: web
when: color, contrast, background, font-size, px, zoom, viewport, prefers-reduced-motion, animation, transition, placeholder, user-scalable, autoplay, overflow: hidden
- Text: contrast at least 4.5:1; 3:1 if it is 24 px or more, or 18.66 px bold. Borders of fields, icons that carry a meaning, graphs, focus: 3:1. Grey placeholders are text too. Disabled controls and logos are exempt.
- Colour is never the only sign: an error has an icon or a word, a link in a text an underline, a line of a chart a form or a label.
- On text over an image measure on the worst point, or put a flat ground under it.
- At 400 per cent on a window of 1280 pixels, that is 320 wide, nothing is lost and there is no scrolling in two directions, tables and maps apart. Sizes of text in `rem`, heights that can grow.
- Never `user-scalable=no` or `maximum-scale=1`.
- With wider spacing of lines and letters set by the user, text must not be cut: no fixed height with `overflow: hidden` around text.
- `prefers-reduced-motion: reduce`: take away movement, zoom and parallax, leave short fades. What moves by itself for more than 5 seconds can be stopped. Never more than three flashes a second.

## Forms and errors
kind: idiom
when: form, input, label, htmlFor, placeholder, required, aria-invalid, aria-describedby, fieldset, legend, error, autocomplete, captcha, select, checkbox
- Each field has a `<label for>` that is seen. A placeholder disappears while typing and is not a label.
- An error: text beside the field, tied with `aria-describedby`, and `aria-invalid="true"` on the field. On sending, move the focus to the first wrong field or to a summary with links.
- Groups of choices in a `<fieldset>` with `<legend>`; otherwise “Yes” and “No” are read without the question.
- `autocomplete="email"`, `name`, `tel`, `street-address`, `one-time-code`: it is a criterion (1.3.5) and saves everybody's time.
- Do not change page or send when a choice is only selected.
- Do not take away paste in the fields of password and code. A captcha needs another way that is not a puzzle.
- A session about to end: warn, allow more time, keep what was written.

## How to check
kind: testing
when: axe, jest-axe, pa11y, lighthouse, getByRole, testing-library, playwright, screen reader, nvda, voiceover, toHaveAccessibleName
- Automatic tools (axe, Lighthouse, Pa11y) see from a third to a half of the faults. Zero findings means that the easy ones are gone.
- Three minutes by hand on each page: put the mouse away and do the main task; zoom to 400 per cent; look at the accessibility tree in the tools of the browser for names and roles.
- With a voice on the main paths: NVDA with Firefox or Chrome, VoiceOver with Safari. Listen to names, changes of state, messages that arrive.
- In tests find elements with `getByRole('button', { name: 'Save' })`: if the name is missing the test fails. Add axe to component tests and to one end-to-end test for each kind of page, also with the dialog open and with errors shown.
- Check in the states too: menu open, field wrong, list empty, dark theme.

## What looks like a fault and is not
kind: pitfalls
- `alt=""` on a decorative image, `tabindex="-1"` on a title or container that takes the focus from a script.
- A link or button reported as empty by a tool although `aria-labelledby` or the `alt` of its image names it: look at the computed name before reporting.
- Low contrast on a disabled control, on a logo, on pure decoration.
- A small target inside a sentence: links in running text are exempt from 24 pixels.
- `role="button"` on a `<button>`, `role="navigation"` on `<nav>`: superfluous, not harmful.
