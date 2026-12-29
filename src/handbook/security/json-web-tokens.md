---
title: JSON Web Tokens
about: Checking a JWT completely: algorithm fixed by the server, key, issuer, audience, expiry, kind; and what to do when it must be taken back.
group: identity
cwe: 347, 345, 287, 321, 613
owasp: A07:2025, API2:2023
checked: 2026-12
---
A JWT is a note signed by somebody. The library can say that the signature is right; only you can say whether it is the signature
you wanted, on a note meant for you, still valid. Whatever is in the header was written by whoever sent the token.

## What goes wrong
kind: danger
- A signature that is not checked, or checked with an algorithm chosen by the token, lets anybody write the identity and the role they want.
- A short secret with HS256 can be found offline from a single token: words and names of the company fall in minutes.
- A token of the right issuer, but made for another application or another customer, is accepted when the audience is not compared.
- A token is valid until it expires: sign-out, a removed role, a stolen laptop change nothing before then.
- The content is only base64: whoever has the token reads names, addresses, internal identifiers.
- Severity: critical when a token can be forged or one of another application is accepted; high for tokens that never expire; medium for personal data inside.

## How to recognise it in the code
kind: signs
when: jwt.decode, jwt.verify, jwtDecode, jwt_decode, jsonwebtoken, jwtVerify, PyJWT, verify_signature, ParseUnverified, golang-jwt, parseClaimsJwt, parseClaimsJws, Jwts.parser, JwtDecoder, ReadJwtToken, TokenValidationParameters, ValidateAudience, SignatureValidator, RequireSignedTokens, JWT::decode, JWT_SECRET, HS256, RS256, jku, jwks
- Functions that only read: `jwt.decode` (JavaScript), `jwtDecode`, `ParseUnverified` (Go), `ReadJwtToken` (.NET), `verify_signature: False` (Python), `JWT.decode(token, nil, false)` (Ruby). Fine to look at the `kid`, never to know who is calling.
- Verification without the list of accepted algorithms. If an RSA public key is given as “secret” to a library that lets the token choose, HS256 with the public key as text passes.
- `none` accepted, or a branch that skips the check when the signature is missing.
- Secret written in the code, shorter than 32 bytes, or with a default (`process.env.JWT_SECRET || 'secret'`).
- `kid`, `jku`, `x5u` or `jwk` of the header used to find the key: an address to download from, a path of a file, a piece of a query.
- `iss` and `aud` not compared, `exp` not required (many libraries check it only if it is there), `ignoreExpiration`, tolerances of hours.
- The same key and no distinction for access, refresh, reset and invitation tokens: one can be used in place of another.
- Role and tenant read from a token that lasts days.

## The safe way
kind: safe
when: jwt, jws, algorithms, issuer, audience, exp, kid, jwks, refresh, revoke, access token
- Say what you accept: one algorithm (or two during a change), issuer, audience, required `exp`, and the kind (`typ`, for example `at+jwt`, or a claim of your own).
- Several services or parties: asymmetric keys (EdDSA, ES256, RS256 with 2048 bits or more) so that who verifies cannot sign. HS256 only when the same service does both, with 32 random bytes.
- Keys from a fixed address of the issuer. The `kid` is only a word looked up among the keys already known; unknown: read the list again at most once a minute, then refuse.
- Access tokens of 5 to 15 minutes. The refresh token is opaque, kept as a hash on the server, changed at each use; if an old one comes back, close the whole family.
- To take back at once: a version number in the user or a list of the `jti` ended, read at each request. If you need that everywhere, a session on the server is simpler.
- Permissions that matter are read from the database; the token says who it is, not everything they may do.
- For the pages of your own site prefer a session cookie `HttpOnly` to a token kept in `localStorage`. Never a token in an address.

### for: javascript, typescript
```js
const { payload } = await jwtVerify(token, JWKS, { algorithms: ['RS256'], issuer: ISSUER, audience: API, requiredClaims: ['exp', 'sub'] });
```
`JWKS = createRemoteJWKSet(new URL(fixed))` of `jose`, made once. With `jsonwebtoken`: `jwt.verify(token, key, { algorithms: ['RS256'], issuer, audience })`, version 9 or later.

### for: python
```python
claims = jwt.decode(token, key, algorithms=["RS256"], audience=API, issuer=ISSUER, options={"require": ["exp", "iss", "aud", "sub"]})
```
PyJWT; `PyJWKClient(url)` for the keys. `algorithms` is a list written in the code, never `jwt.get_unverified_header(token)["alg"]`.

### for: java, kotlin
Spring: `issuer-uri` checks signature, expiry and issuer, not the audience: add `spring.security.oauth2.resourceserver.jwt.audiences`, or a `JwtClaimValidator` on `aud`. jjwt 0.12+: `Jwts.parser().verifyWith(key).requireIssuer(iss).requireAudience(aud).build().parseSignedClaims(token)`; `parseUnsecuredClaims` and the old `parseClaimsJwt` take unsigned ones.

### for: csharp
`TokenValidationParameters` with `ValidIssuer`, `ValidAudience`, `ValidAlgorithms = ["RS256"]`, `ClockSkew = TimeSpan.FromSeconds(30)` (5 minutes by default). Alarm: `ValidateIssuer = false`, `ValidateAudience = false`, and a `SignatureValidator` that only returns the token: it turns the check off.

### for: go
```go
tok, err := jwt.ParseWithClaims(s, &claims, keyFor, jwt.WithValidMethods([]string{"RS256"}), jwt.WithIssuer(iss), jwt.WithAudience(aud), jwt.WithExpirationRequired())
```
golang-jwt v5: without `WithExpirationRequired` a token without `exp` never ends. Stop on `err`, and never use the claims before it.

### for: php
`JWT::decode($jwt, new Key($pem, 'RS256'))` of firebase/php-jwt 6 or later. It checks `exp` and `nbf` when they are there: compare `iss`, `aud` and the presence of `exp` by hand, with `===`.

### for: ruby
`JWT.decode(token, key, true, algorithm: 'RS256', iss: ISS, verify_iss: true, aud: API, verify_aud: true, required_claims: %w[exp sub])`. Without `verify_iss` and `verify_aud` the two values are ignored.

## How to prove it
kind: check
when: test, jwt, token, expired, signature
- In the test make a pair of keys and a function that builds tokens, then a table, all refused with 401: payload changed after signing; algorithm `none` and empty signature; HS256 signed with the text of the public key; another key with the same `kid`; expired; without `exp`; other `iss`; other `aud`; refresh token used as access token.
- The good token passes in the same table: otherwise the test proves only that everything is refused.
- A `kid` with a path or an apostrophe gives 401, not 500, and causes no request outwards: count the calls to the address of the keys.
- Sign out or lower the role, then use the token again: it stops within the time that was promised. Write that time in the test.

## What looks like it and is not
kind: not
- Decoding without checking in the browser, to show the name or know when to renew: the server decides.
- Reading the header first to choose the issuer among a fixed list, if a complete verification follows.
- A service that does not check signatures because the gateway did: ask how it is kept from being called directly, and prefer to check again.
- A public key in the repository.
