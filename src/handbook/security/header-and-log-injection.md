---
title: Header, mail, log and spreadsheet injection
about: A new line or a first character from outside that changes the meaning of an HTTP header, a mail, a line of log or a cell of a CSV.
group: injection
cwe: 93, 113, 117, 1236, 150
owasp: A05:2025, A09:2025
checked: 2026-12
---
Many formats are made of lines, and in them the end of a line is an order. A value with a line break inside writes the next line by
itself: another header, another recipient, an event that never happened. In a spreadsheet the same is done by the first character of a cell.

## What goes wrong
kind: danger
- HTTP answer: with a line break in a header one adds headers (`Set-Cookie`, `Location`) or a whole body. Current servers refuse or replace the characters; proxies, gateways, functions and sockets written by hand often do not.
- HTTP request made by your server: a line break in the path or in a header sends a second request to an internal service.
- Mail: a line break in the subject or in the name of the sender adds `Bcc:` and turns the form of contacts into a sender of spam in your name.
- SMTP, FTP, Redis, memcached by hand on a socket: each line is a command.
- Log: invented lines hide or accuse somebody, and mislead who reads after an incident and the rules that count events. Escape codes of the terminal hide text to who reads with `cat` or `tail`. A page that shows the log without escaping becomes cross-site scripting.
- CSV and Excel: a cell that starts with `=`, `+`, `-`, `@` is a formula on the machine of who opens it, usually an administrator, and can send the content of the other cells outside.
- Severity: high for mail and for requests to internal services; medium for CSV opened by the staff; low or medium for logs, more where the log is evidence.

