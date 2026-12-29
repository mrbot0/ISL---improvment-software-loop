---
title: Interface
about: What a screen must show in every state, forms, words, errors, dangerous actions, lists and small screens, for who builds or reviews an interface.
checked: 2026-12
---
Interfaces are designed with good data, a quick network and a wide screen, and used with none of the three. Most of what is missing
is in the states nobody drew: nothing there yet, slow, half failed, too long, not allowed.

## All the states of a screen
kind: idiom
when: loading, isLoading, spinner, skeleton, empty, error, fetch, useQuery, pending, Suspense, disabled, offline, refetch, state
- For each screen that loads something answer eight: first use with nothing, no result for this filter, loading, loaded, loading again, failed, partly failed, not allowed. Each has its own look and a next step.
- Nothing yet: say what will be here and give the button that creates the first. No result: repeat what was searched and offer to remove the filters. They are not the same screen.
- An error is not an empty list. `catch { setItems([]) }` tells the user that the data are gone.
- Time: under 300 ms show nothing new, a flash is worse; then a skeleton with the shape of the content or an indicator; over 10 seconds real progress and a way to cancel or go on elsewhere.
- While loading again leave the old data visible, slightly dimmed. Do not empty the page at each change of filter.
- Answers can arrive in another order: with quick typing the result of “ca” can cover that of “cat”. Cancel the earlier request or discard its answer.
- After an action: the button shows that it is working and does not start twice, then the result is seen where the action was, not only in a corner.
- To show the result before the answer is right for small things that can be taken back (a star, an order of a list). If it fails, go back and say it. Never for payments.
- If one part of the page fails, the others stay, and that part has its own “try again”.

## Forms
kind: web
when: form, input, onSubmit, validate, label, placeholder, inputmode, autocomplete, select, textarea, submit, required, yup, zod, react-hook-form
- Never lose what was typed: not after an error, not after a session that ended, not on going back. In long forms save by yourself and say when.
- Label above the field, always visible. One column. Ask only what is needed now; mark the optional ones if they are few.
- Check when leaving the field, not at each key; once it is wrong, check at each key, so that the error goes away as soon as it is right.
- Accept what people write: spaces in a card or phone number, capital letters in a mail, a comma or a point. Clean it in the code, do not refuse it.
- Do not disable the button to send without saying why: let it be pressed and show what is missing, with the focus on the first wrong field.
- Errors of the server come back beside their field; those without a field at the top of the form, near the button if it is long.
- The right keyboard: `type="email"`, `type="tel"`, `inputmode="numeric"` for codes, `inputmode="decimal"` for amounts. `type="number"` is wrong for codes and cards: it eats zeros and changes with the wheel.
- `autocomplete` with its standard words, no block on paste, no field “repeat the mail”.
- Up to about five choices show them all; over fifteen, with a search. Give a default only if it is right for most and does no harm.

## Messages when something goes wrong
kind: errors
when: error, message, toast, alert, notification, snackbar, catch, Something went wrong, onError, title, retry, failed
- Three things, in this order: what did not happen, why if it is known, what to do now. “The invoice was not sent: the address of the customer is missing. Add it and send again.”
- Say what is safe: “Your changes are saved” or “No money was taken” is what the user wants to know first.
- Not “Something went wrong”, “Invalid input”, “Error 500”. Not blame either: “Enter a date after 1 March”, not “You entered a wrong date”.
- Tell apart what can be tried again (network), what the user can correct (value), what needs others (permission: who can give it), what is our fault (say so, and give a short code for support).
- Place: beside the field, beside the part that failed, or a full page if nothing can be done. A message that disappears by itself only for good news: an error stays until it is read.
- A text of a library, of the database or in another language never reaches the screen. The technical part goes in the log with the same code.

