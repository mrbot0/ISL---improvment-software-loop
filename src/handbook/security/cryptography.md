---
title: Cryptography
about: What to use today to hide, sign, derive and exchange keys; nonces, authentication, old algorithms, and what changes with post-quantum.
group: crypto
cwe: 327, 328, 326, 323, 329, 325
owasp: A04:2025
checked: 2026-12
---
Good algorithms are broken by the way they are used: a mode without authentication, a nonce used twice, a password taken as a key.
None of these gives an error: the text comes back right in the test, and is open to others in production.

## What goes wrong
kind: danger
- ECB shows the shape of the data: equal blocks give equal results.
- Encryption without authentication (CBC, CTR, CFB, OFB) can be changed by who does not know the key; if the program answers differently for bad padding, the text can be read as well.
- The same nonce twice with the same key in GCM or ChaCha20-Poly1305 reveals the difference of the two texts and lets others forge messages.
- MD5 and SHA-1 can be made to collide: two files, two contracts, two certificates with the same digest.
- A key made from a phrase with one SHA-256 is as weak as the phrase.
- Severity: critical if real data of customers or access tokens can be read or forged; medium for old algorithms with no way to use them today; low where the digest is not there for security.

## How to recognise it in the code
kind: signs
when: createCipheriv, createCipher, aes-256-cbc, aes-256-ecb, CryptoJS, Cipher.getInstance, AES/ECB, DESede, AES.new, MODE_ECB, MODE_CBC, RC4, Blowfish, openssl_encrypt, mcrypt_encrypt, Aes.Create, CipherMode.ECB, RijndaelManaged, NewCBCEncrypter, cipher.NewGCM, PKCS1v15, PKCS1Padding, OpenSSL::Cipher, setAuthTag, GCMParameterSpec, IvParameterSpec, Fernet
- `Cipher.getInstance("AES")` in Java: it means ECB. `Aes.Create()` in .NET: CBC without authentication.
- An IV or nonce that is constant, all zeros, taken from the key, from the identifier of the row or from a counter that starts again with the process.
- `aes-…-gcm` decrypted without giving the tag, or accepting a tag shorter than 16 bytes.
- CBC followed by a digest that is not an HMAC, or an HMAC checked after decrypting, or one that leaves the IV out.
- `Buffer.from('my secret phrase')`, `.ljust(32)`, `md5(password)` as a key; a key written in the code.
- `CryptoJS.AES.encrypt(text, "phrase")`: MD5 with one round to make the key, CBC, no authentication. The library is no longer maintained.
- RSA with PKCS#1 v1.5 for encrypting, RSA below 2048 bits, DES, 3DES, RC4, Blowfish.
- A scheme of one's own: XOR with a word, base64 called encryption, “encrypted” with the key sent beside it.

## What to use today
kind: safe
when: encrypt, decrypt, aes, gcm, chacha20, nonce, iv, hkdf, hmac, ed25519, rsa, sha256, key, sign
- Hide data: AES-256-GCM or ChaCha20-Poly1305, always with authentication. Nonce of 12 bytes. Better XChaCha20-Poly1305 (24 bytes) or AES-256-GCM-SIV where available, because a random nonce is then never a worry.
- With random nonces of 12 bytes change the key well before 2^32 messages. Several instances with a counter each repeat nonces: random, or a key for each.
- Store version, identifier of the key, nonce, text, tag, together. The version is what lets you change algorithm later.
- Put the context in the additional data (table, column, identifier of the row, tenant): a value copied to another row no longer opens.
- Keys: 32 bytes from the generator of the system. From one key to several: HKDF-SHA256 with a different `info` for each use. From a password: Argon2id or scrypt. One key, one purpose.
- Sign: Ed25519, or ECDSA P-256; RSA only with PSS and 3072 bits. Between who shares a secret: HMAC-SHA256.
- Exchange keys: X25519, or HPKE for “encrypt to a public key”. RSA for encrypting only with OAEP and SHA-256, and only to wrap a key.
- Digest: SHA-256, SHA-512, SHA-3 or BLAKE2/BLAKE3. If you can, no primitives at all: libsodium, Tink, `age` for files, the service of the cloud for keys.

### for: javascript, typescript
```js
const nonce = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, nonce); c.setAAD(aad);
const box = Buffer.concat([nonce, c.update(text, 'utf8'), c.final(), c.getAuthTag()]);
const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12), { authTagLength: 16 }); d.setAAD(aad); d.setAuthTag(box.subarray(-16));
```
Without `authTagLength: 16` Node accepts a tag of 4 bytes. Trust the text only after `d.final()` has not thrown. In the browser: `crypto.subtle`, with keys that cannot be exported.

