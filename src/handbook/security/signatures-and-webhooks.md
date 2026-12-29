---
title: Signatures and webhooks
about: Messages from other systems: verifying the signature on the bytes received, refusing old and repeated ones, signing what you send.
group: crypto
cwe: 345, 347, 294, 354
owasp: A08:2025, API10:2023
checked: 2026-12
---
A webhook is a door open on the internet that changes data without anybody signed in. The signature is its only lock, and it
is computed on bytes: whoever reads the JSON before checking no longer has them.

## What goes wrong
kind: danger
- Without a check, whoever knows the address says “paid”, “user cancelled”, “build approved”. Addresses are found in documentation, logs and code of the page.
- A true message recorded once and sent again a hundred times gives a hundred credits, or puts an old state back.
- The check is skipped when the header is missing or the secret is empty: an HMAC with an empty key can be computed by anybody.
- In what you send: without a signature the customer cannot tell your messages from others, and an address chosen by the customer makes your server call the internal network.
- Severity: critical when a message moves money or gives access; high when it changes data; medium when it only causes work.

## How to recognise it in the code
kind: signs
when: webhook, webhooks, X-Hub-Signature, X-Hub-Signature-256, Stripe-Signature, constructEvent, construct_event, X-Signature, X-Shopify-Hmac-Sha256, svix, createHmac, hmac.new, hash_hmac, HMACSHA256, HmacSHA256, hmac.New, OpenSSL::HMAC, express.raw, express.json, php://input, raw_post, csrf_exempt, skip_forgery_protection, callback_url
- A route called webhook, callback, notify, ipn, hook, without any comparison before the work.
- The signature computed on `JSON.stringify(req.body)`: order of the keys, spaces and numbers change, it fails now and then, and one day somebody removes it.
- `if (signature && !valid(…))`, `if secret:`: the check happens only when the sender wants it.
- Comparison with `===` or `==`, and in PHP with `==` on strings that look like numbers.
- `sha256(secret + body)` instead of HMAC: text can be added at the end without knowing the secret.
- The time not in what is signed, or not compared; the identifier of the event not recorded.
- Only the body signed: the same signature is good for another route, another method, another recipient.
- The body used to decide (amount, state) without asking the provider, when the event is only a notice.
- Verified after having written in the database, or in a job that comes later.

## The safe way
kind: safe
when: webhook, signature, hmac, timestamp, event id, idempotency, raw body, secret, verify, replay, retry
- Read the raw bytes, with a limit on their size; compute the HMAC-SHA256 of time and body; compare in constant time; only then read the JSON.
- Use the library of the sender (Stripe, GitHub, Svix) if there is one, with its tolerance on the time. By hand: refuse more than 5 minutes, in both directions.
- No secret configured: do not start. Header missing: 401, without explaining what is wrong.
- Two secrets accepted during a change. One for each sender and each environment.
- Save the identifier of the event in a table with a unique index, in the same transaction as the effect. Already there: answer 200 and do nothing.
- Events come twice, late and in the wrong order: read the present state from the provider, or compare the version or the time of the object before writing.
- Answer within a few seconds: save, answer, work later from a queue.
- With several parties, or when it must be proved who wrote it: asymmetric signature (Ed25519), algorithm and key chosen by you and not by the message. RFC 9421 says how to sign method, address, headers and digest of an HTTP request.

### for: javascript, typescript
```js
app.post('/hooks/acme', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => {
  const t = String(req.get('x-timestamp') ?? ''), sent = Buffer.from(String(req.get('x-signature') ?? ''), 'hex');
  const good = createHmac('sha256', SECRET).update(`${t}.`).update(req.body).digest();
  if (sent.length !== good.length || !timingSafeEqual(sent, good) || !(Math.abs(Date.now() / 1000 - Number(t)) < 300)) return res.sendStatus(401);
  save(JSON.parse(req.body)).then(() => res.sendStatus(204), () => res.sendStatus(500));
});
```
Register it before `app.use(express.json())`. Next.js: `await req.text()` in the route handler.

### for: python
```python
good = hmac.new(SECRET, f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
if not hmac.compare_digest(good.encode(), sent.encode()): abort(401)
```
`raw`: `request.get_data()` in Flask, `request.body` in Django, `await request.body()` in FastAPI. As text `compare_digest` raises on characters that are not ASCII: compare bytes. `@csrf_exempt` only on this view.

### for: java, kotlin
`@RequestBody byte[] body`, not an object. `Mac.getInstance("HmacSHA256")`, `MessageDigest.isEqual(good, HexFormat.of().parseHex(sent))`, and catch the error of the conversion as a refusal. In Spring Security open the route and switch CSRF off only for it.

### for: csharp
Read `Request.Body` into a `MemoryStream` before the model binding (`Request.EnableBuffering()` if others read it after). `HMACSHA256.HashData(key, bytes)` and `CryptographicOperations.FixedTimeEquals`.

### for: go
```go
raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256<<10))
mac := hmac.New(sha256.New, secret); fmt.Fprintf(mac, "%s.", t); mac.Write(raw)
if !hmac.Equal(mac.Sum(nil), sent) { http.Error(w, "", 401); return }
```

### for: php
`$raw = file_get_contents('php://input');`, `hash_equals(hash_hmac('sha256', "$t.$raw", $secret), (string) $sent)`. The computed one goes first. Laravel: `$request->getContent()`, and the exception to CSRF only for this address.

### for: ruby
`request.raw_post`, `OpenSSL::HMAC.hexdigest('SHA256', secret, "#{t}.#{raw}")`, `ActiveSupport::SecurityUtils.secure_compare`. `skip_forgery_protection only: :receive`.

## When you are the one who sends
kind: safe
when: webhook, callback_url, subscription, deliver, endpoint, retry, target_url, notify
- Sign time, identifier and body with a secret for each customer, shown once and changeable, and write an example of verification in the documentation.
- The address of the customer is an address from outside: only `https`, resolved and compared with private networks at the moment of the connection, no redirects followed, a time limit of 5 to 10 seconds, an answer read up to a few KB.
- Do not send secrets or whole records: identifier and kind, and the customer reads the rest with a key.
- Retry with growing waits, the same identifier each time, and stop after some days with a notice.
- Do not show the customer the full answer of the receiving server or the error of the network: it would be a way of looking into yours.

## How to prove it
kind: check
when: test, webhook, signature, replay
- With a secret of the test: right signature 200; without header, changed body, changed time, another secret, signature shorter, signature with strange characters: 401, never 500.
- Time of 10 minutes ago with a right signature: 401.
- The same event twice, and twice together: one effect only. Look at the rows, not at the answer.
- An event with the state “created” that arrives after “paid” does not go back.
- A body with spaces and with the keys in another order: accepted if signed that way.
- Start without the secret: the program refuses to start.

## What looks like it and is not
kind: not
- Senders that do not sign: a long random word in the address, over `https`, plus a call to the provider to read the fact again. Weaker, sometimes the only way.
- A list of addresses of the sender as an addition. Alone it is not enough: many share those networks.
- Verification done by the gateway before (API Gateway, EventBridge), if the function cannot be called in another way.
