---
title: CSS, SCSS and Less
about: Style sheets that others can change without fear: layout, cascade, themes, small screens, people who see or move differently.
language: css, scss, less
checked: 2026-12
versions: CSS has no versions; look at browserslist. Sass 2.0 came out in December 2026, most projects are on 1.x; Less 4. A preprocessor is one more step: plain CSS now has variables, nesting, layers and container queries.
---
A wrong declaration is skipped in silence, and a right one can lose to another far away. Most faults come from the cascade, from sizes
that hold only for the text and the screen of who wrote them, and from rules nobody dares to remove.

## Layout
kind: idiom
- Flex for one row or one column whose content decides the sizes; grid when rows and columns must line up. No floats, no `display: table`.
- Distances between siblings with `gap`, not margins with `:last-child` exceptions.
- Cards that go to a new line by themselves: `grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr))`. The `min()` avoids the overflow on narrow screens.
- A child of flex or grid does not shrink below its content: a long word or a `pre` pushes the page wide. `min-width: 0` on the child, or `minmax(0, 1fr)`.
- Logical properties (`margin-inline`, `padding-block`, `inset-inline-start`, `text-align: start`) work in right-to-left languages too.
- `min-height` rather than `height` on everything that holds text: a translation, or larger letters, must fit.
- Follow the spacing, colours and names already in the project (tokens, utility classes): no `13px` beside a scale of 4.

## The cascade
kind: pitfalls
when: !important, @layer, :where, :is, specificity, :not, @scope, z-index, isolation, stacking
- Keep specificity flat: one class. An `id`, or three classes in a row, forces the next person to use `!important`.
- `@layer reset, base, components, utilities;` once at the top: the order of the layers counts more than specificity. Rules outside every layer win over all layers; with `!important` the order is reversed.
- `:where(…)` counts zero, right for defaults meant to be changed. `:is(…)` and `:not(…)` count as the strongest selector inside.
- An invalid selector in a list switches off the whole rule: `a, a:unknown { }` does nothing. Inside `:is()` and `:where()` only that one is skipped.
- `z-index: 9999` does not win if the parent makes its own stacking context (`transform`, `opacity` below 1, `filter`, `position: fixed`, `will-change` on one of them). Put `isolation: isolate` on the component, use a short scale of values, and the top layer (`<dialog>`, `popover`) for what goes over everything.
- The same ancestors change `position: fixed` and `sticky`: `transform` on a parent makes `fixed` relative to it, and `overflow: hidden` on one stops `sticky`.
- Before deleting a rule, search the class in templates and in code that builds names (`'btn-' + kind`).

