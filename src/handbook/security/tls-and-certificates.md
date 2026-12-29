---
title: TLS and certificates
about: Checking who is at the other end: disabled checks, private authorities, databases that encrypt and do not verify, lifetimes and renewal.
group: crypto
cwe: 295, 297, 319, 326, 757
owasp: A04:2025, A02:2025
checked: 2026-12
---
Encrypting is worth nothing without knowing with whom. Almost every fault here was born as a way to make an error go away in
development, and then went to production.

## What goes wrong
kind: danger
- With the check switched off, whoever is on the way (a network of a hotel, a router, a proxy, a false DNS answer) presents a certificate of their own, reads and changes everything. Nothing is seen in the logs.
- Encryption without verification is what many database drivers do by default: `sslmode=require` does not know whom it speaks to.
- A certificate that expires stops the service, always at a bad moment; then somebody switches the check off “for now”.
- Plain connections inside the network: whoever enters one machine reads the passwords of all the others.
- Severity: critical if credentials, payments or updates of programs pass there; high for other data; medium inside a private network; none in a test against `localhost`.

## How to recognise it in the code
kind: signs
when: rejectUnauthorized, NODE_TLS_REJECT_UNAUTHORIZED, verify=False, CERT_NONE, _create_unverified_context, check_hostname, InsecureSkipVerify, X509TrustManager, HostnameVerifier, NoopHostnameVerifier, TrustAllStrategy, trustServerCertificate, ServerCertificateCustomValidationCallback, DangerousAcceptAnyServerCertificateValidator, CURLOPT_SSL_VERIFYPEER, CURLOPT_SSL_VERIFYHOST, verify_peer, VERIFY_NONE, sslmode, sslVerify, --insecure, curl -k, StrictHostKeyChecking, InsecureIgnoreHostKey, usesCleartextTraffic, NSAllowsArbitraryLoads
- `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED=0` (the whole process), `verify=False`, `InsecureSkipVerify: true`, `VERIFY_NONE`.
- A `TrustManager` with empty methods, a `HostnameVerifier` or a callback that returns `true`.
- PHP: `CURLOPT_SSL_VERIFYPEER => false`, `CURLOPT_SSL_VERIFYHOST` different from 2, `'verify' => false` in Guzzle.
- Databases: `sslmode=require` or `prefer` (PostgreSQL), `useSSL=false` and `sslMode=REQUIRED` (MySQL), `TrustServerCertificate=True` (SQL Server), `tlsAllowInvalidCertificates` (MongoDB).
- SSH: `StrictHostKeyChecking=no`, `ssh.InsecureIgnoreHostKey()`, `AutoAddPolicy()` of paramiko.
- Scripts: `curl -k`, `wget --no-check-certificate`, `git config http.sslVerify false`, `pip --trusted-host`, `strict-ssl=false` in npm.
- Addresses `http://`, `ws://`, `ldap://`, `redis://`, `smtp` without STARTTLS required, towards anything that is not this machine.
- A condition on the environment (`if (env !== 'production')`): the variable is missing in one place, and there the check is off.

## The safe way
kind: safe
when: tls, ssl, https, certificate, ca, verify, hostname, sslmode, mtls, hsts, pin
- Leave the defaults of the library: chain, name and dates checked, TLS 1.2 at least and 1.3 preferred. Do not write a list of ciphers or of curves: it grows old and keeps new exchanges out (hybrid post-quantum included).
- Private authority: add its certificate to those accepted by that client. Never remove the check. The same for development, with a local authority such as `mkcert`.
- Databases: `sslmode=verify-full` with `sslrootcert`; `sslMode=VERIFY_IDENTITY`; `Encrypt=True;TrustServerCertificate=False`.
- The name must be the one you connect to. If you go by address or through a tunnel, give the expected name to the client (`servername`, `ServerName`), do not disable the comparison.
- Mutual TLS: verify the chain against your private authority only, then read the identity from the SAN and compare it with a list. Public authorities are stopping certificates for clients (Chrome asks that those issued from 15 March 2027 be for servers only): use a private one.
- Public sites: redirect to `https`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, after making sure that every subdomain has it. `preload` is hard to undo.
- Renewal by a program (ACME): public certificates last 200 days at most since March 2026, 100 from March 2027, 47 from March 2029. An alarm at a third of the life left. The program must load the new one without being stopped.
- Do not fix in an app the certificate of the leaf. If a fixed key is really required, two keys, one of reserve, and a way to change them.