### for: python
```python
nonce = os.urandom(12); box = nonce + AESGCM(key).encrypt(nonce, data, aad)
data = AESGCM(key).decrypt(box[:12], box[12:], aad)   # InvalidTag if touched
```
Package `cryptography`. `Fernet` is right for short values, `MultiFernet` to change key. `pycrypto` is dead; with `pycryptodome` use `decrypt_and_verify`, never `decrypt` alone.

### for: java, kotlin
```java
var c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, nonce)); c.updateAAD(aad);
```
New nonce from `SecureRandom` each time, put before the text. HKDF is in the JDK from 25 (`KDF.getInstance("HKDF-SHA256")`); before, Tink or Bouncy Castle.

### for: csharp
```csharp
RandomNumberGenerator.Fill(nonce); using var gcm = new AesGcm(key, 16); gcm.Encrypt(nonce, plain, cipher, tag, aad);
```
The constructor with the length of the tag is of .NET 8. For cookies and links of ASP.NET Core use `IDataProtector`, not your own scheme. `RijndaelManaged`, `DES`, `RNGCryptoServiceProvider` are obsolete.

### for: go
```go
aead, err := cipher.NewGCMWithRandomNonce(block) // Go 1.24+; Seal puts the nonce in front, pass nil
```
Before: `cipher.NewGCM` with a nonce from `crypto/rand`. `NewCTR`, `NewOFB` and `NewCBCEncrypter` do not authenticate. For large files cut in numbered pieces, or `filippo.io/age`.

### for: php
`sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($text, $aad, $nonce, $key)`, with `random_bytes(24)` for the nonce. The result of the decryption is `false` if touched: compare with `=== false`. With `openssl_encrypt` and GCM check that the tag has 16 bytes: PHP accepts shorter ones.

### for: ruby
`OpenSSL::Cipher.new('aes-256-gcm')`: `c.key = key` before `iv = c.random_iv`, `auth_data`, and when decrypting `raise unless tag.bytesize == 16`. In Rails prefer `ActiveSupport::MessageEncryptor` or `encrypts`.

## Post-quantum
kind: safe
when: ml-kem, mlkem, kyber, ml-dsa, dilithium, slh-dsa, X25519MLKEM768, quantum, rsa, ecdh, tls
- What is recorded today can be opened by a quantum computer in the future: this concerns exchange of keys first, for data that must stay secret ten years. Signatures come after, except those on firmware and on roots that live long.
- NIST plans to stop approving RSA and elliptic curves by 2035. Symmetric encryption with 256 bits and SHA-256 stay as they are.
- Exchange: ML-KEM-768 together with X25519 (hybrid), not alone. In TLS it is called X25519MLKEM768 and comes with the update: OpenSSL 3.5, Go 1.24, Java 27. Do not fix the list of the curves in the configuration, or you keep it out.
- Signatures: ML-DSA-65; SLH-DSA where size does not matter. Keys and signatures of ML-DSA-65 are of 2 to 3.3 KB, signatures of SLH-DSA of 8 KB and more: look at columns, headers and limits.
- In libraries: Node 24, .NET 10 (`MLKem`; the signatures are still marked experimental), Java 24, Go (`crypto/mlkem` 1.24, `crypto/mldsa` 1.27), Python `cryptography` 48.
- What to do now in a project: a list of where RSA and elliptic curves are used, a version in each format, no home-made implementation.

## How to prove it
kind: check
when: test, encrypt, decrypt, nonce, tag
- Encrypt the same text twice: the results differ. Encrypt a thousand times: no nonce repeated.
- Change one bit of nonce, text, tag, additional data: each gives an error and no text. A tag cut to 4 bytes: error.
- Move an encrypted value from one row to another: it does not open.
- Known results published with the standard for the algorithm, if somebody insisted on writing around primitives.
- A value written by the old version is still read by the new one: keep one in the tests.
- The error seen from outside is the same for wrong key, wrong tag and wrong format.

## What looks like it and is not
kind: not
- MD5, SHA-1, CRC for cache names, ETag, looking for duplicates, protocols that require them (Git, old checksums).
- SHA-1 inside HMAC or in TOTP: not broken by collisions. To be replaced in new things, not an alarm.
- CBC with an HMAC computed over IV and text and checked before decrypting: sound, only old.
- A fixed nonce with a key used for one single message: right, and it needs a comment that says so.
