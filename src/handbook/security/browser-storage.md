---
title: What is kept in the browser
about: Tokens, cookies, personal data and caches on the device of the user: where to keep them, for how long, what must not be believed when read back.
group: browser
cwe: 922, 312, 539, 1004, 614, 1275, 525
checked: 2026-12
---
What is saved in the browser is read by every script of the page, by who uses the computer afterwards, and by the user, who can also
change it. The faults: keeping there what should not be, keeping it after the end, believing what comes back.

## What goes wrong
kind: danger
- A token in `localStorage` or `sessionStorage` is read by any injected script and by any library loaded in the page, and used elsewhere until it expires. With an `HttpOnly` cookie an injected script can act in the page, but does not take the session away.
- A refresh token there is worth weeks or months.
- Personal data that remain after the sign-out: whole answers of the API saved by a state library, IndexedDB, pages kept by a service worker, drafts. On a shared computer the next person finds them.
- Role, price, “has paid”, limits of a trial read from the browser and believed.
- Text read from the storage and put in the page as HTML: cross-site scripting that comes back at each visit.
- Cookies without `Secure`, `HttpOnly`, `SameSite`, or with a `Domain` so wide that every subdomain reads them.
- Severity: medium for a token in the storage of a page without other faults, high if it lasts long or if there is cross-site scripting; high when the server believes a value of the browser.

## How to recognise it in the code
kind: signs
when: localStorage, sessionStorage, indexedDB, document.cookie, js-cookie, setItem(, getItem(, persist(, redux-persist, AsyncStorage, caches.open, cache.put, cache.addAll, serviceWorker, res.cookie, set_cookie, setcookie, Set-Cookie, HttpOnly, httpOnly, jwtDecode, jwt_decode, access_token, refresh_token, SharedPreferences, UserDefaults, shared_preferences, Clear-Site-Data
- `localStorage.setItem('token', …)`, `persist` of the whole state, `cacheLocation: 'localstorage'` in the libraries for sign-in.
- `document.cookie = 'session=…'`: a cookie written by a script cannot be `HttpOnly`.
- `jwtDecode(token).role === 'admin'` used to decide something that the server does not check again.
- A service worker that puts every answer in the cache, `/api/me` included.
- A sign-out that deletes the token and nothing else, or that does not tell the server.
- `JSON.parse(localStorage.getItem(…))` without checking the form: an old or damaged value stops the page at every start.
- State of the page written by the server with more fields than those shown (`window.__STATE__`, `__NEXT_DATA__`, properties passed to a component of the client).

## The safe way
kind: safe
when: cookie, HttpOnly, SameSite, Secure, __Host-, session, token, refresh, logout, storage, cache, service worker, offline
- Session in a cookie: `Set-Cookie: __Host-sid=…; Path=/; Secure; HttpOnly; SameSite=Lax`. The prefix `__Host-` obliges to `Secure`, to `Path=/` and to no `Domain`: a subdomain cannot write it. Then protection from forged requests is needed on what writes.
- For a page with an external identity provider: a small server of your own that keeps the tokens and gives the page only the session cookie. If it is not possible: access token in memory, a few minutes long, refresh token that changes at every use.
- In the storage only what may be read by anybody: theme, language, open panels. For each other thing write how long it stays and who deletes it.
- Offline data: only those needed, with an expiry and the identifier of the account in the name; when the account changes, delete.
- Sign-out: invalidate on the server, delete the cookie with the same attributes, empty state, IndexedDB and caches, tell the other windows (`BroadcastChannel`), and answer with `Clear-Site-Data: "cache", "cookies", "storage"`.
- Answers with personal data: `Cache-Control: no-store`. The service worker keeps static files with a list, not everything.
- What comes back from the browser is input: check it with a schema, and recalculate on the server everything that decides.
- Encrypting in the browser with a key that is in the same browser protects from nobody.

### for: javascript, typescript
```js
res.cookie('__Host-sid', id, { path: '/', secure: true, httpOnly: true, sameSite: 'lax', maxAge: 8 * 3600_000 });
```
zustand: `persist(fn, { name, partialize: (s) => ({ theme: s.theme }) })`; redux-persist with a `whitelist`. `NEXT_PUBLIC_…` and `VITE_…` end in the file that everybody downloads: no secrets there. React Native: `AsyncStorage` is plain text; `expo-secure-store` or `react-native-keychain` for tokens. `sessionStorage` is copied into a window opened with an opener.

### for: python
```python
response.set_cookie("__Host-sid", sid, max_age=8 * 3600, path="/", secure=True, httponly=True, samesite="lax")
```
Django: `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`; `SESSION_COOKIE_HTTPONLY` and `Lax` are the defaults. Flask: the session is signed but not encrypted, who has the cookie reads it: no private data inside; `SESSION_COOKIE_SECURE` is off by default.

### for: java, kotlin
Spring Boot: `server.servlet.session.cookie.secure=true`, `http-only=true`, `same-site=lax`. By hand, `ResponseCookie.from(…)`. Android: tokens encrypted with a key of the Android Keystore, not in plain `SharedPreferences` (the class `EncryptedSharedPreferences` is deprecated); exclude the file from backups.

### for: csharp, fsharp, vbnet
`options.Cookie.HttpOnly = true; SecurePolicy = CookieSecurePolicy.Always; SameSite = SameSiteMode.Lax; Name = "__Host-app"`. Blazor WebAssembly runs in the browser: its settings and its code can be read by everybody.

### for: go
`http.SetCookie(w, &http.Cookie{Name: "__Host-sid", Value: id, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: 28800})`: a field left out is a protection left out.

### for: php
`session_set_cookie_params(['secure' => true, 'httponly' => true, 'samesite' => 'Lax'])` before `session_start()`. Laravel: `SESSION_SECURE_COOKIE=true`. Its cookies are encrypted, except those listed in `encryptCookies(except: …)`.

### for: ruby
`cookies.encrypted[:x] = { value: v, httponly: true, secure: true, same_site: :lax }`. The session in a cookie of Rails is encrypted, but remains valid after the sign-out if somebody has a copy: for heavy rights a session in the database.

### for: swift, dart
iOS: Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, not `UserDefaults`. Flutter: `flutter_secure_storage`, not `shared_preferences`.

## How to prove it
kind: check
when: test, security, cookie, logout, storage, browser
- After the sign-in, in a browser test: `Object.keys(localStorage)`, `sessionStorage`, `indexedDB.databases()`, `caches.keys()` and `document.cookie` have no tokens, no mail, no personal data.
- The `Set-Cookie` header of production has the attributes expected, on every answer that sets the cookie, renewals included.
- After the sign-out: storage empty, the back button shows nothing private, the old cookie sent again with `curl` gets 401.
- Sign in with another account in the same browser: nothing of the first one is seen, not even for a moment.
- Change role and price by hand in the storage: the server answers in the same way as before.
- Write `{` in place of each value kept: the page starts all the same.

## What looks like it and is not
kind: not
- Preferences without value in the storage, identifiers of an anonymous cart.
- The CSRF cookie readable by scripts: with the double submit it has to be.
- Public keys of services in the page (maps, payments with a publishable key), if they are limited by domain on the side of the service.
- A role read from the token only to show or hide a button, with the server that checks again.
