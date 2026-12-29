---
title: Timing and other side channels
about: What a program tells without wanting to: time of a comparison, of a sign-in, different errors, sizes and counts of the answers.
group: crypto
cwe: 208, 203, 204, 385
owasp: A04:2025, A07:2025
checked: 2026-12
---
Two answers that should be the same and are not, tell something: by a word, by a status, by a length or by how long they took.
Most of these faults are worth little; a few open an account. The page helps to tell which.

## What goes wrong
kind: danger
- `==` on strings stops at the first character that differs. For a signature or a token compared in clear, enough measures give one character after another. Over the internet it is hard, in the same network or data centre it is realistic.
- A sign-in that computes the slow hash only for existing accounts differs by 100 ms or more: visible from anywhere, with one request.
- Two different errors, “bad padding” and “bad signature”, let others decrypt a text without the key.
- “404” for what does not exist and “403” for what is of others says what exists.
- An answer that is compressed and has inside both a secret and a text chosen by the caller betrays the secret by its size.
- Severity: high for account lists by time of sign-in, for padding errors, for secrets kept in clear and compared with `==`; low for the comparison of values already hashed, or behind limits on attempts.

## How to recognise it in the code
kind: signs
when: timingSafeEqual, compare_digest, constant_time_compare, ConstantTimeCompare, hmac.Equal, bytes.Equal, MessageDigest.isEqual, FixedTimeEquals, SequenceEqual, hash_equals, secure_compare, strcmp, memcmp, CRYPTO_memcmp, signature ===, signature ==, token ===, digest ===, hmac ===, BadPaddingException, bad decrypt, InvalidSignature, user not found, no such user
- `===`, `==`, `.equals`, `bytes.Equal`, `SequenceEqual`, `strcmp`, `memcmp` where one side is a signature, a token, a key, a code or a digest used as a key.
- `if (a.length !== b.length) return false` is accepted for digests, which have a known length; for a secret of free length it tells the length.
- `return` before the hard part when the user does not exist, is blocked, or has no password because the sign-in is with another service.
- Distinct messages or statuses for wrong name, wrong password, address not confirmed, in sign-in, registration, recovery, invitation.
- A `catch` that distinguishes padding, tag and format, and gives them to the caller or to a log that the caller can see.
- Counts and pages that include rows the user cannot see: “3 results”, and 2 are shown. The message of a unique constraint on data of another customer.
- In C and Rust code for cryptography: a branch or an index that depends on a secret bit.

## The safe way
kind: safe
when: compare, constant time, equal, signature, token, hmac, login, error, oracle, enumeration
- Do not compare secrets: find the row by an identifier, or by the SHA-256 of the token with a unique index. What the time tells is then about a digest, and is worth nothing.
- When a comparison is needed: the function of the library, on bytes of the same length. If lengths can differ, compare the SHA-256 of both.
- Do not write your own loop in constant time: compilers and engines undo it.
- Same work on both roads: a fixed hash for the account that does not exist, sending mail from a queue. Adding a random wait does not help, the average comes out all the same.
- One error for everything about decryption and signature, and encryption with authentication, so that padding does not exist.
- One rule for objects of others: 404 for both cases, decided in one place.
- Limits on attempts make measures long: they are the wall that costs least.
- Do not compress together secrets and text of others; tokens against forged requests change their form at each page (the frameworks do it).

### for: javascript, typescript
```js
const h = (v) => createHash('sha256').update(String(v)).digest();
const same = timingSafeEqual(h(sent), h(expected));
```
`timingSafeEqual` on buffers of different length throws `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`: without the digest it becomes a 500, which is an answer of its own.

### for: python
`hmac.compare_digest(a.encode(), b.encode())`, `secrets.compare_digest` is the same function. Strings that are not ASCII raise `TypeError`, bytes do not. Django: `django.utils.crypto.constant_time_compare`.

### for: java, kotlin
`MessageDigest.isEqual(a, b)` on bytes. `String.equals` and `Arrays.equals` stop early. In Spring Security `DaoAuthenticationProvider` already does the work for missing users: a provider of your own does not.

### for: csharp
`CryptographicOperations.FixedTimeEquals(a, b)`: false at once if lengths differ. The sign-in of Identity returns before hashing when the user is not found: compute a hash yourself in that branch.

### for: go
`subtle.ConstantTimeCompare(a, b) == 1`, or `hmac.Equal`. With different lengths it returns 0 at once. `==` on strings and `bytes.Equal` are not constant.

### for: php
`hash_equals($known, $given)`: the known one first, both strings. `==` between strings such as `0e12…` compares them as numbers and says that they are equal.

### for: ruby
`ActiveSupport::SecurityUtils.secure_compare(a, b)`, or `Rack::Utils.secure_compare`, or `OpenSSL.secure_compare`. For users, `authenticate_by` (Rails 7.1+).

### for: c, cpp, rust
`CRYPTO_memcmp`, `sodium_memcmp`; in Rust the crate `subtle` (`ConstantTimeEq`). Clear secrets with `explicit_bzero`, `OPENSSL_cleanse` or `zeroize`: an ordinary `memset` before the end is removed by the compiler.

## How to prove it
kind: check
when: test, timing, constant, login, error
- Do not write a test that measures a comparison of strings: it fails at random. Prove that the function used is the right one, with a rule that forbids `==` on names such as signature, token, digest.
- For the sign-in measure: 30 attempts with an existing name and 30 with an invented one, medians within about 10%. The difference that is looked for is of tens of milliseconds, and can be measured.
- For the errors compare the whole answers (status, headers, body) of the two cases, and require that they are identical.
- For encrypted values: change the last byte, the first, the length, the version. One and the same answer.
- For counts: two tenants with known data; total, pages and suggestions of the first do not change when the second adds rows.

## What looks like it and is not
kind: not
- `==` between the result of a slow function and nothing secret, or between public identifiers, versions, ETags.
- `===` on a password in a form that compares it with its repetition.
- A search by digest in the database: the index is not constant in time, and it tells only something about a digest.
- Differences of nanoseconds in a program that runs only on the computer of who uses it. To be noted as low, with the one-line repair.
