---
title: Data at rest and their keys
about: Encrypting fields, files and backups so that it serves for something: where the key is, how it changes, how to search, how to delete.
group: crypto
cwe: 311, 312, 321, 324, 922
owasp: A04:2025
checked: 2026-12
---
Encrypting stored data moves the problem to the key. The first question is against whom: a stolen disk, a copied backup, an
administrator of the database, or the program itself when it is attacked. Each has a different answer.

## What goes wrong
kind: danger
- Encryption of the disk protects from who takes the disk away. A query, a dump or a hole in the program sees everything in clear.
- The key in the same database, the same backup or the same repository as the data: who takes one takes both.
- A key that nobody can change: when somebody who knew it leaves, or it leaks, there is no way out without stopping everything.
- A key lost: the data are lost, backups included.
- Copies in clear beside the encrypted table: search index, cache, queue, log, warehouse, files of exports, the replica of the test environment.
- Severity: critical for card numbers, health data, credentials of third parties readable by whoever has a dump; high for identity documents and tax numbers; medium for contacts.

## How to recognise it in the code
kind: signs
when: encrypt(, decrypt(, encryption_key, ENCRYPTION_KEY, encryptionKey, pgp_sym_encrypt, AES_ENCRYPT, attr_encrypted, encrypts :, Crypt::encrypt, AttributeConverter, jasypt, IDataProtector, PersistKeysTo, EncryptedSharedPreferences, SharedPreferences, UserDefaults, AsyncStorage, kSecAttrAccessible, GenerateDataKey, storage_encrypted, KMS, fernet, iban, ssn, card_number
- Key in the code, in the configuration under version control, or in a table.
- `pgp_sym_encrypt(value, 'key')`, `AES_ENCRYPT(value, 'key')`: the key travels in the query and ends in the log of the database and in the statistics of the statements.
- No identifier of the key beside the encrypted value, so there can be only one key for ever.
- The same text always gives the same result in a column with few values (sex, country, diagnosis): it is read by counting.
- Encrypted values that are not tied to their row: copying the value of another over mine shows it to me.
- Tokens of third parties (`refresh_token`, `smtp_password`, keys of customers) in clear, because “it is an internal table”.
- On phones and desktops: passwords and tokens in `SharedPreferences`, `UserDefaults`, `AsyncStorage`, a file of the user, SQLite without protection.
- Backups and exports that leave the encrypted place: `pg_dump` to a shared folder, CSV by mail.

## The safe way
kind: safe
when: encrypt, key, kms, vault, rotation, envelope, data key, backup, search, index, aad, keystore, keychain
- Do not collect it, or keep a token of the payment provider, the last four digits, a yes or no. What is not there does not leak.
- Two levels: a data key for each tenant, table or file encrypts the data; a master key in a service (KMS, HSM, Vault) encrypts the data keys. The program asks to open a data key, never sees the master.
- Format of a value: version, identifier of the key, nonce, text with tag. AES-256-GCM or XChaCha20-Poly1305. As additional data: table, column, identifier of the row, tenant.
- Changing key: new writes with the new one, reads with the one named in the value, a job that rewrites the rest in batches and can be resumed, then the old one is retired. Changing the master only wraps the data keys again.
- Search by equality: a second column with HMAC-SHA256 of the value in one form (small letters, no spaces) and a separate key. Not for columns with few values. No search by part of the text: decide it with who asks for it.
- Permission to decrypt only for the service that needs it, with a record of each use and an alarm on quantities out of the ordinary.
- Backups encrypted with a different key, kept where who can delete the data cannot delete them, and a trial of restoring that includes the keys.
- To delete for real also from backups: a key for each person or tenant, and destroy that.

### for: javascript, typescript
Encrypt in the layer that reads and writes the table (an extension of Prisma, a transformer of TypeORM), not in the routes. AWS: `GenerateDataKey` with `EncryptionContext: { tenant }`, and a small cache of the opened keys with an end.

### for: python
```python
box = MultiFernet([Fernet(new), Fernet(old)])   # writes with the first, reads with all
value = box.rotate(value)                       # rewrites with the first
```
Django has no encrypted field of its own: a custom field over `cryptography`, with a migration in batches. For additional data use `AESGCM`.

### for: java, kotlin
JPA: `AttributeConverter` over Tink (`Aead` with associated data), with the set of keys wrapped by the KMS. With Jasypt look at the algorithm: old configurations use MD5 and DES. Android: key in the Keystore; `EncryptedSharedPreferences` is deprecated.

### for: csharp
`IDataProtector` is for cookies, links and short-lived values: set `PersistKeysTo…` and `ProtectKeysWith…`, or the keys are lost at each new container, or lie in clear. For fields: `AesGcm` with keys from the vault, in a `ValueConverter` of EF Core. SQL Server has Always Encrypted, which keeps the key out of the server.

### for: go
Tink, or `cipher.NewGCM` behind a type `Encrypted[T]` that implements `sql.Scanner` and `driver.Valuer`; `Scan` returns an error if the tag is wrong, never an empty value.

### for: php
Laravel: cast `encrypted`, `encrypted:array`; the key is `APP_KEY`, and `APP_PREVIOUS_KEYS` (11+) lets it be changed. Without Laravel: libsodium, `sodium_crypto_aead_xchacha20poly1305_ietf_*`.

### for: ruby
`encrypts :iban` (Rails 7+); `deterministic: true` only where equality is searched; more keys in the list of `primary_key` to change them; `support_unencrypted_data` true only during the migration.

### for: swift, dart
Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, not `UserDefaults`. Flutter: `flutter_secure_storage`, not `shared_preferences`.

## How to prove it
kind: check
when: test, encrypt, backup, key, rotation
- Write a known value through the program, then read the row with plain SQL, the search index, the cache, the queue, the log: the value is nowhere.
- Copy the encrypted value onto the row of another tenant and read it through the program: error.
- Two keys in the test: write with the first, change, read, run the job, retire the first, read again. Stop the job half way and start it again.
- Take the service of the keys away: reading gives an error, not an empty field and not the encrypted text shown to the user.
- Restore the last backup on an empty machine, by following the written procedure only.

## What looks like it and is not
kind: not
- Data that are public or belong to nobody, on a disk encrypted by the cloud: enough.
- Passwords of the users with a slow hash: they are not to be encrypted.
- Deterministic encryption chosen for searching on a column with many different values, and written down as a decision.
