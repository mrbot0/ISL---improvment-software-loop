---
title: Third-party scripts
about: Scripts, styles and frames that a page loads from others: what they can do, how to pin or confine them, and how to prove it.
group: supply
cwe: 829, 830, 353
owasp: A03:2025, A08:2025
checked: 2026-12
---
A script loaded from another address is not a guest: it has the same rights as the code of the page. Whoever controls that address,
today or in three years, controls what your users see and type. The choice is between not loading it, fixing its content, and closing it in a frame.

## What goes wrong
kind: danger
- The script reads everything the page can read: fields of the form while they are typed, tokens in `localStorage`, the content of the account, and it can act with the session of the user. `HttpOnly` hides the cookie, not the actions.
- The address changes owner. It has happened with a well known polyfill service: the domain was sold, and more than a hundred thousand sites served the code of the buyer without having touched anything.
- A tag manager lets people who do not write code publish code in production, with no review and no trace in the repository.
- The one loaded brings others: from one line come five more hosts, chosen by the supplier.
- Data leave the page too: address, `Referer`, identifiers. With a mail address or a token in the URL, they go to every supplier.
- Severity: high on every page with a sign-in, critical where a card or a password is typed. For pages of payment PCI DSS 4 asks for an inventory of the scripts, a reason for each, and a way of noticing changes.

## How to recognise it in the code
kind: signs
when: <script src, script.src, createElement('script'), importScripts, import(, integrity, crossorigin, cdn.jsdelivr.net, unpkg.com, cdnjs, googletagmanager, gtag, gtm.js, fbq, hotjar, next/script, useScript, <iframe, importmap, esm.sh, polyfill, document.write, Integrity-Policy, wp_enqueue_script
- `<script src="https://…">` to another host without `integrity`, or with an address that has no version, `@latest`, or `@3`: the content may change at any time.
- `document.createElement('script')` with an address built from a variable, from the configuration in the database or from the query string: if somebody outside can write it, it is a script of theirs.
- Dynamic `import('https://…')`, `importScripts`, an import map that points to a CDN.
- Templates, content of a CMS or fields such as “custom HTML in the head”: whoever may edit them may run code for all the visitors.
- Third-party scripts in the common layout: they are then also on the pages of sign-in, payment, reset of the password and administration.
- `<iframe>` to others without `sandbox`, or with `allow-scripts allow-same-origin` on a page of the same origin: together they cancel the protection.
- References to services that no longer exist, or to a bucket or a subdomain that has been deleted: whoever takes that name serves the script.

## The safe way
kind: safe
when: integrity, crossorigin, sandbox, script-src, Content-Security-Policy, CDN, analytics, tag manager, widget, next/script, Referrer-Policy, self-host
- First question: is it needed, on this page? Most can be removed, or loaded only after a choice of the user.
- Best: bring it home. Install the package, let the bundler include it, serve it from your own origin. Then it is under the lock file and under review.
- If it has to come from a CDN: exact version and hash.
```html
<script src="https://cdn.example.com/lib@4.2.1/lib.min.js"
        integrity="sha384-…" crossorigin="anonymous"></script>
```
- Without `crossorigin` the browser cannot check a file of another origin and refuses it. Calculate the hash from the file you have examined, not from the page of the CDN.
- `integrity` protects that file only: not what it loads afterwards, and it cannot be used for scripts whose content changes by design (analytics, payments, chat).
- For those: a `Content-Security-Policy` with nonce, with the list of the hosts for `connect-src`, `frame-src` and `form-action`, so that at least the way out is limited.
- What does not need the page goes in a frame of another origin: `<iframe sandbox="allow-scripts" src="https://widget.example.net">`, with messages that check the origin.
- No third party on pages with passwords, cards, tokens in the address, administration. The script of the payment provider is the exception, loaded from their address as they ask.
- `Referrer-Policy: strict-origin-when-cross-origin` or stricter; no secrets and no personal data in addresses.
- Tag manager: few people with the right to publish, second factor, no free HTML tags, a review as for code.
- The header `Integrity-Policy: blocked-destinations=(script)` makes the browser refuse scripts without a hash where it is supported. Try it first with `Integrity-Policy-Report-Only`.

### for: javascript, typescript
A loader for the few that remain, with the addresses written in the code:
```js
const SCRIPTS = { chat: 'https://widget.example.net/v2/chat.js' };
export function loadThirdParty(name) {
  if (!Object.hasOwn(SCRIPTS, name)) throw new Error(`unknown script: ${name}`);
  const s = Object.assign(document.createElement('script'), { src: SCRIPTS[name], async: true });
  document.head.append(s);
}
```
Vite and webpack can write `integrity` on their own files through a plugin: useful when your bundle is served by a CDN you do not control.

### for: php
WordPress: `wp_enqueue_script` with a local file; for a remote one add `integrity` and `crossorigin` with the filter `script_loader_tag`. A field of the theme that prints HTML in the head belongs only to who has `unfiltered_html`.

### for: ruby
Rails: with import maps, `bin/importmap pin` downloads the file into `vendor/javascript` since importmap-rails 2; older versions pointed to a CDN. `javascript_include_tag` accepts `integrity:` and `crossorigin:`.

## How to prove it
kind: check
- List what is really loaded: open the page with the network panel or with Playwright, write down every host, and compare it with the list the project declares. The source does not show what a script loads afterwards.
- The same on the pages that matter most: sign-in, payment, administration. A host too many is a finding.
- Change one letter of the `integrity` in a test environment: the browser must refuse the file and the page must still work.
- Stop a supplier (block the host): the page must remain usable. If it goes blank, it also depends on the availability of others.
- A test in the pipeline that fails when `<script src=` to another host appears without `integrity` outside the declared exceptions.
- With the policy in `Report-Only`, read the reports for a few days before switching it on.

## What looks like it and is not
kind: not
- Scripts from your own CDN or bucket: they are yours, if the domain and the bucket are. Check who may write there.
- Files with `integrity` and an exact version from a public CDN: fine. Bringing them home is an improvement, not a repair.
- An iframe of another origin that receives no data: it cannot read the page. What it can still do is send the user elsewhere, if `sandbox` allows navigation of the top page.
- `rel="preconnect"` and `rel="dns-prefetch"`: they load no code.