## Words
kind: idiom
when: button, label, title, heading, text, copy, placeholder, tooltip, message, i18n, t(, dialog, menu
- A button says what happens, with verb and object: “Send invoice”, “Delete 3 files”. Not “OK”, “Yes”, “Submit”. In a dialog the buttons can be understood without reading the question.
- One word for one thing in the whole product, the one users say: not “customer”, “client” and “account” for the same.
- Capital only for the first word, no final point on buttons and titles, few exclamation marks.
- Say it in the positive: “Show archived” and not “Do not hide archived”. A switch says what is true when it is on.
- Near a recent time write how long ago; for what counts (payments, terms) the whole date with the year, and the zone if people are in several.
- Numbers with their unit and separators: “1,204 orders”, “2.3 MB”. One and many written right, never “1 file(s)”.
- A link says where it goes, not “click here”.
- Help is written where it is needed and before the mistake: the format of a code under the field, not in the error.

## Actions that do harm
kind: security
when: delete, remove, confirm(, destroy, modal, dialog, cancel, irreversible, publish, pay, send, bulk, undo, archive
- Best is a way back: do it and offer “Undo” for some seconds, or a bin for 30 days. Questions asked every time are confirmed without reading.
- A question only for what cannot be taken back or touches others. It says what, how many, and the consequence: “Delete the project Rome and its 214 files? This cannot be undone.”
- For the few worst ones ask to write the name.
- The harmful button is not the one that has the focus, is far from the usual one, and is not marked by red colour alone.
- For a choice of many say how far it goes: “20 on this page” or “all 1,340”.
- What is not permitted: hide it if this user will never have it, show it disabled with the reason if it could be. The server checks anyway.
- Closing a window with changes not saved: ask, with “Save”, “Discard”, “Stay”.

## Small screens and touch
kind: web
when: @media, viewport, 100vh, mobile, touch, hover, flex, grid, overflow, position: fixed, px, responsive, breakpoint, min-width
- Begin from 360 pixels, and check that at 320 nothing is lost. The page never scrolls sideways; a wide table does, in its own box.
- Things to touch: 44 to 48 pixels, at least 8 apart. The main action within reach of the thumb.
- Text in fields at least 16 px, otherwise iOS enlarges the page at each touch.
- `100vh` goes under the bar of the browser: `100dvh`. For screens with rounded corners `env(safe-area-inset-bottom)` with `viewport-fit=cover`.
- There is no hover: what appears only so does not exist. Put enriched hover inside `@media (hover: hover)`.
- The keyboard covers half of the screen: the field and its error must remain visible, and a fixed bar at the bottom must not cover them.
- In a flex or grid a long word pushes out everything: `min-width: 0` on the child, `overflow-wrap: anywhere` on texts of users.
- A component that lives in columns of different widths follows its container (`@container`) and not the window.
- Tables: keep the two columns that matter and the rest on opening, or fix the first column. Do not make text smaller to fit it in.

## Lists, search and tables
kind: idiom
when: table, list, filter, sort, search, pagination, scroll, virtual, row, select all, DataGrid, tabular-nums, columns
- Filters, sort, page and open tab are in the address: reloading, going back and sending the link give the same view.
- Going back from a detail gives the same point of the list, with the same filters.
- Say how many there are and which filters are on. Pages for work and comparison, endless scrolling only for browsing.
- Numbers to the right, with digits of the same width (`font-variant-numeric: tabular-nums`) and the same number of decimals. Text to the left.
- Long text cut with dots has a way to be read whole. Do not cut what distinguishes: two names that differ at the end look the same.
- Try with 0, 1, 2, 1000 rows, a name of 80 characters, no image, a value that is missing (a dash, not `null`, `NaN` or `Invalid Date`).
- The main action of a row is one and visible; the others in a menu.

## Fault or taste
kind: pitfalls
- A fault: a state without a screen, data lost, an action without an answer, an error that does not say what to do, something that cannot be reached on a phone, two words for the same thing.
- Taste: colours, roundness, shadows, a different layout that you would like more. Only if it departs from the components and values of the project.
- Before adding a colour, a size or a component look for the one that is there: the tenth kind of button is the finding.
- A page should have one main action. If three buttons shout, none does: that can be reported.
- Lines of text over about 75 characters are tiring; spaces not on the scale of the project (usually 4 or 8 px) are a small point, all of them together one finding.
