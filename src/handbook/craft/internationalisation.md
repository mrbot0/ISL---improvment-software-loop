---
title: Internationalisation
about: Texts, plurals, locale, numbers and dates, right-to-left, names and sorting: what to prepare in the code so that another language is only a file.
checked: 2026-12
---
Translating is the small part. The faults are in the code around the text: sentences put together from pieces, plurals with an
`if`, numbers read in the wrong way, boxes too narrow, and a language chosen for the wrong person.

## Texts
kind: idiom
when: t(, i18n, i18next, gettext, _(, translate, messages, formatMessage, FormattedMessage, resx, strings.xml, .po, arb, locale, intl
- The unit is the whole sentence. `t('delete') + ' ' + name + '?'` fixes the English order of words: write `Delete {name}?` in one message, with named and not numbered places.
- Do not use a word again in two contexts because it is the same in English: “Open” (state, verb), “Order” (sequence, purchase). Two keys.
- Keys say place and role (`invoice.list.empty`), and each has a note for the translator: where it appears, what the places hold, the maximum length.
- Links and bold inside a sentence: marks in the message (`Read the <link>terms</link>`), never three pieces around a tag.
- Do not build adjectives and articles in code: “new {type}” cannot be right in languages with gender. One message for each type, or a selection inside the message.
- Texts from the server: send a code and values, let the client write the sentence. If the server writes it, it needs the language of the person.
- Missing translation: fall back by steps (`it-CH`, `it`, then the default), show readable text and not the key, and count it.
- Not only the screen: titles of pages, `alt`, `aria-label`, mails, PDF, names of exported files, push messages, texts of errors, images with writing.

## Plurals and choices
kind: idiom
when: plural, count, one, other, PluralRules, ngettext, ICU, select, few, many, quantity, === 1, length
- `n === 1 ? a : b` is right for English and wrong for most. Languages have from one form (Japanese) to six (Arabic); Polish and Russian change with the last digits: 1, then 2 to 4, then 5 to 20, and so on again.
- Use the categories of the library (`zero`, `one`, `two`, `few`, `many`, `other`): `{count, plural, one {# file} other {# files}}`. `other` is always there.
- `one` is not the number 1: in French it includes 0, in Russian 21. If you want “a file” only for exactly one use `=1`, and `=0` for “no files”.
- Italian, French, Spanish and Portuguese have `many` for millions (“1 milione di file”): a check that asks only for `one` and `other` is not complete.
- The number is written by the message (`#`), so that it gets the separators of the language.
- Two numbers in a sentence need two plurals inside each other, or better two sentences.
- For lists “a, b and c” use `Intl.ListFormat` or its like, not `join(', ')`.

## Language, country, currency and time zone
kind: types
when: locale, language, Accept-Language, country, region, currency, timezone, navigator.language, hreflang, geoip, lang, BCP 47, culture
- They are four choices, not one. An Italian in Zurich reads Italian, pays in francs, is in `Europe/Zurich`. Never derive the currency from the language, nor the language from the address of the network.
- Codes are BCP 47: `pt-BR`, `zh-Hant`, `sr-Latn`. With a hyphen; Java and gettext write `pt_BR`: convert at the border. A flag is a country and not a language.
- Order for deciding: chosen by the user and stored, in the address of the page, `Accept-Language` with its weights, default. Always a visible way to change, each language written in itself (“Deutsch”).
- On the web one address for each language, with `hreflang` among them and `lang` on `<html>`. Do not redirect by country: robots and travellers lose the page.
- Mails and jobs use the language of the recipient, stored in the profile, not the one of the request that started them: the operator is Italian and the customer German.
- If an answer changes with the language, the cache must know: `Vary: Accept-Language`, or better the language in the address and in the key.

## Numbers, dates and money
kind: data
when: toLocaleString, Intl, NumberFormat, DateTimeFormat, toFixed, format(, strftime, parseFloat, CultureInfo, ToString(, SimpleDateFormat, String.format, currency
- Formats come from the library with the locale: 1,234.5 is `1.234,5` in Germany, `1 234,5` in France, 12,34,567 is how India groups. Do not write patterns by hand (`DD/MM/YYYY`): ask for a style (`dateStyle: 'medium'`).
- What a machine will read (JSON, CSV, SQL, CSS, addresses, logs) has no locale. In C# `ToString()` and `double.Parse` follow the culture of the thread: `CultureInfo.InvariantCulture`. In Java `Locale.ROOT`. An amount that becomes `1,5` in a SQL text or in a style works on your machine only.
- Money needs amount and currency; the locale decides where the sign goes. The same `$` is several currencies: use the code when in doubt.
- To read a number typed by a person use the locale of the page, and show again how it was understood.
- Week starting on Monday, Sunday or Saturday; 12 or 24 hours; other calendars: ask the library.
- Do not split or compare formatted text. The spaces inside can be U+00A0 or U+202F, and an update of the data (ICU, CLDR) changes them: in tests compare the value, or normalise the spaces.

## Room, fonts and right-to-left
kind: web
when: css, margin-left, padding-left, text-align, left, right, rtl, dir=, direction, width, nowrap, ellipsis, text-transform, letter-spacing, icon
- Translations are 30 to 40 per cent longer than English, single words up to three times. No fixed width on buttons, tabs and columns: let them wrap or grow.
- German has very long words: `hyphens: auto` with the right `lang`, or `overflow-wrap`. Chinese, Japanese and Thai have no spaces between words: do not cut or count by spaces.
- Use logical properties: `margin-inline-start`, `padding-inline`, `text-align: start`, `inset-inline-end`. Then `dir="rtl"` on `<html>` turns the page by itself.
- Mirror what shows direction (arrow back, progress, indent). Do not mirror clocks, play and pause, marks of approval, logos, numbers and phone numbers.
- A name in Latin letters inside an Arabic sentence moves the punctuation: `<bdi>` or `dir="auto"` around what comes from users.
- `text-transform: uppercase` and `letter-spacing` damage some scripts; italics do not exist in most of Asia.
- Check that the font has the letters (Vietnamese, Polish, Cyrillic): otherwise single letters come from another one.

## Names, sorting and search
kind: data
when: sort(, localeCompare, Collator, ORDER BY, COLLATE, search, LIKE, firstName, lastName, address, zip, postal, state, phone
- Plain sorting puts `Z` before `a` and `ä` after `z`. Sort with the rules of the language: `Intl.Collator(locale)`, a collation of the database. The order is not the same everywhere: `ä` is beside `a` in German and after `z` in Swedish.
- For numbers inside names (`file9`, `file10`): the option `numeric: true`.
- Search should ignore accents and capitals: store a second column that is normalised, or use a collation or an index made for it.
- One field “full name” serves everybody. If the law wants two, call them given name and family name, and do not assume the order.
- Addresses: fields and their order change with the country, postal code and province are not everywhere. Free lines plus country work better than ten required fields.
- Units, paper size (A4 or Letter), sizes of clothes and tax rules follow the country, not the language.

## Checking without knowing the language
kind: testing
when: pseudo, pseudolocalization, en-XA, missing, translation, lint, eslint-plugin-i18next, extract, test, screenshot, tr_TR
- A false language made by the program: `[!!! Ïñvöïçé šéñţ ôñé ţŵô !!!]`, accents and 40 per cent longer. What is still in plain English was never extracted; what is cut has no room; brackets apart mean a sentence in pieces.
- In the pipeline compare the files of all languages: keys missing or superfluous, places (`{name}`) that differ, plural forms required by that language, tags not closed.
- A rule of the linter against texts written in the components, so that new ones do not come in.
- Run the tests with `LC_ALL=tr_TR.UTF-8` (or `-Duser.language=tr -Duser.country=TR`) and `TZ=Asia/Kolkata`: codes in capitals, decimals and half-hour zones break there.
- Look at the main screens in German for length, in Arabic for direction, in Japanese for fonts.

## When it is too much, and what is dangerous
kind: pitfalls
- A product in one language does not need the whole machinery: say so at most once. It is still a fault if numbers, dates and names are read wrongly.
- Do not translate messages of logs, names of events, codes of errors, values stored in the database: store the code, show the text.
- `setlocale` in C, PHP and Python, and the default locale in Java, hold for the whole process: set at each request they mix the languages of two users. Pass the locale as an argument.
- Changing an existing key or its places without touching the other languages leaves old sentences with holes: new meaning, new key.
- Messages that contain values of users and are inserted as HTML are a way in for scripts: values are escaped, tags come only from a list.
