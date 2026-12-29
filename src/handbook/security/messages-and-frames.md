---
title: Messages between windows, frames and openers
about: postMessage, iframes and sandbox, window.opener, WebSocket origins, bridges of WebView, Electron and extensions: who is speaking, and what they may ask.
group: browser
cwe: 346, 940, 1385, 1022, 749
owasp: A01:2025
checked: 2026-12
---
Pages of different origins are kept apart by the browser, except where the code opens a door on purpose: a listener of messages, a frame,
a socket, a bridge towards the application. Behind each door the same question is missing: who sent this?

## What goes wrong
kind: danger
- A listener of `message` that does not look at the sender obeys any page that has a reference to the window: whoever opened it or put it in a frame. If the listener writes HTML, changes the address or returns a token, it is cross-site scripting or theft of the session.
- `postMessage(token, '*')`: if the window meanwhile went to another address, the token goes there.
- A frame of others, without limits, can take the whole page elsewhere, open windows, ask for permissions in your name.
- WebSocket: the browser sends the cookies and applies no CORS. Without a check of `Origin` on the server any site opens the socket of the user and reads what passes.
- WebView, Electron, extensions: a function exposed to the page can be called by every page loaded there, also by a banner in a frame. From a web fault one gets to the device.
- Severity: high or critical where a session, a file of the machine or a command can be reached; low for a message that changes a height.

