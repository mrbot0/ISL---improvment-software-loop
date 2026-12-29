---
title: Privacy
about: Personal data in code: recognising them, collecting less, terms and erasure, consent, requests of people, third parties and breaches.
checked: 2026-12
---
Personal data leak less through attacks than through habits: a whole object in a log, a copy for tests, a field “that may be useful”,
a table nobody ever empties. Law is decided by who is competent for it: here is what code has to make possible.

## Which data are personal
kind: data
when: email, phone, address, birth, birthday, ip, ip_address, user_agent, device_id, location, gender, health, tax_code, ssn, photo, full_name
- Everything that refers to a person who can be recognised, also only by joining it with other data: number of a customer, address of the network, identifier of a device or cookie, position, voice, photo, history of purchases, free notes about somebody.
- A hashed email address is still personal: the possible addresses can be tried one by one. Replacing the name with a code is a protection, not anonymity, as long as somewhere there is the table to go back.
- Anonymous means that nobody can go back, also by crossing. Date of birth, sex and postal code together point to one person in most cases.
- Special ones, forbidden without a precise ground: health, religion, political opinions, trade union, ethnic origin, sexual life, genetic data, biometric data used to recognise. Apart: criminal convictions, and data of children.
- They can be deduced: a diet, a parking place for disabled people, an absence for illness, a place visited each week.
- Where they hide: logs, traces, error reports, addresses of pages, queues, search indexes, caches, exports left in a folder, attachments, backups, statistics, copies for tests, texts sent to a language model.
- Ask of each field: whose is it, what for, until when, who sees it, where does it go? Without the first three it should not be there.