## How to recognise it in the code
kind: signs
when: setHeader, writeHead, addHeader, res.set, Content-Disposition, Set-Cookie, header(, Location, add_header, mail(, MIMEText, sendmail, smtplib, SmtpClient, smtp.SendMail, nodemailer, Subject, log.info, log.Printf, error_log, Log.Information, csv, csv.writer, fputcsv, text/csv, to_csv, xlsx, sprintf, createConnection, logger.info
- A header made with a value from the request: name of a file in `Content-Disposition`, address of return in `Location`, cookie with the name of the user, correlation identifier sent back as it came.
- Headers or messages composed as text: `"Subject: " + s + "\r\n"`, the fourth parameter of `mail()` in PHP, `fmt.Sprintf` before `smtp.SendMail`.
- `encodeURIComponent` undone further on: what arrives as `%0d%0a` is decoded by the framework before the code sees it.
- Logs written with interpolation: `log.info("login failed for " + name)`. Tokens and passwords in the same lines are another fault: note it as well.
- Exports: every `text/csv` or `xlsx` that contains names, notes, addresses, titles written by users.

## The safe way with headers and mail
kind: safe
when: header, Content-Disposition, filename, mail, subject, Bcc, Reply-To, EmailMessage, smtp, Location, cookie
- For a header, refuse a value with CR, LF or NUL; do not remove the characters and go on. Better still, allow only the characters expected.
- Names of files in `Content-Disposition`: `filename="…"` with plain ASCII, without quotes, backslashes and slashes, plus `filename*=UTF-8''` with the name percent-encoded. Libraries do this: use them.
- An identifier of the request that comes from outside is accepted only if it matches `[A-Za-z0-9-]{1,64}`; otherwise make a new one.
- Mail: build it with the object of the library, one field at a time. Addresses are parsed and must be exactly one. In `From` goes your own address, the one of the visitor only in `Reply-To`.

### for: javascript, typescript
`res.setHeader` throws `ERR_INVALID_CHAR` with a line break: a protection, but also a 500 that anybody can cause; validate before. Files: `res.attachment(name)` in Express, or the package `content-disposition`. nodemailer: object with `to`, `subject`, `replyTo`, never a `raw` message made by joining; check that `to` is a text and not an object or a list.

### for: python
```python
msg = EmailMessage()
msg["Subject"] = subject          # a line break raises ValueError
msg["To"] = Address(addr_spec=email)
```
The old `MIMEText` accepts the value and fails, if it does, only when it is written. Django raises `BadHeaderError`: catch it and answer 400. Werkzeug refuses line breaks in headers; for files `send_file(…, download_name=name)`.

### for: java, kotlin, scala, groovy
Servlet containers replace or refuse the characters, clients and filters written by hand do not. In Spring `ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build()`. Mail with `MimeMessageHelper` (`setSubject`, `setTo`) and one `InternetAddress(value, true)`.

### for: csharp, fsharp, vbnet
Kestrel throws on control characters in a header. `ContentDispositionHeaderValue` with `SetHttpFileName`, or `File(stream, type, downloadName)`. `HttpClient`: `Headers.Add`, not `TryAddWithoutValidation`. Mail with MailKit (`MailboxAddress`, `Subject`), not with joined text.

### for: go
`net/http` replaces line breaks in the headers of an answer. `smtp.SendMail` takes the whole message as bytes: check subject and addresses yourself, `mail.ParseAddress` for an address, `mime.QEncoding.Encode("utf-8", subject)` for the subject. For files `mime.FormatMediaType("attachment", map[string]string{"filename": name})`.

### for: php
`header()` refuses more than one header since 5.1.2. `mail()` does not check everything: give the additional headers as an array (7.2+), or use Symfony Mailer or PHPMailer. Never put a value from outside in the fifth parameter, which is a command line.

### for: ruby
Rack and the Mail gem check line breaks. Look for `Net::SMTP#send_message` with a text composed by hand, and use `send_data(data, filename: name)` for files.

## The safe way with logs and spreadsheets
kind: safe
when: logger, log.info, logging, structlog, winston, pino, slf4j, logback, serilog, slog, csv, fputcsv, csv.writer, to_csv, export, xlsx
- Structured logs, one JSON object per line: the encoder escapes line breaks, and the value is a field and not a piece of the sentence. The message is a constant: `log.info("login failed", user=name)`.
- If the format must be plain text, escape CR, LF and control characters in one place (the formatter), not in each call. Limit the length of a value.
- Whoever shows the log in a page escapes it as the text of a stranger.
- CSV: use a library for quotes and separators, then neutralise formulas: a cell of text that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a `'` in front, inside the quotes.
- Numbers stay numbers: apply this to columns of text only, otherwise `-12.50` becomes a word. If other programs read the file, agree on it: for them write JSON, or a separate export.
- In `xlsx` write the cell with its type: text is text and is not calculated.

### for: javascript, typescript
```js
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
```
pino writes JSON; winston only with `format.json()`. `console.log("%s", name)` does not escape line breaks. ExcelJS: assign a text, not an object with `formula`.

### for: python
```python
logging.info("login failed", extra={"user": name})   # with a JSON formatter
def safe(v): return "'" + v if isinstance(v, str) and v[:1] in "=+-@\t\r" and v else v
```
`logging` with the usual format writes line breaks as they are. openpyxl takes a text that starts with `=` for a formula: `cell.data_type = "s"` after the assignment. XlsxWriter: `write_string`, or `{"strings_to_formulas": False}`.

### for: java, kotlin, scala, groovy
Logback: a JSON encoder, or `%replace(%msg){'[\r\n]', '_'}` in the pattern. Log4j 2: `JsonTemplateLayout`, or `%encode{%m}{CRLF}`. Always `log.info("failed for {}", name)`; a joined text is also the message in which a pattern could be read. Apache POI: `setCellValue(text)`, not `setCellFormula`.

### for: csharp, fsharp, vbnet
Serilog and `ILogger` with a constant template and parameters: `LogWarning("Login failed for {User}", name)`, and an output in JSON. CsvHelper: `InjectionOptions = InjectionOptions.Escape`.

### for: go
`slog.Info("login failed", "user", name)` with `NewJSONHandler`; the `TextHandler` quotes too. `log.Printf("%s")` does not: use `%q`. `encoding/csv` does not neutralise formulas.

### for: php, ruby
Monolog with `JsonFormatter`, and in Rails a JSON formatter or `name.inspect`. `fputcsv` and the `csv` library take care of quotes, not of formulas; Laravel Excel and PhpSpreadsheet: write with `setCellValueExplicit` and type text.

## How to prove it
kind: check
when: test, security, header, mail, log, csv, export
- Send `a\r\nX-Test: 1` in each value that ends in a header, also as `%0d%0a`: the answer is 400 and `X-Test` is not among the headers.
- Send a subject `Hello\nBcc: test@example.com` to a mail server for tests (Mailpit): there is one recipient, or an error.
- Sign in with the name `x\n2026-01-01 INFO admin signed in`: the log gains exactly one line, or one JSON object.
- Export a record with the name `=1+1`: open it as text, the cell starts with `'=1+1`; in a spreadsheet it is shown and not calculated. A negative number stays a number.

## What looks like it and is not
kind: not
- Values that are numbers, UUIDs or words of a fixed list.
- Logs already written as JSON by the library, with the value as a field.
- `res.redirect(url)` in a framework that encodes the address: no line can be added. Whether the address may lead elsewhere is another question.
- CSV files read only by programs: the formula has nobody to run it.