### for: javascript, typescript
```js
const agent = new https.Agent({ ca: [...tls.rootCertificates, readFileSync('company-ca.pem')] });
```
Or `NODE_EXTRA_CA_CERTS=/path/ca.pem` for the whole process; `--use-system-ca` (22.15+) reads those of the system. `ca` alone takes the place of the public ones. `pg`: `ssl: { ca }`, never `ssl: { rejectUnauthorized: false }`.

### for: python
`requests.get(url, verify="/path/ca.pem", timeout=10)`, or `REQUESTS_CA_BUNDLE`. For `ssl` start from `ssl.create_default_context(cafile=…)`: a bare `SSLContext(PROTOCOL_TLS)` checks nothing. paramiko: `load_system_host_keys()` and `RejectPolicy()`.

### for: java, kotlin
A `KeyStore` with the authority, `TrustManagerFactory`, `SSLContext`; in Spring Boot the SSL bundles (3.1+). With a raw `SSLSocket` the name is not compared: `params.setEndpointIdentificationAlgorithm("HTTPS")`. Android: `network_security_config.xml`, with `debug-overrides` for development only.

### for: csharp
`SocketsHttpHandler.SslOptions.CertificateChainPolicy` with `CustomTrustStore` and `TrustMode = CustomRootTrust` (.NET 7+). A callback must at least return `errors == SslPolicyErrors.None`.

### for: go
```go
pool, _ := x509.SystemCertPool(); pool.AppendCertsFromPEM(ca) // false: nothing was added
cfg := &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}
```
For the server with mutual TLS: `ClientAuth: tls.RequireAndVerifyClientCert` with `ClientCAs`. `RequireAnyClientCert` does not verify. gRPC: `insecure.NewCredentials()` is plain text.

### for: php
Guzzle: `'verify' => '/path/ca.pem'`. cURL: `CURLOPT_CAINFO`, with `VERIFYPEER` true and `VERIFYHOST` 2. PDO MySQL: `MYSQL_ATTR_SSL_CA` with `MYSQL_ATTR_SSL_VERIFY_SERVER_CERT => true`.

### for: ruby
`http.verify_mode = OpenSSL::SSL::VERIFY_PEER` and `http.ca_file`. Rails with PostgreSQL: `sslmode: verify-full`, `sslrootcert` in `database.yml`.

## How to prove it
kind: check
when: test, tls, certificate, verify
- In the test start a small `https` server with a certificate signed by itself: the client of the project must fail. The same with a good authority and the name of another host, and with an expired one.
- With the private authority configured, the good server is accepted: otherwise somebody will remove the check again.
- Look in the whole project, also in scripts, `Dockerfile`, pipelines, charts and `.npmrc`, for the options that switch the check off.
- `openssl s_client -connect host:443 -servername host -verify_return_error` shows chain, dates and protocol of a real host of yours.
- The database refuses a connection without TLS: try with `sslmode=disable` in the test environment.

## What looks like it and is not
kind: not
- Check off in a test that speaks with a server of the same test on `localhost`, if the option cannot come from the environment of production.
- `http://` as an identifier: XML namespaces, `localhost`, addresses of the metadata of the cloud.
- Plain traffic between a proxy and a program in the same pod or on a local socket.
- A callback that accepts one exact fingerprint, compared in full: it is a fixed key, to be discussed for its renewal.
