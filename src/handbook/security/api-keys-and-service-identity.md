---
title: API keys and the identity of services
about: Programs that call programs: making, storing, limiting and changing keys, and doing without them with identities given by the platform.
group: identity
cwe: 798, 287, 522, 306, 272
owasp: A07:2025, API2:2023
checked: 2026-12
---
A person signs in and goes away; a program holds its key for years, in many copies, and nobody notices who else uses it. What
matters is how little a key can do, how fast it can be changed, and whether it is needed at all.

## What goes wrong
kind: danger
- One key for everything and everybody: when it leaks nobody knows where from, and changing it stops all the customers at once, so it is not changed.
- A table of keys stored readable: one dump is access to the data of every customer.
- “It is on the internal network” taken as identity: one compromised service, or a request that a public service can be made to send, reaches all the others.
- A key in the address is written in the logs of every proxy, in the history and in the `Referer`.
- A key of a person used by a program: the person leaves, and either the program stops or the access of that person stays.
- Severity: critical for a key with full rights that is public, or internal calls open to all that change data; high for keys stored readable or without an end; medium for keys without limits of scope.

## How to recognise it in the code
kind: signs
when: api_key, apiKey, X-API-Key, x-api-key, Authorization: Bearer, client_credentials, service_account, serviceAccount, GOOGLE_APPLICATION_CREDENTIALS, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AZURE_CLIENT_SECRET, StaticCredentialsProvider, AddApiKey, HasAPIKey, HTTPBearer, APIKeyHeader, internal-token, X-Internal-Token, mTLS, spiffe, personal_access_token, sanctum
- `WHERE api_key = ?` on a readable column; `if (key === process.env.API_KEY)` as the only door of a service with many callers.
- `?api_key=` or `?token=` in addresses, also in examples of the documentation.
- `if (req.ip.startsWith('10.'))`, `if (req.headers['x-internal'])`: network or header as identity.
- Key without owner, date of creation, end, last use, list of what it may do.
- The secret of a cloud account in a variable where the platform could give a temporary identity.
- The tenant taken from the request while the key belongs to another: the key is good, the object is not checked.
- A secret key in a page or an app. There only a publishable one may stay, with limits by site and by function.

## Keys that you give to others
kind: safe
when: api_key, apiKey, token, hash, prefix, scope, expires, rotate, revoke, last_used, header
- Form `myapp_live_` + identifier + `_` + 32 random bytes: the prefix lets people and leak scanners recognise it, the identifier finds the row without a search on the secret.
- In the table: identifier, SHA-256 of the secret, owner, scopes, created, expires, last used, revoked. Show the whole key once.
- SHA-256 is enough because the key is random; a slow function here only makes each call slower.
- Compare the hashes in constant time, then look at revoked, expiry, scope, tenant, and at the object asked for.
- Scopes small and by default read only; limits on rate and spending for each key; if the customer can, a list of addresses.
- Two valid keys for each owner, so that one is changed while the other works. A notice before the end; a button that kills a key at once, everywhere, within a minute.
- Accept it only in a header. Record identifier and owner in the log, never the key.
- Public repositories are searched for known prefixes: register yours, and have a procedure for the notice that arrives.

### for: javascript, typescript
```js
const [, , id, secret] = key.split('_'); const row = await keys.byId(id);
const good = row && timingSafeEqual(createHash('sha256').update(secret).digest(), row.hash);
if (!good || row.revokedAt || row.expiresAt < new Date()) throw new Unauthorized();
```
Secret in `hex`, so that it has no `_`. `row.hash` is a Buffer of 32 bytes: `timingSafeEqual` throws if the lengths differ.

### for: python
`secrets.token_hex(32)` to make it, `hmac.compare_digest(hashlib.sha256(secret.encode()).digest(), row.hash)` to compare. DRF: the built-in `TokenAuthentication` stores the token readable and without an end: prefer `djangorestframework-api-key` or `django-rest-knox`, which keep a hash.

### for: java, kotlin
A `OncePerRequestFilter` that builds the `Authentication` with the scopes as authorities, before `AuthorizationFilter`; `MessageDigest.isEqual` for the comparison. In the stateless chain `SessionCreationPolicy.STATELESS`.

### for: csharp
An `AuthenticationHandler<T>` with its own scheme, not an `if` in each controller; `CryptographicOperations.FixedTimeEquals`. The scopes become claims, and policies read them.

### for: go
`id, secret, ok := strings.Cut(rest, "_")`, then `subtle.ConstantTimeCompare(sum[:], row.Hash) != 1` refuses. Put owner and scopes in the context with a key of a private type.

### for: php
Laravel Sanctum stores the hash; give the abilities (`createToken('ci', ['orders:read'])`), set `expiration` in `config/sanctum.php` (none by default), and check with `tokenCan`.

### for: ruby
`authenticate_or_request_with_http_token`, a column `key_digest` with a unique index, `ActiveSupport::SecurityUtils.secure_compare`. Never `find_by(api_key: params[:api_key])`: a readable column and a key in the address.

## Programs of your own
kind: safe
when: service account, workload identity, oidc, iam, role, mtls, spiffe, client_credentials, managed identity, federation, internal
- First the identity of the platform: role of the machine or of the function, workload identity of the cluster, managed identity. Nothing to store, and it lasts an hour.
- From a pipeline to a cloud: OpenID Connect with a condition on repository, branch and environment. No permanent key in the settings.
- Between services: mutual TLS with certificates of a private authority, or signed tokens with the audience of the one called and a life of minutes. A token for service A is refused by service B.
- One identity for each service and environment, with the rights of that service. The internal network is a second wall, not a proof.
- A call made on behalf of a user carries both identities: the service that calls, and the user, in a signed token. A plain `user_id` in the body is worth nothing.
- If a permanent key is really needed: in the manager of the secrets, read when starting, changed by a job, with an alarm when it is used from a new place.

## How to prove it
kind: check
when: test, key, scope, revoke, 401
- Make a key with one scope and call one function of each other scope: 403. With the key of a customer ask for an object of another: 404 or 403.
- Revoke, then call: refused within the time promised, also by the instances that had it in a cache.
- Read the row in the database: the key is not there. Read the log of the test: neither.
- `?api_key=` with a good key: refused.
- Call every internal function from inside the network without identity: 401. With a token for another audience: 401.
- Change a key while a loop of calls is running: none fails.

## What looks like it and is not
kind: not
- Publishable keys (maps, analytics, payment forms) in a page: made for that. Look at the limits by site and function at the provider.
- Keys of an emulator or of a local container in the test configuration.
- A service without a check behind a mesh that requires mutual TLS and has a rule for who may call: ask to see the rule.
