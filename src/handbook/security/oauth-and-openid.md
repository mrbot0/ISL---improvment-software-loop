---
title: OAuth and OpenID Connect
about: Signing in with another service and giving limited access: code flow, PKCE, state, exact addresses, whose token it is, who the user is.
group: identity
cwe: 352, 601, 287, 346, 522
owasp: A07:2025, API2:2023
checked: 2026-12
---
OAuth gives an application a limited access to something. OpenID Connect adds a signed note that says who signed in. The faults
are at the joints: the return to the application, the choice of the account, the place where tokens are kept.

## What goes wrong
kind: danger
- Without a `state` tied to the browser, an attacker makes a victim finish a sign-in that the attacker began: the victim works in the account of the attacker, or the external identity of the attacker is linked to the account of the victim.
- A return address compared loosely (`startsWith`, a wildcard, any path of the host) carries the code to a page that leaks it.
- An access token taken as proof of identity: a token issued to another application for the same user opens this one.
- Accounts joined by e-mail: with a provider that does not verify addresses, or lets a company write any, whoever declares the address of the victim enters.
- Tokens kept in the page are read by any script that runs there; a refresh token lasts for months.
- Severity: critical when it leads to the account of another with no action or one click; high for tokens that can be stolen; medium for scopes wider than needed.

## How to recognise it in the code
kind: signs
when: redirect_uri, client_secret, response_type, code_verifier, code_challenge, id_token, access_token, refresh_token, grant_type, oauth2Login, AddOpenIdConnect, AddGoogle, OAuth2Client, openid-client, next-auth, allowDangerousEmailAccountLinking, omniauth, provider_ignores_state, Socialite, stateless(), authlib, league/oauth2-client, golang.org/x/oauth2, go-oidc, userinfo, email_verified, AuthCodeURL
- `response_type=token` or `id_token` (implicit flow), `grant_type=password`: both are given up by RFC 9700 (January 2025) and by the draft of OAuth 2.1.
- No `code_challenge`, or `plain` instead of `S256`.
- `state` constant, missing, not compared at the return, or used to carry an address where to go next without a check.
- User looked up by `email` from the profile, without looking at `email_verified` and at which provider said it.
- `client_secret` in a mobile app, in a page or in a desktop program: it is not a secret there.
- `aud` and `iss` of the ID token not compared, `nonce` not compared.
- Scopes such as `*`, `admin`, full access to the mailbox for reading a name.
- As the server that issues tokens: return addresses with wildcards, codes usable twice, codes not tied to the client and to the address, consent skipped for a new client.

## The safe way
kind: safe
when: oauth, openid, oidc, pkce, state, nonce, redirect_uri, scope, sub, issuer, callback, refresh token, bff
- Authorisation code with PKCE `S256` for every kind of client, also those with a secret. One verifier, one `state`, one `nonce` for each attempt, kept in the session of that browser and deleted at the first use.
- Return addresses registered in full and compared character by character. For programs on a computer only the port of `127.0.0.1` may vary; for phones, `https` links claimed by the app and the system browser, never a WebView.
- Several providers: remember in the session which one was started, and compare `iss` in the answer (RFC 9207), otherwise one can pass for another.
- The user is the pair `iss` + `sub`. The address is a contact. To link an external identity to an account that exists: only while signed in to it, or after a confirmation sent to it.
- Company sign-in: tenant and domain fixed in the configuration, not read from the token alone (`tid` for Microsoft, `hd` for Google are to be compared).
- Sites with a server: tokens stay on the server, the browser has a session cookie. A page without a server: a small server of its own in the middle, or access tokens of a few minutes in memory and refresh tokens renewed at each use.
- An API accepts only access tokens with its own `aud`, and looks at the scope and at whether that user may touch that object.
- At sign-out and when a link is removed, revoke the refresh token at the provider.

### for: javascript, typescript
```js
const tokens = await client.authorizationCodeGrant(config, currentUrl, { pkceCodeVerifier: s.verifier, expectedState: s.state, expectedNonce: s.nonce });
const { iss, sub } = tokens.claims();
```
`openid-client` 6. In Auth.js `allowDangerousEmailAccountLinking` joins accounts by address: remove it unless the provider owns that domain.

### for: python
Authlib: `client_kwargs={'scope': 'openid email', 'code_challenge_method': 'S256'}` turns PKCE on, `authorize_access_token()` compares `state` and `nonce`. With `requests-oauthlib` you compare the `state`, by giving it to the session at the return.

### for: java, kotlin
Spring Security `oauth2Login()` handles `state` and `nonce`. In version 6 PKCE for a client with a secret is off: `OAuth2AuthorizationRequestCustomizers.withPkce()`. Map the user by `getSubject()`, not `getEmail()`.

### for: csharp
`AddOpenIdConnect`: `ResponseType = "code"`, `UsePkce = true`, `MapInboundClaims = false`. `SaveTokens = true` puts the tokens in the cookie of the browser, encrypted: keep them in a `SessionStore` if they are large or last long.

### for: go
```go
v := oauth2.GenerateVerifier()
url := conf.AuthCodeURL(state, oauth2.S256ChallengeOption(v), oidc.Nonce(nonce))
tok, err := conf.Exchange(ctx, r.FormValue("code"), oauth2.VerifierOption(v))
```
Neither library compares `state` or `nonce`: do both by hand. `verifier.Verify` of go-oidc checks signature, issuer, audience and expiry.

### for: php
`league/oauth2-client`: compare `$_GET['state']` with the one in the session by `hash_equals`, then delete it. Laravel Socialite: `stateless()` switches that comparison off, keep it out of sites with a session.

### for: ruby
OmniAuth 2: the start is a POST with the anti-CSRF token (`omniauth-rails_csrf_protection`). `provider_ignores_state: true` switches the protection off. Look users up by `provider` and `uid`.

## How to prove it
kind: check
when: test, callback, state, oauth, redirect
- With a fake provider in the test: return without `state`, with one of another session, with one already used: refused, and no session is born.
- ID token with another `aud`, another `iss`, another `nonce`, expired: refused.
- An external identity with the address of an existing account, `email_verified` false and then true: it must not enter that account without the confirmation.
- Return address with a different path, an added parameter, another subdomain: refused before the user sees anything.
- Send the same code twice: the second is refused, and the tokens of the first are revoked if you are the issuer.
- Open the site and search `localStorage`, addresses and logs for the first characters of the tokens.

## What looks like it and is not
kind: not
- `client_id` in the page: it is public.
- `client_credentials` between two servers without PKCE and without `state`: there is no browser in between.
- Accounts joined by address with the provider of the company itself, for its own domain.
- An ID token whose signature is not checked, when the server took it itself from the token endpoint over TLS: the standard allows it. One that arrived through the browser is always checked.
- An ID token read without checking its signature when it was just received from the token endpoint over a verified TLS connection: allowed by the standard, but `iss`, `aud`, `exp` and `nonce` still have to be compared.