## Collecting and showing less
kind: security
when: SELECT *, toJSON, serialize, dto, response, export, form, required, profile, analytics, track(, identify(, mask, log
- For each field of a form: what stops working without it? If nothing, take it away or make it optional, and say what it is for.
- Keep the answer and not the datum: `is_adult` and not the date of birth, the region and not the position, the month and not the day, the last four digits and not the number.
- Answers of the API with their fields listed one by one, different for who is allowed to see what. An object of the database turned into JSON gives away the next column too.
- The code for reports, statistics and tests works without names: a key that is different for each purpose, made with HMAC and a secret, not with a plain hash.
- Never personal data in the address of a page or in the parameters of a `GET`: they remain in histories, logs, and in the `Referer` for others.
- No real data on machines of developers and in test environments. Made-up data, or a copy cleaned by a script that lists the columns to be kept and empties all the others: a new column is then empty by default.
- Protection by default: profile not public, sharing off, shortest term.
- Reading is recorded too, where data are sensitive: who looked at which file, without copying its content into the record.

## Terms and erasure
kind: data
when: delete, erase, anonymize, retention, ttl, purge, deleted_at, soft delete, gdpr, account, cleanup, expire, right to be forgotten
- Each table with personal data has a term and something that enforces it: a job with a count and an alarm, partitions by month to be dropped, an expiry on keys. A term written only in a document does not delete.
- A request of erasure is answered within a month (two more if it is complicated, saying so within the first). Refusals are possible: what the law wants kept, such as invoices, stays, but nothing else of that person does.
- Marking as deleted is not erasing. It can be the first step, for some days, then comes the true one.
- One function with the list of all the places: tables, files, search, cache, queues, warehouse, statistics, suppliers. A test creates a person, uses every function, erases, and then searches for mail and identifier everywhere. New tables that refer to a user make that test fail until they are on the list.
- It can be repeated, goes on after an interruption, and says what it could not do.
- Where rows are needed for sums, cut the tie: empty the fields, and replace the identifier with a random one without keeping any table that links the two.
- In logs of events that cannot be changed: data ciphered with a key for each person, and the key is destroyed.
- Backups: nobody rewrites them. They have a short term, and after a restoration the erasures done since are applied again: keep a list with identifiers only.

## Consent and tracking
kind: web
when: consent, cookie, cookies, localStorage, gtag, analytics, pixel, facebook, banner, tracking, opt-in, newsletter, checkbox, fingerprint, tag manager
- In Europe whatever is written on or read from the device needs a yes before, unless it is strictly needed for what the user asked (session, basket, choice of the language). It is so for `localStorage`, pixels and fingerprints, not only for cookies.
- Before the yes nothing starts: no script, no request to others, not even “anonymous”. Check with the network panel on a clean browser, not by reading the banner.
- Saying no is as easy as saying yes: same screen, same size, same number of clicks. Nothing already ticked, no page blocked, no yes from scrolling.
- One choice for each purpose. Terms of the contract and advertising are not the same tick.
- Record who (or which device), when, which version of the text, which purposes, by which way. Taking it back is as easy as giving it, stops the sending at once, and arrives at those to whom data were given.
- Not everything needs consent: a contract, a duty of law, a legitimate interest weighed and written down are other grounds. Asking for it where it is not needed is a mistake too: one could not say no.
- Fonts, maps, videos and buttons from others send the address of the visitor at loading: keep them at home, or load them at the click.

## Requests of people
kind: web
when: export, download, access request, portability, rectify, profile, account, dsar, unsubscribe, object, preferences, takeout
- A person can ask for a copy of everything about them, correct it, take it elsewhere in a common format (JSON, CSV), object, have a use stopped. All of these within a month: without a function it is done by hand, badly.
- The copy includes what was deduced and who received the data, not only the fields of the profile. It does not include data of others: messages, names, notes on third parties have to be looked at.
- Make sure who is asking with what you have already (a new sign-in), without asking for a document for a newsletter.
- The file is prepared aside, taken with a link that expires, after signing in, and then deleted.
- “Unsubscribe” works with one click, without signing in, at once.
- When a machine alone decides something serious (credit, work, price), a person must be able to look at it again: keep the reasons and the data used.

## Others who receive data
kind: security
when: sdk, sentry, datadog, google analytics, segment, openai, anthropic, webhook, third party, api key, send, integration, s3, bucket, region, mixpanel, crm
- Each library or service that receives data is a transfer to be known: which fields, for what, in which country, for how long, with which contract. Keep the list in the repository, and look at it when a dependency is added.
- Look at what really leaves: libraries of error reports and statistics take by themselves addresses, headers, bodies, content of fields, recordings of the screen. Switch that off and clean before sending (`beforeSend` or the like).
- To a language model send the least that is needed, with names replaced. Check whether texts are kept and used for training, and do not put them in your own logs.
- When the contract ends or a person is erased, the data there must be erased too: call it from the same function of erasure.
- Files in shared stores: private by default, links that expire, no lists that anybody can read.

## If something gets out
kind: errors
when: breach, incident, leak, exposed, notification, 72, audit, access log, encryption, compromised, gdpr
- In the European Union the authority must be told within 72 hours of becoming aware, unless a risk for people is unlikely; the people too, if the risk is high. A reform that would change terms and thresholds was still being negotiated in December 2026: check whether it is in force before relying on this.
- The code must be able to say quickly: which data, of how many and which people, since when, who read them. Without records of access the answer is “all”.
- Data sent to the wrong person, a report open to all, a lost laptop, data made unavailable: these are cases too, not only attacks.
- Reduce the damage beforehand: encryption of the most delicate fields with a key kept apart, limits and alarms on exports of thousands of rows, old data already deleted.

## Finding or not
kind: pitfalls
- To report: personal data in logs or addresses, a copy of production for tests, an export without a check of rights, erasure that forgets a place, scripts that start before consent, special data with no clear need, a table that only grows.
- Severity follows how delicate the data are, how many people, and who can see them: a mail in an internal log is not a health record in a public store.
- Not to report: an internal identifier in a log with a term, technical cookies without a banner, data of companies that do not name a person, invoices kept after erasure.
- Do not write legal conclusions such as “it breaks article 6”. Write what the code does, with which data, and that somebody competent should decide.
- While looking, do not copy real data into the finding: say the table and the column.
