---
title: Sessions and cookies
about: How a signed-in user is remembered: attributes of the cookie, renewal at sign-in, expiry, real sign-out, sessions kept in the client.
group: identity
cwe: 384, 613, 614, 1004, 1275, 565
owasp: A07:2025, A02:2025
checked: 2026-12
---
After sign-in the session is the password: who has the identifier is the user. It has to be impossible to guess, hard to read
from a page or a network, changed when rights change, and dead when somebody signs out.

## What goes wrong
kind: danger
- Fixation: the identifier given before sign-in stays valid after it. Who planted it in the browser of another is then inside the same account.
- Theft: a script in the page reads a cookie without `HttpOnly`, or a token in `localStorage`. Without `Secure` it travels readable on the first `http://` request.
- Sign-out that only deletes the cookie: the copy taken earlier works until it expires, sometimes for ever.
- A session kept in the client and signed with a key that is in the repository can be written by anybody: `admin: true`.
- After a password change the old sessions go on: the thief is still in, and the owner believes to be safe.
- Severity: critical if sessions can be forged, high for fixation or sessions that cannot be ended, medium for a missing attribute when no other hole is known.

## How to recognise it in the code
kind: signs
when: Set-Cookie, setcookie, res.cookie, express-session, cookie-session, req.session, SESSION_COOKIE_SECURE, SECRET_KEY, HttpSession, JSESSIONID, addCookie, CookieOptions, SlidingExpiration, http.SetCookie, http.Cookie, gorilla/sessions, session_start, session_regenerate_id, session.cookie_httponly, session_store, reset_session, localStorage.setItem, document.cookie, SameSite, httpOnly: false, secure: false
- No renewal of the identifier where the user is written into the session, or where rights are raised.
- `secret: 'keyboard cat'`, `SECRET_KEY = 'dev'`, a default used when the variable is missing.
- `Domain=.example.com`: every subdomain, also the forgotten or outsourced one, can read the cookie and set one with the same name.
- `SameSite=None` without a real need to be embedded in other sites; without `Secure` browsers refuse it.
- Session identifier in the address (`;jsessionid=`, `?sid=`): it ends in logs, history and in the `Referer`.
- Role, price, tenant or `isAdmin` in a cookie that is plain, or only base64.
- Expiry only in the `Max-Age` of the cookie: the browser obeys, a copy does not. No limit on the server.
- Default store in memory (`MemoryStore` of express-session): it grows, and is lost at each restart.
- Pages with personal data without `Cache-Control: no-store`, or a cache in front that keeps an answer with `Set-Cookie` and gives it to the next one.

## The safe way
kind: safe
when: cookie, session, HttpOnly, Secure, SameSite, __Host-, logout, regenerate, expire, revoke, maxAge, remember
- `Set-Cookie: __Host-sid=…; Path=/; Secure; HttpOnly; SameSite=Lax`. The prefix `__Host-` makes the browser refuse the cookie if it has a `Domain`, another path or no `Secure`.
- `Lax` stops most forged requests, not all: a GET that changes data, a subdomain, an old browser. Keep the anti-CSRF token as well. `Strict` for administration.
- Identifier: at least 128 random bits from the generator of the system, meaning kept on the server. Store its SHA-256, not the value.
- Renew at sign-in, at the second factor, at every change of rights, and throw away what was there before.
- Two limits on the server: idle time (minutes for banking, a day for ordinary use) and absolute age. Long “remember me”: a separate token, renewed at each use, and a new sign-in for delicate things.
- Sign-out deletes the row on the server, then the cookie. Password change, second factor changed, account disabled: delete all the sessions of that user.
- Data kept in the client: encrypted and with an authentication code, with a short life, never a decision about rights. If it must be taken back, keep a version number in the user and compare it at each request.
- Behind a proxy that ends TLS the application must know that the request was `https`, or it will not set `Secure`: name the proxy that is trusted, not all.

### for: javascript, typescript
```js
app.set('trust proxy', 1);
app.use(session({ name: '__Host-sid', secret: env.SESSION_KEYS, store, resave: false, saveUninitialized: false,
  cookie: { secure: true, httpOnly: true, sameSite: 'lax', maxAge: 8 * 3600_000 } }));
req.session.regenerate((err) => { if (err) return next(err); req.session.userId = user.id; req.session.save(() => res.redirect('/')); });
```
Sign-out: `req.session.destroy`, then `res.clearCookie` with the same options. `cookie-session` signs and does not hide: anybody reads the content.

### for: python
Django: `SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True` (both are False by default); `login()` renews, `logout()` empties; a password change ends the other sessions, and `update_session_auth_hash` keeps the current one. Flask: the session is signed, not encrypted, and lives in the browser; set `SESSION_COOKIE_SECURE=True`, `SESSION_COOKIE_SAMESITE='Lax'`, and use a store on the server if it must be ended.

### for: java, kotlin
Spring Security changes the identifier at sign-in by itself: look for `sessionFixation().none()`. Spring Boot: `server.servlet.session.cookie.secure`, `.http-only`, `.same-site=lax`, `server.servlet.session.timeout`. Plain servlets: `request.changeSessionId()`, `session.invalidate()`, and tracking only by `COOKIE`.

### for: csharp
Cookie authentication: `Cookie.SecurePolicy = CookieSecurePolicy.Always`, `Cookie.SameSite`, `ExpireTimeSpan`. The ticket lives in the browser: to end it, a `SessionStore`, or the security stamp of Identity (`UpdateSecurityStampAsync`, checked every 30 minutes by default). Keep the Data Protection keys in a shared and protected place.

### for: go
```go
http.SetCookie(w, &http.Cookie{Name: "__Host-sid", Value: rand.Text(), Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
```
`rand.Text()` of `crypto/rand` (Go 1.24+) has at least 128 bits. With `scs`: `RenewToken` at sign-in, `Destroy` at sign-out. `gorilla/sessions` with a cookie store cannot be revoked.

### for: php
Before `session_start()`: `session_set_cookie_params(['secure' => true, 'httponly' => true, 'samesite' => 'Lax', 'path' => '/'])` and `session.use_strict_mode=1`. After sign-in `session_regenerate_id(true)`. Sign-out: `$_SESSION = []`, delete the cookie, `session_destroy()`.

### for: ruby
`reset_session` before `session[:user_id] =`. `config.force_ssl = true` marks the cookies `Secure`. The default store of Rails is an encrypted cookie in the browser: to end it use a store in the database, or keep a version of the user in it. Read `cookies.encrypted` or `cookies.signed`, never `cookies[:user_id]`.

## How to prove it
kind: check
when: test, cookie, session, logout
- Read the `Set-Cookie` header of the answer to the sign-in in a test, attribute by attribute.
- Keep the value from before sign-in: after it, a request with the old one is anonymous.
- Copy the cookie, sign out, send the copy: 401. The same after a password change made from another browser, and after the account is disabled.
- With a clock that can be moved, one minute after the idle limit and one after the absolute one: 401, even if the cookie is sent.
- Change one character of a session kept in the client: refused. Sign one with the default key of the repository: refused.
- Two requests from two users through the cache in the test environment: neither sees the page of the other.

## What looks like it and is not
kind: not
- Cookies without `HttpOnly` that scripts must read: the anti-CSRF token sent back in a header, language, theme. They must not give any right.
- Missing `Secure` in the configuration of development on `localhost`, if production has its own.
- `SameSite=None; Secure` in a widget or a sign-in made to live inside other sites: needed, so look for the anti-CSRF token.
