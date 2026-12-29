---
title: Data and text
about: Unicode, encodings, decimals, dates, CSV, JSON and files: where values change in silence, and the inputs that show it.
checked: 2026-12
---
These faults raise no error: a letter becomes two, a cent disappears, an appointment moves by an hour. They pass every test written
with English names, whole amounts and a day in June.

## Text is not a row of characters
kind: data
when: length, substring, slice, charAt, len(, truncate, toLowerCase, upper, normalize, unicode, utf8, regex, trim, reverse, emoji
- “How long is it” has four answers. An emoji of a family of three is 1 sign for who reads, 5 code points, 8 units in UTF-16 (JavaScript, Java, C#), 18 bytes in UTF-8. Say which one a limit means: a column counts code points or bytes, an SMS something else again.
- Cutting by units leaves half a sign, and some parsers refuse it. Cut by grapheme: `Intl.Segmenter`, `BreakIterator`, `StringInfo`.
- The same `é` is one code point or two (letter and accent). They look equal and are not. Normalise to NFC at the entrance, before comparing, hashing or making unique. Names of files from macOS often arrive decomposed.
- To compare without capitals use the case folding of the library. `toUpperCase` turns `ß` into `SS`, and in a Turkish locale `I` into `ı`: for codes and keys pass a neutral locale (`Locale.ROOT`, `ToLowerInvariant`).
- Invisible characters come with copy and paste: U+00A0, U+202F, U+200B, U+FEFF. A plain `trim` does not take away all of them. French thousands and, in Java from 20, the space before AM have U+202F: a split on a space fails.
- `\w` and `\d` are ASCII only in some languages and Unicode in others. For letters use `\p{L}` with the Unicode flag, or do not check them.
- MySQL: `utf8` is the short one with three bytes and refuses emoji: `utf8mb4`.

## Encodings
kind: data
when: encode, decode, charset, encoding, bytes, latin-1, iso-8859-1, windows-1252, BOM, base64, utf-8, Content-Type, readFile, getBytes
- Bytes have no encoding written on them: who writes declares it, who reads uses it. Convert once at each border, UTF-8 inside and outside.
- Read the damage: `Ã©` in place of `é` is UTF-8 read as Windows-1252, and can be repaired. `Ã` followed by `ƒ` happened twice. U+FFFD (a diamond with a question mark) or a plain `?` is lost for good: go back to the source.
- “ISO-8859-1” in the real world is nearly always Windows-1252: the euro sign and the curved quotes tell.
- Excel reads a CSV as UTF-8 only if it begins with a BOM. JSON must not have one, and in a script a BOM breaks the first line. When reading, take it away if it is there.
- Do not ignore wrong bytes while decoding: fail, and say the position. Ignored, they become a different name.
- Work in pieces cuts a letter in two at the border of a block: use a decoder that keeps the rest (`TextDecoder` with `stream: true`, an incremental decoder), not one conversion for each block.
- Base64 for addresses is another alphabet (`-` and `_`, often without `=`). Base64 is not encryption.

## Decimals and money
kind: data
when: float, double, Decimal, BigDecimal, price, amount, total, round, toFixed, tax, vat, percent, currency, cents, numeric
- `0.1 + 0.2` is not `0.3`. Money in whole numbers of the smallest unit, or in a decimal type made from a string: `Decimal(0.1)` and `new BigDecimal(0.1)` already contain the error.
- Not every currency has two decimals: none for JPY and KRW, three for KWD, BHD, TND. Keep the currency beside each amount and refuse to add two different ones.
- Which rounding: halves away from zero (invoices, usually) or to the even number (default of Python and of many libraries). Ask or look in the code, then name it at every call. `(1.005).toFixed(2)` gives `1.00`.
- Round once, at the end, or for each line if the law or the partner does so. A sum of rounded lines and a rounded sum differ by some cents: say which one is valid.
- To divide 100 by three: 33.34, 33.33, 33.33. Give the remainder to the first ones, so that the parts make the whole.
- Compare floating numbers with a tolerance relative to their size. For keys and equality do not use them.
- Limits: 2,147,483,647 for 32 bits, 9,007,199,254,740,991 for whole numbers in a double (and so in JSON read by JavaScript). Divide before you multiply, or use the wider type.
- `1.234` is one thousand and more in Italy and little more than one in England: read numbers with the locale of who wrote them, never by guessing.

## Dates and hours
kind: data
when: date, datetime, timestamp, timezone, now(, new Date, UTC, addDays, strftime, SimpleDateFormat, DateTimeFormatter, moment, dayjs, LocalDate, Temporal, expires
- Three different things: an instant (paid at), a day (birthday, date of an invoice), an hour in a place (appointment). Do not store a day as midnight in UTC: west of Greenwich it becomes the day before.
- The past in UTC. A future appointment as local time plus the name of the zone (`Europe/Rome`), because the rules can change; an offset such as `+01:00` is not a zone.
- “In a day” is not 24 hours: twice a year it is 23 or 25. Add days in the local zone. In spring one hour does not exist, in autumn one happens twice.
- 31 January plus one month: decide (last day of the month, usually), and count always from the first date, otherwise the 31st becomes the 28th for ever.
- Intervals include the start and exclude the end. “Until 31 March” becomes “before 1 April”.
- In Java, ICU and Swift patterns `YYYY` is the year of the week: on 30 December 2024 it gives 2025. Write `yyyy`. `MM` are months, `mm` minutes.
- JavaScript: `new Date("2026-03-01")` is UTC, `new Date("2026-03-01T00:00")` is local. Months begin from 0. `Temporal` is on by default in Node 26, Chrome 144 and Firefox 139; elsewhere test that it exists.
- Seconds or milliseconds? About 1.8 thousand million is seconds today, thirteen digits are milliseconds. A 32-bit counter of seconds ends in January 2038.

## CSV, JSON and other formats
kind: data
when: csv, json, JSON.parse, xml, excel, xlsx, export, import, parse, split(, delimiter, ndjson, yaml, serialize
- Never `split(",")`: fields contain commas, quotes and line breaks. In many countries the separator is `;`, because the comma is for decimals. Use the library, and declare separator, quotes and encoding.
- A cell that begins with `=`, `+`, `-` or `@` is run as a formula by who opens the file: put an apostrophe before it in exports of texts written by users.
- Excel eats leading zeros, turns codes into dates and keeps 15 digits. For codes, IBAN and phone numbers write real `.xlsx` with text cells.
- JSON has no dates, no `NaN`, no comments; numbers have no declared size; with a key twice each reader does as it likes.
- For a lot of data one object for each line, read as a stream, and not an array of a gigabyte.
- In an import report every row refused, with its number and its reason. Do not stop at the first, do not skip in silence, and make it possible to import the same file again without doubles.
- YAML: `no` is false for many readers, `1.10` is 1.1, `012` may be 10. Put quotes.

## Files
kind: resources
when: open(, writeFile, rename, tempfile, path, filename, upload, append, fs., File, fsync, glob, mkdir, unlink
- Write in a temporary file in the same folder, flush it to the disk, then rename over the old one. Whoever reads sees the old or the new, never a half. In another folder or disk the rename is a copy.
- If it must survive a loss of power: `fsync` on the file before the rename, and on the folder after.
- Names: on Windows `CON`, `NUL`, a final dot or space and `< > : " / \ | ? *` are refused; `Photo.jpg` and `photo.jpg` are one file on Windows and macOS and two on Linux; the limit is 255 bytes, not letters.
- A name that comes from outside is a text to show, not a path: store under a name of your own.
- Do not ask whether it exists and then open it: open it and handle the error.
- Close in a `finally` or in the construct of the language. Errors of writing can appear only on closing: read them.
- A folder in which files arrive: take a file only when it is complete (renamed at the end, or with a marker), not when its size “has not changed for a second”.

## Values of people
kind: types
when: name, email, phone, address, zip, postal, iban, validate, regex, country, birth, fiscal, surname
- Names: any letters, apostrophes, hyphens, spaces, one word only. Do not check, do not correct capitals, leave 100 characters or more.
- Mail: something, `@`, something, at most 254 characters; the only proof is a message that arrives. Keep it as written, compare it in small letters. Do not take away what follows a `+`.
- Phone, postal code, tax code, number of a card are text: they begin with zero and nobody adds them up. Store phones as `+39…` (E.164).
- Not every country has postal codes, provinces or house numbers: do not make them required for everybody.
- Codes with a control digit (IBAN, tax codes, barcodes): check that digit, after taking away spaces.

## The inputs that show it
kind: testing
when: test, fixture, sample, example, faker, seed, unicode, encoding, timezone, rounding
- Text: `O'Brien`, `Zoë` in both forms, `İstanbul`, a word in Arabic, an emoji of a family, `=1+1`, a field with a line break and a quote.
- Numbers: 0.1 + 0.2, 1.005, 2.675, 100 divided by 3, a negative total, 2^53 + 1, `1.234,56`.
- Dates: 29 February, 31 January plus a month, 30 December 2024 by week, the night of both changes of the clock in `Europe/Rome`, the same test with `TZ=America/Los_Angeles`.
- There and back: write and read again gives the same value, for each format and for the database.
- Not a finding: floating numbers for measures, percentages in a chart, positions on a screen; local time shown to who is in that place; ASCII only for codes that you generate.