## How to recognise it in the code
kind: signs
when: postMessage, addEventListener('message', onmessage, event.origin, e.origin, targetOrigin, MessageChannel, BroadcastChannel, <iframe, sandbox=, allow-same-origin, srcdoc, window.open, window.opener, noopener, WebSocket, checkOrigin, CheckOrigin, setAllowedOrigins, allowed_request_origins, addJavascriptInterface, WKScriptMessageHandler, contextBridge, ipcMain, nodeIntegration, onMessageExternal, externally_connectable, socket.io
- A listener of `message` without `event.origin`, or with `includes`, `indexOf`, `endsWith`, `search`, a regular expression without anchors.
- `event.data` used as HTML, as an address, as a name of a function, as options to be merged.
- `'*'` as second argument of `postMessage` with something private.
- `sandbox="allow-scripts allow-same-origin"` with content of your own origin: that content can take the attribute away by itself.
- `srcdoc` or `blob:` with HTML of the users and without `sandbox`: they have your origin.
- `window.open(url)` towards other sites without `noopener`; links with `rel="opener"`.
- Acceptance of sockets that always says yes: `CheckOrigin: func(r *http.Request) bool { return true }`, `cors: { origin: '*' }`, `setAllowedOrigins("*")`, `disable_request_forgery_protection = true`.
- `webPreferences: { nodeIntegration: true, contextIsolation: false }`; a preload that exposes `ipcRenderer` whole.

## The safe way
kind: safe
when: postMessage, origin, iframe, sandbox, noopener, WebSocket, bridge, channel, preload, embed, widget
- Receiving: compare `event.origin` with `===` against a complete origin, and `event.source` with the window you expect. Then check the form of the data with a schema, and do only what is in a list of actions.
- A frame with `sandbox` and without `allow-same-origin` has origin `null`: recognise it by `event.source === frame.contentWindow`, never by accepting `null`.
- Sending: always the exact origin of the receiver. For a long conversation pass a port of a `MessageChannel` after the first message checked.
- Frames of others: `sandbox` with only what is needed, `allow` for the permissions, `referrerpolicy`. HTML of the users: on another domain, or `sandbox=""`.
- Windows towards others: `rel="noopener"` (already the behaviour of `target="_blank"` in current browsers) and `noopener` in `window.open`. `Cross-Origin-Opener-Policy: same-origin` cuts the tie from both sides.
- Sockets: compare `Origin` with a list before accepting, then ask for a token of the session in the first message, and check the permission for each subscription, not only at the opening.

### for: javascript, typescript
```js
const PARTNER = 'https://widget.example';
window.addEventListener('message', (event) => {
  if (event.origin !== PARTNER || event.source !== frame.contentWindow) return;
  const m = Message.safeParse(event.data);            // zod
  if (m.success && m.data.type === 'resize') frame.style.height = `${m.data.height}px`;
});
frame.contentWindow.postMessage({ type: 'init', locale }, PARTNER);
```
In React remove the listener in the cleanup of the effect. The package `ws` checks nothing: compare `req.headers.origin` in the `upgrade` event and close with `socket.destroy()`. In socket.io `cors.origin` does not stop connections that are only WebSocket: use `allowRequest`. Electron: `contextIsolation: true`, `sandbox: true`, one exposed function for each action, and in `ipcMain.handle` a check of `event.senderFrame.url`; `setWindowOpenHandler` and `will-navigate` that refuse addresses not foreseen. Extensions: `sender.id`, `sender.origin`, short `externally_connectable`.

### for: python
Django Channels: `AllowedHostsOriginValidator(AuthMiddlewareStack(URLRouter(…)))`. FastAPI and Starlette: `CORSMiddleware` does not see sockets, so compare `websocket.headers.get("origin")` before `accept()`. The package `websockets`: `serve(…, origins=[…])`.

### for: java, kotlin
Spring: `registry.addHandler(h, "/ws").setAllowedOrigins("https://app.example")`; for STOMP, rules on the messages too, not only on the opening. Android: `addJavascriptInterface` is seen by every frame of every page loaded: use `WebViewCompat.addWebMessageListener(view, "bridge", setOf("https://app.example"), listener)`, load only your own addresses, leave `allowFileAccess` off.

### for: swift, objc
In `userContentController(_:didReceive:)` check `message.frameInfo.isMainFrame` and `message.frameInfo.securityOrigin.host` before acting. In `decidePolicyFor` allow only the hosts foreseen, and open the others in the browser.

### for: csharp, fsharp, vbnet
SignalR follows CORS for its first request, not for a direct socket: set `WebSocketOptions.AllowedOrigins`. In WebView2 check `args.Source` in `WebMessageReceived`; do not expose with `AddHostObjectToScript` objects that touch files or processes.

### for: go
gorilla/websocket: leave `CheckOrigin` nil (it compares with the host), or give a list. `coder/websocket`: `AcceptOptions{OriginPatterns: []string{"app.example"}}`, never `InsecureSkipVerify: true` in production.

### for: ruby, php
Action Cable: `config.action_cable.allowed_request_origins`, and `reject` in the channel when the object does not belong to who asks. Laravel Reverb: `allowed_origins` is `*` until it is changed, and private channels need an authorisation in `routes/channels.php`.

### for: dart
In `webview_flutter` a `JavaScriptChannel` does not say who writes: load only your own pages and refuse the others in `onNavigationRequest`.

## How to prove it
kind: check
when: test, security, iframe, websocket, message, electron, webview
- In a browser test send `window.postMessage({ type: 'resize', height: 1 }, '*')` from a page of another origin: nothing happens. From the right origin it works.
- Data of the wrong form from the right origin: ignored, without an error that stops the page.
- Socket: open with `Origin: https://evil.example` and a good cookie: refused with 403 before the acceptance. Without a session: refused. Subscription to the object of another person: refused.
- Frame with HTML of the users: a script inside does not read `parent.document` nor the cookies of the site.
- Electron: in the console of the page `typeof require` and `typeof process` are `undefined`; the exposed object has only the functions foreseen.
- Search all the listeners of `message`, those of the libraries for widgets and payments too.

## What looks like it and is not
kind: not
- Workers, `MessagePort` and `BroadcastChannel` between pages of your own origin: the browser does not let others in. Check only the form.
- `postMessage(…, '*')` with data that are not private (a height, “ready”): a low point.
- `target="_blank"` without `rel` in links written in HTML: current browsers behave as with `noopener`.
- Sockets between servers, or with a token in the first message and no cookies.
