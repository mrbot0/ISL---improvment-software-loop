---
title: SAML
about: Company sign-in with signed XML: what must be signed, who may sign for whom, answers used twice, libraries that read the same file in two ways.
group: identity
cwe: 347, 290, 294, 611, 287
owasp: A07:2025, A08:2025
checked: 2026-12
---
The provider of the company sends, through the browser of the user, an XML document with a signature inside the document itself.
The signature covers one element; the name of the user is read from an element. The classic hole is that they are not the same one.

## What goes wrong
kind: danger
- Wrapping: a document really signed is moved to a corner, a false one is put where the program reads. The signature is good, the user is another.
- Two parsers in the same library see two different documents: this caused several forged sign-ins in 2025, in Ruby and in Node libraries.
- Many customers in one service: the provider of customer A signs that the user is `boss@customer-b.com`, and the service looks only at the address.
- An answer taken from a log or from the browser is sent again hours later.
- XML from outside opens files of the server or addresses of the network if external entities are on.
- Severity: critical for every way to enter as somebody else, more so because it usually jumps the second factor of the provider.

## How to recognise it in the code
kind: signs
when: SAMLResponse, saml, saml2, samlify, node-saml, passport-saml, xml-crypto, ruby-saml, OneLogin::RubySaml, OneLogin_Saml2_Auth, python3-saml, pysaml2, saml2Login, OpenSAML, Sustainsys, ITfoxtec, crewjam/saml, gosaml2, SimpleSAML, wantAssertionsSigned, NameID, RelayState, InResponseTo, AudienceRestriction, NotOnOrAfter, AssertionConsumerService, idpCert
- XML signature checked by hand, or names read with an XPath such as `//Assertion//NameID` or by tag name: they take the first one found, not the signed one.
- `wantAssertionsSigned: false`, `strict: false`, `validateSignature = false`, `security` empty.
- The certificate taken from `KeyInfo` of the answer instead of the configuration.
- `audience`, `Recipient`, `NotOnOrAfter`, `InResponseTo` not compared; tolerances of the clock of many minutes.
- The provider chosen by the `Issuer` of the answer, and then the user searched by e-mail among all the customers.
- `RelayState` used as an address to go to.
- Metadata of the provider read at each start from an address, over a connection that is not checked: whoever answers there decides which certificate is good.
- Old versions: `ruby-saml` before 1.18.0, `xml-crypto` before 6.0.1 (3.2.1 and 2.1.6 for the old lines), `samlify` before 2.10.0, `@node-saml/node-saml` before 5.1.0; `passport-saml` without scope is abandoned.

## The safe way
kind: safe
when: saml, assertion, signature, certificate, audience, issuer, NameID, tenant, metadata, idp, sso
- Use a maintained library and keep it up to date as if it were the door itself. If you can choose, OpenID Connect has fewer ways to go wrong.
- Require the signature on the assertion, not only on the outer answer. Read user and attributes only from the element that the library returns as verified.
- Certificates fixed in the configuration of that customer. A new one next to the old during the change; an alarm a month before the end.
- Accept RSA with SHA-256 or better; no SHA-1.
- Compare: `Issuer` with the one of this customer, `Audience` with your identifier, `Recipient` and `Destination` with your exact address, times with at most 2 or 3 minutes of tolerance.
- `InResponseTo` equal to a request started by this browser and not yet used. Keep the identifiers of the assertions seen until they expire: one use only.
- Sign-in started by the provider has no request to compare: leave it off unless the customer asks for it, and then keep at least the memory of the identifiers.
- An address for each customer (`/saml/<customer>/acs`). The user is customer + `NameID` (persistent), and a provider may speak only for the domains that customer has proved to own.
- The group or role in an attribute is translated by a table of the customer, and never reaches the administration of the whole service.
- Encryption of the assertion hides it, does not prove who wrote it: the signature is still required.

### for: javascript, typescript
```js
new SAML({ idpCert: customer.cert, issuer: SP_ID, audience: SP_ID, callbackUrl: customer.acsUrl, wantAssertionsSigned: true,
  wantAuthnResponseSigned: false, validateInResponseTo: 'always', acceptedClockSkewMs: 120_000, cacheProvider })
```
`@node-saml/node-saml`. By default `validateInResponseTo` is `never`. With several instances the `cacheProvider` must be shared.

### for: python
`python3-saml`: `"strict": True`, `"wantAssertionsSigned": True`, `"rejectDeprecatedAlgorithm": True`; after `process_response(request_id=…)` look at `get_errors()` and `is_authenticated()`, both. It does not keep the identifiers already seen: store `get_last_assertion_id()`.

### for: java, kotlin
Spring Security `saml2Login()` with OpenSAML checks signature, audience, times and `InResponseTo`. A validator of your own must call the default one and add to it, not take its place. One `RelyingPartyRegistration` for each customer.

### for: csharp
`Sustainsys.Saml2` or `ITfoxtec.Identity.Saml2`: `AllowUnsolicitedAuthnResponse = false`, `CertificateValidationMode` and the list of `AllowedAudienceUris` filled in, one configuration for each customer.

### for: go
`crewjam/saml`: `AllowIDPInitiated` false, and pass the identifiers of the requests under way to `ParseResponse`. `gosaml2`: a wrong audience or an expired time is not an error, it is only written in `WarningInfo`: look at `InvalidTime` and `NotInAudience`. Do not unmarshal the XML a second time to read an attribute.

### for: php
`onelogin/php-saml`: `'strict' => true`, `wantAssertionsSigned`, `wantNameId`; `processResponse($requestId)`, then `getErrors()`. In SimpleSAMLphp change the default secret and the password of administration.

### for: ruby
`settings.idp_cert` (not only the fingerprint), `settings.security[:want_assertions_signed] = true`, `OneLogin::RubySaml::Response.new(params[:SAMLResponse], settings: settings, matches_request_id: session.delete(:saml_id))`, and `is_valid?` before anything is read.

## How to prove it
kind: check
when: test, saml, signature, assertion, replay
- In the test create a certificate and a small provider that signs. Good answer: enters. Then, each refused: no signature; signature of another certificate; name changed after signing; another audience; expired; another `InResponseTo`; the same answer twice.
- Structure: an answer with two assertions, of which only one is signed. Refused, or the user is the signed one, never the other.
- Name with an XML comment inside (`user@a.example<!-- -->.other.example`): the whole text or a refusal, never a piece of it.
- Two customers: the provider of the first declares an address of the second. Refused.
- An XML with a `DOCTYPE`: refused without any call outwards.
- `RelayState` with the address of another site: the user arrives on the home page.

## What looks like it and is not
kind: not
- Unsigned requests from the service to the provider: common and accepted, if the provider sends answers only to the registered address.
- A certificate signed by itself in the configuration: normal, it counts because it is fixed there.
- The outer answer unsigned with the assertion signed: right, if the program reads only the assertion.
