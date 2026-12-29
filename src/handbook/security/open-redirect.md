---
title: Open redirect
about: An address from outside where the application sends the person: after the sign-in, in links, in OAuth. How to accept only what is yours.
group: access
cwe: 601
owasp: A01:2025
checked: 2026-12
---
`/login?next=/orders` is useful and nearly every application has it. Without a check, the same parameter takes the person from your address,
which they trust, to a copy of your page made by somebody else. The checks written by hand fail on how browsers read an address.

## What goes wrong
kind: danger
- A link that starts with your domain ends on another: a page that asks for the password again “because the session has expired”.
- In OAuth and OpenID Connect a loose `redirect_uri` hands the code of access to others: there it is a theft of accounts, not a trick.
- Tokens or codes in the address, or in the fragment, go along with the redirect.
- In the browser `location = value` with `javascript:` runs code: it becomes cross-site scripting.
- On the server a redirect of your own helps to get round a check on addresses made by another service that follows it.
- Severity: low or medium by itself; high in a flow of sign-in that carries codes; critical if the `redirect_uri` of an authorisation server is not compared exactly.

## How to recognise it in the code
kind: signs
when: res.redirect, redirect(, redirect_to, redirect_back, RedirectResponse, HttpResponseRedirect, sendRedirect, redirect:, Response.Redirect, LocalRedirect, http.Redirect, header('Location, Location:, window.location, location.href, location.assign, location.replace, router.push, navigate(, returnUrl, return_to, callbackUrl, redirect_uri, RelayState, query.next, params[:next], next=, returnTo
- A value of the request that reaches a redirect: parameters `next`, `returnUrl`, `continue`, `url`, `RelayState`, the header `Referer`, `Host` used to compose an address.
- Checks that let through:
  - `startsWith('/')`: `//evil.example` and `/\evil.example` are other sites for a browser.
  - `startsWith('https://shop.example')`: also `https://shop.example.evil.example` and `https://shop.example@evil.example`.
  - `includes('shop.example')`: also `https://evil.example/?shop.example`.
  - `endsWith('shop.example')`: also `notshop.example`.
- An address parsed by one library and used by another: Python and Go see no host in `/\evil.example`, the browser does. Tabs and line breaks inside are ignored by the browser.
- Redirects in the browser: `window.location = new URLSearchParams(location.search).get('next')`.
- Short links and counters of clicks that take the destination in the parameter instead of an identifier.

## The safe way
kind: safe
when: next, returnUrl, redirect, IsLocalUrl, url_has_allowed_host_and_scheme, url_from, allowlist, origin, callback, redirect_uri
- Best: no address from outside. Keep the page of return in the session, or accept a word (`orders`) and look for its path in a map.
- If a path is needed: a text that starts with exactly one `/`, not followed by `/` or `\`, without backslashes, spaces and control characters. Anything else goes to the default page, without an error.
- If other sites are needed: parse the address, `https` only, compare the whole host (or origin) with a list written in the settings. Never compare pieces of text.
- Send the result of the check, not the original value read a second time.
- OAuth: the `redirect_uri` is compared character by character with those registered, no wildcards and no prefixes; `state` or PKCE on every request.
- For links written by users, a page in between that shows the destination, or a destination kept on the server with an identifier or a signature.
- No tokens in an address that is followed by a redirect.

### for: javascript, typescript
```js
export function localPath(value, fallback = '/') {
  return typeof value === 'string' && /^\/(?![/\\])[^\u0000-\u0020\\]*$/.test(value) ? value : fallback;
}
const ALLOWED = new Set(['https://shop.example', 'https://help.example']);
const url = URL.parse(value);                       // null if it is not an address; Node 22.1+
const target = url && ALLOWED.has(url.origin) ? url.href : '/';
```
Do not rebuild a path from `new URL(value, base).pathname`: from `/.//evil.example` it gives `//evil.example`. The same function goes before `router.push`, `navigate` and `location.assign`: some of them accept complete addresses. In Auth.js the check is in the callback `redirect`.

### for: python
```python
if not url_has_allowed_host_and_scheme(target, allowed_hosts={request.get_host()}, require_https=request.is_secure()):   # Django
    target = "/"
```
Flask and FastAPI have none: `re.fullmatch(r"/(?![/\\])[^\x00-\x20\\]*", target or "")`. `urlparse(target).netloc == ""` is not enough: `/\evil.example` passes.

### for: java, kotlin, scala, groovy
```java
private static final Pattern LOCAL = Pattern.compile("/(?![/\\\\])[^\\x00-\\x20\\\\]*");
String target = next != null && LOCAL.matcher(next).matches() ? next : "/";
```
In Spring `return "redirect:" + next` is the same thing as `sendRedirect`. After the sign-in `SavedRequestAwareAuthenticationSuccessHandler` returns to the page kept in the session; `setTargetUrlParameter` opens the hole again.

### for: csharp, fsharp, vbnet
```csharp
return Url.IsLocalUrl(returnUrl) ? LocalRedirect(returnUrl) : RedirectToAction("Index", "Home");
```
`LocalRedirect` raises an exception by itself if the address is not local. In minimal APIs `Results.LocalRedirect`. `Redirect(returnUrl)` checks nothing.

### for: go
```go
var local = regexp.MustCompile(`^/[^\x00-\x20\\]*$`)
if !local.MatchString(next) || strings.HasPrefix(next, "//") { next = "/" }
http.Redirect(w, r, next, http.StatusSeeOther)
```
`url.Parse(next)` with an empty `Host` is not enough: `/\evil.example` has none.

### for: php
```php
$next = $_GET['next'] ?? '/';
if (!is_string($next) || !preg_match('#\A/(?![/\\\\])[^\x00-\x20\\\\]*\z#', $next)) { $next = '/'; }
header('Location: ' . $next, true, 303); exit;
```
Laravel: `redirect()->intended('/')` uses the session and is safe; `redirect($request->next)` and `redirect()->away()` are not.

### for: ruby
```ruby
redirect_to url_from(params[:next]) || root_path   # Rails 7+: nil if it is another host
```
Rails 7 raises on other hosts if `raise_on_open_redirects` is on (new defaults); look for `allow_other_host: true` with a value from outside.

## How to prove it
kind: check
when: test, security, redirect, login, next, returnUrl
- A table in the test. Good: `/orders`, `/orders?page=2#top`. To be refused: `//evil.example`, `/\evil.example`, `\/evil.example`, `https://evil.example`, `https:evil.example`, `/` followed by a tab and `/evil.example`, `javascript:alert(1)`, a list, an empty text, `https://shop.example.evil.example`, `https://shop.example@evil.example`.
- Look at the `Location` header of the answer, and once with a real browser: the host at the end must be yours.
- The whole flow: open a protected page, sign in, arrive on that page. It is the function that a hasty repair breaks.
- For OAuth: a `redirect_uri` with one more character, another path, another port is refused with an error page and without a redirect.

## What looks like it and is not
kind: not
- Redirects to constants, to names of routes, to paths built from an identifier: `res.redirect('/orders/' + order.id)`.
- An address read from the settings or from a table that only administrators write.
- `Referer` used to go back in a framework that compares the host (`redirect_back_or_to` with `allow_other_host: false`).
- External links shown as links, where the person sees where they go.
