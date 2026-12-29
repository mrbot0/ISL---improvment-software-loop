---
title: Realtime connections
about: WebSocket, Server-Sent Events and rooms: who may connect, who may listen to what, sizes and duration, and how to test it.
group: access
cwe: 1385, 862, 639, 770, 613, 598
owasp: A01:2025, API1:2023, API4:2023, API5:2023
checked: 2026-12
---
A request is checked and is over. A connection is checked once and lasts for hours: in the meantime rights change, sessions end, and
messages of every kind pass through it. And the browser does not apply to WebSocket the rules it applies to `fetch`.

## What goes wrong
kind: danger
- Any site can open a WebSocket to yours: CORS does not apply. If the cookie is enough to be recognised, a page of strangers reads and writes in the place of the user who visits it.
- Everybody listens to everything: the client asks to enter `room:42` or `orders:*`, and the server puts it in.
- The handler of the message does not check: whoever is connected can send `admin.deleteUser`, because “in the interface the button is not there”.
- The connection survives: password changed, account closed, person removed from the group, and the messages go on arriving.
- One client with messages of 100 MB, thousands of open connections, or one that does not read and lets its queue grow in the memory of the server.
- Severity: high for messages of others or actions with the session of others; critical if functions of administration can be reached; medium for consumption.

## How to recognise it in the code
kind: signs
when: new WebSocket(, WebSocketServer, ws.on(, wss, socket.io, io.on(, socket.join, io.to(, emit(, CheckOrigin, websocket.Upgrader, websocket.Accept, @app.websocket, websockets.serve, WebsocketConsumer, group_add, SimpMessagingTemplate, setAllowedOrigins, @MessageMapping, @ServerEndpoint, MapHub, AddToGroupAsync, ActionCable, stream_from, check_origin, handle_in, Broadcast::channel, EventSource, text/event-stream, SseEmitter, subscribe(
- `CheckOrigin: func(…) bool { return true }`, `InsecureSkipVerify: true`, `setAllowedOrigins("*")`, `check_origin: false`, `disable_request_forgery_protection`: the check of the origin switched off to make it work.
- A server that never looks at `Origin`: `ws`, Starlette, FastAPI and Reverb with `allowed_origins => ['*']` let everybody in unless somebody writes the check.
- In socket.io the option `cors` covers only the requests of long polling: WebSocket passes without it.
- `socket.join(msg.room)`, `stream_from "chat_#{params[:id]}"`, `Groups.AddToGroupAsync(id, name)` with a name chosen by the client and no question about who is asking.
- The token in the address (`?token=`): it remains in the logs of the proxies.
- `io.emit` or a broadcast of the whole object to all, which each client then filters.
- No maximum of the size, no limit on messages per second, no end of the connection when nobody answers.
- In an SSE stream, text of the user written after `data: ` as it is: a new line in it starts another field, or another event.

## The safe way
kind: safe
when: websocket, origin, room, channel, subscribe, upgrade, ticket, heartbeat, maxPayload, backpressure, bufferedAmount, reconnect, presence, broadcast
- At the opening: `Origin` in a list, identity, limit of connections for person and for address. Refuse before the upgrade, with 401 or 403.
- Identity: the cookie of the session (`SameSite=Lax` or `Strict`) together with the check of `Origin`; or a ticket asked for with an ordinary request, valid for one use and thirty seconds; or the token in the first message, with a few seconds to send it.
- At each subscription: may this person read this object? The name of the channel is built by the server from an identifier it has checked, with the tenant from the session.
- For each message: a closed list of types, a scheme for each type, the same function of permission as the ordinary API. What has no handler closes the connection.
- During: when a session is revoked or a right changes, an internal event closes the connections or takes them out of the rooms. As a second wall, check again every few minutes, and close when the token expires.
- What is sent is prepared for who receives it, with the fields that person may see. When it differs from person to person, send only “object 42 has changed” and let each one read it through the API.
- Limits: size of a message (some KB), messages per second, number of subscriptions, ping with a time to answer, and a maximum of the outgoing queue beyond which the slow client is closed.
- `wss://` always. After a reconnection the client reads again the state from the API, and does not count on having received everything.

### for: javascript, typescript
```js
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 }); // the default is 100 MiB
server.on('upgrade', async (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const user = ORIGINS.has(req.headers.origin) ? await sessionOf(req).catch(() => null) : null;
  if (!user) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
  wss.handleUpgrade(req, socket, head, (ws) => { ws.user = user; wss.emit('connection', ws, req); });
});
```
socket.io: check the origin in `allowRequest`, identity in `io.use`, limit in `maxHttpBufferSize` (1 MB by default).

### for: python
`websockets`: `serve(handler, origins=[…], max_size=16384)`. FastAPI: compare `websocket.headers.get("origin")` and close with 1008 before `accept()`; dependencies made for HTTP, such as `HTTPBearer`, do not work there. Django Channels: `AllowedHostsOriginValidator(AuthMiddlewareStack(…))`, and the permission in `connect` and in `receive_json`.

### for: java, kotlin, scala
Spring: `setAllowedOrigins("https://app.example.com")`; the default is the same origin. The rules on destinations with `@EnableWebSocketSecurity` and an `AuthorizationManager<Message<?>>`: `simpSubscribeDestMatchers` and `simpDestMatchers`, with `anyMessage().denyAll()` at the end. Size with `setMessageSizeLimit`.

### for: csharp, fsharp
SignalR: `[Authorize]` on the hub and on the methods; `AddToGroupAsync` only after the check; `CloseOnAuthenticationExpiration = true` (.NET 6+); `MaximumReceiveMessageSize` left small. Bare WebSocket: `WebSocketOptions.AllowedOrigins`.

### for: go, rust
gorilla: do not touch `CheckOrigin`, whose default is the same host, or use a list; `SetReadLimit`, `SetReadDeadline` renewed at every pong. coder/websocket: `OriginPatterns`. axum: read `Origin` before `on_upgrade`, `.max_message_size(16 * 1024)`.

### for: ruby, php, elixir
Action Cable: `allowed_request_origins`, `reject_unauthorized_connection` in the connection, `reject` in `subscribed`, `stream_for record` found among those of the user. Laravel: private channels with a function in `routes/channels.php` that answers yes or no; `allowed_origins` in Reverb. Phoenix: `check_origin` with the list, permission in `join/3` and again in `handle_in/3`.

## How to prove it
kind: check
- Open the connection with `Origin: https://example.org` and a valid cookie: refused. Without a cookie: refused.
- With user A subscribe to a channel of B, by name, with a wildcard, with the identifier of another tenant: an error, and no message arrives while B works.
- Send each type of message as an ordinary user, including those of administration, and one that does not exist.
- With the connection open revoke the session, change the role, expel from the group: within the time that was declared nothing arrives any more.
- A message larger than the limit, a thousand in a second, a client that connects and never reads: the server closes, and its memory stays flat.
- For SSE, a text with `\n\nevent: admin\ndata: x`: a single event arrives, with the text inside.

## What looks like it and is not
kind: not
- A public channel (prices, scores) without identity: right, if it only sends. The limits remain.
- No check of `Origin` where the identity is only a token in the first message, never a cookie: another site does not have the token. The check costs one line all the same.
- Connections from programs without `Origin`: outside the browser the header can be invented, it protects users, not the server. Identity is needed in any case.
