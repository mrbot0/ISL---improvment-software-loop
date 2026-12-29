---
title: Randomness
about: Tokens, codes, keys and names that nobody may guess: which generator in each language, how long, how to cut it to the wanted form.
group: crypto
cwe: 330, 331, 335, 338, 340
owasp: A04:2025
checked: 2026-12
---
Every language has two generators: one quick, for games and samples, whose next value follows from the previous ones, and one of
the system, for secrets. The quick one has the shorter name, and it is what comes to mind first.

## What goes wrong
kind: danger
- After seeing a few outputs of the quick generator, all the following and the previous ones can be computed. If one of them is shown (an order number, a coupon), the others are known.
- Session, reset link, invitation, API key, code by SMS, name of a public file: whoever guesses it has what it opens.
- A generator started from the time has as many outputs as there are milliseconds in the hour when it was made.
- An identifier that grows by one, or contains the time, tells how many customers there are and which is the next.
- Severity: critical for sessions, reset links and keys; high for invitations, documents and coupons with value; none for colours and samples.

## How to recognise it in the code
kind: signs
when: Math.random, random.random, random.choice, random.randint, random.choices, random.seed, java.util.Random, new Random(, ThreadLocalRandom, RandomStringUtils, kotlin.random.Random, System.Random, Random.Shared, math/rand, rand.Intn, mt_rand, uniqid, lcg_value, str_shuffle, srand, Random.rand, uuid1, ObjectId, setSeed
- The quick generator near a name such as token, code, password, key, secret, session, nonce, salt, otp, coupon, invite, filename.
- `Math.random().toString(36)`: about 11 characters, sometimes fewer, and predictable.
- `uniqid()`, `microtime()`, `Date.now()`, the number of the process, the MD5 of one of these: the digest adds nothing.
- `new SecureRandom()` followed by `setSeed(…)` with the time or a constant; a fixed seed left from a test.
- `uuid1`, UUID version 7, ObjectId, Snowflake used as a secret: they contain time and machine.
- Too short: a link with 6 characters, a code of 4 digits, without a limit on attempts.
- `randomByte % 10`, `Math.floor(random * n)`: some values come more often. `sort(() => Math.random() - 0.5)` for a draw.

## The safe way
kind: safe
when: token, random, secret, code, otp, uuid, nonce, salt, invite, filename, shuffle, generate
- Take bytes from the generator of the system, then give them the form: hexadecimal or base64url. 16 bytes at least, 32 for keys and long lives.
- Count the bits after giving the form: 22 characters of base64url are 128 bits, 32 of hexadecimal are 128, 6 digits are only 20.
- Numbers in a range with the function made for it, which throws away the values in excess, not with `%`.
- Short codes to be typed: from the system generator all the same, and besides an expiry of minutes and few attempts. Without the letters that look alike.
- UUID version 4 has 122 random bits: enough if the library takes them from the system. A primary key of version 7 is good for the index of the database, not as proof of a right: add a random token, or check who asks.
- A secret in an address stays a secret only for a while: expiry, one use, and store the digest.
- Do not start generators from a seed, do not mix “more randomness” from clock and mouse. If the system fails to give bytes, stop: no fallback to the quick one.
- Draws and shuffles with money inside: Fisher-Yates with the system generator, and the drawn values recorded.

### for: javascript, typescript
`crypto.randomBytes(32).toString('base64url')`, `crypto.randomInt(100000, 1000000)`, `crypto.randomUUID()`. In the browser: `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()` exists only on `https` and `localhost`. The usual fault is the fallback `?? Math.random()`: remove it.

### for: python
`secrets.token_urlsafe(32)`, `secrets.token_hex(16)`, `secrets.randbelow(1_000_000)`, `secrets.choice(alphabet)`. `random.SystemRandom()` when the interface of `random` is needed. `random.*`, NumPy and Faker are predictable. `uuid.uuid4()` takes from the system.

### for: java, kotlin
```java
private static final SecureRandom RANDOM = new SecureRandom();
byte[] b = new byte[32]; RANDOM.nextBytes(b); String token = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
```
`RANDOM.nextInt(1_000_000)` for codes, with `String.format("%06d", …)`. No `setSeed`. `getInstanceStrong()` can block on some machines: not in a request. In Kotlin `Random` and `list.random()` are the quick ones: `list.random(SecureRandom().asKotlinRandom())`.

### for: csharp
`RandomNumberGenerator.GetBytes(32)`, `RandomNumberGenerator.GetInt32(1_000_000)`, `RandomNumberGenerator.GetString(alphabet, 26)` and `GetHexString` (.NET 8+). `Random`, `Random.Shared` and `Guid.CreateVersion7()` are not for secrets.

### for: go
`rand.Text()` of `crypto/rand` (1.24+), 26 characters with at least 128 bits; or `rand.Read(b)`, which from 1.24 never returns an error. `rand.Int(rand.Reader, big.NewInt(n))` for a range. Look at the import: `math/rand` and `math/rand/v2` have the same name `rand`.

### for: php
`bin2hex(random_bytes(32))`, `random_int(0, 999999)`. From 8.2 `Random\Randomizer`, secure if you give no engine: `getBytesFromString($alphabet, 12)`. `Str::random()` of Laravel is secure. Never `rand`, `mt_rand`, `uniqid`, `str_shuffle`, `array_rand`.

### for: ruby
`SecureRandom.urlsafe_base64(32)`, `SecureRandom.hex(16)`, `SecureRandom.random_number(1_000_000)`, `SecureRandom.alphanumeric(26)`. `[*'a'..'z'].sample` takes the quick one: `sample(random: SecureRandom)`. Rails: `has_secure_token`.

## How to prove it
kind: check
when: test, random, token
- A test cannot prove that a value is unpredictable: it proves which function is called. Look for the quick generator in the whole project and justify each use left.
- Rule in the linter: `no-restricted-properties` on `Math.random`, S311 of ruff, G404 of gosec, CA5394 in .NET.
- Ten thousand values: none repeated, all of the declared length, all characters inside the alphabet.
- Codes with digits: also those beginning with zero come out, with all their digits.
- Replace the system generator with one that fails: the operation stops with an error and no token is created.

## What looks like it and is not
kind: not
- Quick generators for tests, samples, animations, waiting times between attempts, the choice of a server.
- A seed fixed in simulations and in machine learning, to have the same result again.
- Identifiers that can be guessed, if every access checks who asks: the missing check is the fault, not the number.