## Small screens and containers
kind: web
when: @media, @container, container-type, clamp(, 100vh, 100vw, 100dvh, breakpoint, hover:, pointer:, max-width, min-width, font-size
- Start from the narrow screen and add with `@media (width >= 48rem)`. Breakpoints where the content breaks, not at the sizes of telephones.
- A component that lives in places of different width asks its container: `container-type: inline-size` on the parent, `@container (width > 30rem)` inside. An element cannot query itself.
- Type sizes in `rem`, never `px` for the root: it cancels the choice of the user. Fluid: `clamp(1rem, 0.9rem + 0.5vw, 1.25rem)`, with a part in `rem` so that zoom works.
- `100vh` on a telephone is taller than what is seen: `100dvh`, or `100svh` for what must not move. `100vw` includes the scroll bar and makes the page move sideways: `100%`.
- `:hover` only inside `@media (hover: hover)`; what appears on hover must appear with focus and touch too.
- Targets for a finger at least 24 by 24 CSS pixels (WCAG 2.2), better 44.

## Colours, themes and variables
kind: idiom
when: var(--, :root, prefers-color-scheme, color-scheme, light-dark, dark, theme, background-color
- Variables with names of the role, `--surface`, `--text-muted`, `--danger`, that point to the palette. Components read only the names of the role: a dark theme changes one block.
- `color-scheme: light dark` on `:root`, otherwise scroll bars and form fields stay light. `light-dark(#fff, #111)` gives both values in one place.
- A theme chosen by the user (`data-theme`) wins over `prefers-color-scheme`; the attribute is set before the first paint, or the page flashes.
- `var(--x, fallback)` applies when the variable does not exist, not when its value is wrong: then the property goes back to its inherited or initial value.
- Variables are inherited: a component sets its own on itself, not on `:root`. They do not work inside the condition of `@media`.
- Contrast: 4.5 to 1 for text, 3 to 1 for large text, borders of fields and icons; check both themes, and the `placeholder` too.

## Everybody can use it
kind: web
when: outline, :focus, :focus-visible, prefers-reduced-motion, animation, transition, display: none, visibility, sr-only, user-select
- Never `outline: none` without something in its place: `:focus-visible { outline: 2px solid; outline-offset: 2px }`.
- Movement inside `@media (prefers-reduced-motion: no-preference)`: with the other setting, no parallax, no zooms, no endless loops.
- `display: none` and `visibility: hidden` hide from screen readers too; `opacity: 0` does not, and leaves something to click. Text only for screen readers: the class `sr-only` of the project.
- `order`, `flex-direction: row-reverse` and `grid-area` change what is seen, not the order of the Tab key nor of the reading.
- `list-style: none` removes the word “list” in Safari: `role="list"` in the markup where it matters.

## Speed
kind: performance
when: @import, will-change, transition, transform, box-shadow, content-visibility, @font-face, font-display, contain, filter, blur(, animation
- Animate `transform` and `opacity`. `width`, `top`, `margin`, `box-shadow` recompute layout or paint at every frame.
- `transition: all` animates what you did not expect: name the properties.
- `content-visibility: auto` with `contain-intrinsic-size: auto 500px` skips what is far below in a long page.
- `@import` in CSS loads one file after the other: bundle them, or `<link>`.
- Fonts: `woff2`, one variable file in place of six, `font-display: swap` or `optional`, `unicode-range`; a fallback with `size-adjust` keeps the lines still.

## SCSS and Less
kind: tooling
when: @use, @forward, @import, @mixin, @include, math.div, darken(, lighten(, &-, .less, @plugin, node-sass, stylelint
- Look at the version of the preprocessor before changing how a file is written, and compare the CSS that comes out before and after.
- Nesting deeper than three levels gives long, strong selectors tied to the markup.
- Native nesting is not that of the preprocessors: `&-title` does not join names, and the parent counts as if it were in `:is()`.

### for: scss
- `@use 'tokens' as t;` in place of `@import`, which is deprecated since 1.80: each file loads what it uses, once, and names have a prefix. `@forward` for the entry file of a library.
- Division: `math.div(a, b)` or `calc()`. In Sass 2.0 `/` only separates values, as in CSS.
- `darken()`, `lighten()`, `red()` and the other global colour functions are gone in 2.0: `color.adjust($c, $lightness: -10%)`, `color.scale`, `color.channel`.
- `node-sass` is abandoned: package `sass` or `sass-embedded`, with the modern API.

### for: less
- From 4.0 a division is computed only in parentheses, `(@a / 2)`.
- Variables are lazy: the last definition in the scope counts, also if it is below.
- Call mixins with parentheses, `.rounded();`. A class used as a mixin is written out as well: define it as `.rounded() { }` to avoid it.
- `calc()` leaves its content alone, except variables: what must reach the browser as it is goes in `~"…"`.
- Code inside back quotes is executed at build time only with `javascriptEnabled`: leave it off.

## Where people go wrong
kind: pitfalls
- `height: 100%` works only if every parent has a height: `min-height: 100dvh`, or grid.
- `box-sizing: border-box` is not the default: if the project has no reset, borders and padding add to the width.
- `line-height` without unit (`1.5`): with a unit the children inherit the computed value.
- `transition` to `height: auto` does not move: animate `grid-template-rows` from `0fr` to `1fr`, or `interpolate-size` where it is supported.
- `overflow: hidden` to cure a sideways scroll hides the cause, and cuts shadows and focus rings: find the element that is too wide.
- `:nth-child(2)` counts all siblings, not those with the class; `:nth-child(2 of .card)` counts those.
- In a value built from outside (`style="background: url(…)"`, a colour chosen by a user) check the form with a strict pattern: CSS can load addresses and cover the page.
- New features go under `@supports`, or have a declaration that works before them in the same rule.
