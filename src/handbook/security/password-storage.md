---
title: Storing passwords
about: Which function and which numbers to use for passwords, how to move from an old hash without asking anybody, how to prove it.
group: identity
cwe: 916, 759, 760, 256, 257, 328
owasp: A04:2025, A07:2025
checked: 2026-12
---
A hash made to be fast is the wrong one for a password: a graphics card tries billions of SHA-256 a second. Password functions are
slow and use memory on purpose, and their cost has to be raised as machines get faster.

## What goes wrong
kind: danger
- When the table is stolen, whatever is stored decides how many passwords come out: all of them if readable or encrypted with a key kept nearby, most of them with MD5, SHA-1 or SHA-256, few with a slow function and a salt for each.
- People use the same password elsewhere: the damage goes beyond this application.
- Without a salt, two equal passwords have equal hashes, and tables computed in advance work.
- A backup, a log, a dump used for tests or an event sent to analytics leaks the same table without any attack.
- Severity: critical for readable or reversible passwords, high for fast or unsalted hashes, medium for a slow function with old numbers.

## How to recognise it in the code
kind: signs
when: md5(, sha1(, hashlib.sha256, DigestUtils, password_hash, PASSWORD_BCRYPT, bcrypt, argon2, scrypt, pbkdf2, Rfc2898DeriveBytes, PBKDF2WithHmacSHA1, NoOpPasswordEncoder, {noop}, withDefaultPasswordEncoder, BCryptPasswordEncoder, has_secure_password, crypt(, passwordHash, password_digest, hashPassword, hash_password, GenerateFromPassword, encryptPassword, PASSWORD_HASHERS
- `md5`, `sha1`, `sha256`, `sha512` near a variable called password, also with a salt, also repeated a thousand times by hand.
- A salt that is a constant, the name of the user, or one for everybody. It must be random, 16 bytes, and different at each hash: libraries do it by themselves.
- `encrypt(password)`, or a column with a password that can be read back to “send it to the user”.
- Low numbers: bcrypt below 10, PBKDF2 with 1 000 or 10 000 rounds, `crypto.scrypt` of Node with its default (`N` 16384), `Rfc2898DeriveBytes` without rounds and algorithm (1 000 of SHA-1).
- Comparison of the hashes with `==` instead of the function `verify` of the library.
- The password in a log, in an error, in the serialised user (`toJSON`, `ToString`, `@Data`), in the history of the changes.
- A length limit such as 16 or 20: usually a sign that it ends in a column as it is.

## Which function, which numbers
kind: safe
when: argon2id, argon2, bcrypt, scrypt, pbkdf2, cost, iterations, memory, salt, pepper, rehash, needs_rehash, upgradeEncoding
- First choice Argon2id, never the variants `d` or `i`. Least: 19 MiB, 2 passes, 1 lane. Better if the server bears it: 64 MiB, 3 passes. Measure on the real machine: 100 to 500 ms.
- scrypt: `N` 2^17, `r` 8, `p` 1. bcrypt: cost 12, for systems that already have it. PBKDF2-HMAC-SHA256 with 600 000 rounds where FIPS is required.
- bcrypt reads only the first 72 bytes: accented letters and emoji take more than one. Refuse longer ones with a clear message or use Argon2id. Do not put a raw SHA-256 before it: a zero byte can cut it short, and a fast unsalted hash inside helps whoever has lists of those.
- Limit the length accepted, for example 1 000 bytes, before computing. Count the memory: 50 sign-ins at once by 64 MiB are 3 GB, so put a queue or a limit in front.
- Store the whole string of the library (`$argon2id$v=19$m=…`), column of 255 characters: algorithm and numbers travel with the hash.
- At each successful sign-in ask the library if the numbers are old, and hash again. This is how the cost rises over the years.
- A pepper (HMAC with a key kept outside the database) is an addition, not a replacement, and needs an identifier of the key to be changed.

### for: javascript, typescript
Packages `argon2` or `@node-rs/argon2`, always the asynchronous form: `hashSync` stops the server. Built in: `crypto.argon2` (24.7+), or `crypto.scrypt` with `{ N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }`; without `maxmem` it fails. `bcrypt` and `bcryptjs` cut at 72 bytes in silence.

### for: python
```python
ph = argon2.PasswordHasher()            # argon2-cffi: Argon2id, 64 MiB, 3 passes
ph.verify(stored, password)             # raises VerifyMismatchError, never returns False
if ph.check_needs_rehash(stored): save(ph.hash(password))
```
`passlib` is no longer maintained and breaks with recent `bcrypt`; `bcrypt` 5 raises beyond 72 bytes. Django: `Argon2PasswordHasher` first in `PASSWORD_HASHERS`, keep the old ones below, and old hashes change at sign-in.

### for: java, kotlin
Spring: `PasswordEncoderFactories.createDelegatingPasswordEncoder()` writes `{bcrypt}…` and reads several, or `Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8()` (needs Bouncy Castle). `new BCryptPasswordEncoder()` has cost 10: pass 12. Never `NoOpPasswordEncoder` or `{noop}`. Only JDK: `PBKDF2WithHmacSHA256`, `char[]` for the password.

### for: csharp
`PasswordHasher<T>` of ASP.NET Core Identity: PBKDF2-SHA512, 100 000 rounds by default from .NET 7; raise `PasswordHasherOptions.IterationCount` and obey `SuccessRehashNeeded`. By hand: `Rfc2898DeriveBytes.Pbkdf2(password, salt, 600_000, HashAlgorithmName.SHA256, 32)`, not the old constructors.

### for: go
`argon2.IDKey([]byte(pw), salt, 2, 19*1024, 1, 32)` from `golang.org/x/crypto/argon2`: memory is in KiB, and salt and numbers are yours to store. `bcrypt.GenerateFromPassword(pw, 12)`: the default cost is 10, and beyond 72 bytes it returns `ErrPasswordTooLong`: look at the error.

### for: php
`password_hash($p, PASSWORD_ARGON2ID)`, or `PASSWORD_DEFAULT` (bcrypt, cost 12 from 8.4, before 10: pass `['cost' => 12]`). `password_verify`, then `password_needs_rehash`. Never `crypt()`, `md5()`, a salt of your own.

### for: ruby
`has_secure_password` uses the gem `bcrypt` with cost 12 and refuses more than 72 bytes. Devise: `config.stretches` at least 12 outside tests. Add the digest to `filter_attributes` and never to a serialiser.

## Moving from an old hash
kind: safe
when: migration, legacy, md5, sha1, rehash, upgrade, old hash, password_digest
- Do not wait for the sign-ins: those who never come back keep the weak hash forever. Wrap all of them now: `new = argon2id(old_hash_in_hex)`, with a column or a prefix that says `md5+argon2id`.
- At the next successful sign-in compute the plain form `argon2id(password)` and drop the mark.
- Encrypted passwords: decrypt and hash in one job, then destroy the key. Readable ones: the same, and treat them as leaked.
- Delete the old column in a later release, and remember that backups still have it until they expire.
- Verification reads the mark and picks the path; an unknown mark is a refusal, never a comparison of plain strings.

## How to prove it
kind: check
when: test, hash, password, verify, rehash
- Create two accounts with the same password: the stored strings differ, and both begin with the expected prefix and numbers.
- A password of 80 characters, and the same with the last one changed: the second must not get in.
- A stored hash of each old kind, made in the test: the first sign-in works, and after it the column has the new form.
- Time one verification on a machine like the real one and write the number in the test or beside the constant.
- Look for the password in what goes out: serialise a user and read the log of a failed sign-in in the test.

## What looks like it and is not
kind: not
- SHA-256 of a random token of 128 bits or more (API key, session, reset link): right, a slow function is not needed because it cannot be guessed.
- MD5 or SHA-1 for the name of a cache entry, an ETag, duplicates of files. To be noted only if security depends on it.
- SHA-1 with five characters sent to a service that knows leaked passwords: it is the way that service works.
- Low cost in the configuration of the tests, when production does not read it.
