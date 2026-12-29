---
title: Email and domains
about: SPF, DKIM and DMARC so that others cannot write in your name, records that point to nothing, and the code that sends and receives mail.
group: platform
cwe: 290, 345, 93, 640, 672
owasp: A02:2025, A07:2025, A05:2025
checked: 2026-12
---
Mail does not check who is writing unless the domain asks for it, in DNS. And DNS outlives things: the server is switched off, the record remains,
and somebody else takes the place. Both faults are in configuration files, and in a few lines of code that nobody reads again.

## What goes wrong
kind: danger
- Without DMARC, or with `p=none` for ever, anybody sends from `accounts@yourdomain`: invoices with another bank account, false resets.
- A `CNAME` to a service that was given up (a bucket, a site, an app): whoever registers that name at the supplier publishes under your subdomain, with a valid certificate, receives the cookies of the whole domain, and is inside your lists for CORS and redirects.
- An `NS` or an `MX` left behind is worse: whoever takes it answers for the entire zone, or receives the mail.
- A domain let expire: whoever buys it receives the resets of the old accounts, and serves the scripts that sites still load from there.
- In the code: a name with a new line adds recipients; the link of the reset built with the `Host` of the request takes the token elsewhere; a form for invitations sends text of strangers to anybody.
- Severity: high for a subdomain that can be taken and for a link of reset that can be diverted; medium for the lack of DMARC on a domain that sends mail.

## How to recognise it in the code
kind: signs
when: v=spf1, v=DMARC1, v=DKIM1, _dmarc, _domainkey, CNAME, aws_route53_record, azurerm_dns, cloudflare_record, google_dns_record_set, nodemailer, sendMail, smtplib, EmailMessage, MIMEText, send_mail, JavaMailSender, MimeMessage, SmtpClient, MailMessage, PHPMailer, mail(, ActionMailer, net/smtp, sendgrid, postmark, Reply-To, List-Unsubscribe, req.headers.host
- SPF with `+all` or `?all`; two records `v=spf1` on the same name (an error for everybody); more than ten lookups counting those inside the `include`; `include:` of suppliers no longer used.
- `p=none` without a date for changing; no `rua`, so nobody reads the reports; keys DKIM of 1024 bits, or the same for years.
- Records in Terraform or in a zone file whose target does not appear in the project any more; a wildcard `*` to a shared service; the order of removal: resource first and record later.
- Headers written by hand: `"Subject: " + subject + "\r\n"`; the fourth and the fifth parameter of `mail()` in PHP with values from outside; recipients as one text joined with commas.
- `https://${req.headers.host}/reset?token=…`, or `X-Forwarded-Host`, in a message.
- Text of the user in the HTML of the mail without escaping, or in the name of the sender, in the subject, in an invitation.
- Mail received treated as a proof: `if (mail.from === admin)`. The address in `From` is written by who sends.
- Links in a mail that act with one `GET` (confirm, approve, unsubscribe): the filters of the companies open them all before the person.

## The safe way
kind: safe
when: spf, dkim, dmarc, quarantine, rua, mta-sts, tlsrpt, dns, subdomain, cname, mail template, reset link, base url, unsubscribe, caa
- SPF: one record, only who really sends, `-all` or `~all` at the end. It covers the envelope, not the `From` that people see: DMARC ties the two together.
- DKIM: 2048 bits, one selector for each supplier, changed once a year, the old one removed afterwards. No tag `l=`.
- DMARC in steps: `v=DMARC1; p=none; rua=mailto:dmarc@example.com`, a month of reports, then `quarantine`, then `reject`. Since May 2026 it is RFC 9989: `pct` is gone (`t=y` asks for one level less while testing), `np` covers subdomains that do not exist. Where people write to mailing lists, `reject` breaks their messages: use it on the domains of the machines.
- Transactional mail, marketing and people on different subdomains: the reputation of one does not fall on the others.
- Domains that never send: `v=spf1 -all`, `v=DMARC1; p=reject`, `MX 0 .`
- For what is received: MTA-STS in mode `testing`, then `enforce`, with reports on `_smtp._tls`.
- Taking something down: first the record, then the wait of the TTL, then the resource. Every record has an owner written next to it. `CAA` says who may issue certificates.
- In the code: the library builds the message, recipients in a list, base address from the configuration, HTML with a template that escapes.
- Links that act: a page with a button that sends a `POST`. To unsubscribe with one click: `List-Unsubscribe-Post` (RFC 8058), again with `POST`.
- Limits: messages for each person, for each recipient, for each hour; invitations without free text, or with text without links.
- Received mail: identity only from the result of the check made by your own server (`Authentication-Results` with its name, `dmarc=pass`), and for what matters a confirmation inside the application.

### for: python
`EmailMessage` refuses a new line in a header with an error; `MIMEText` accepts it at the assignment and fails only when the message is written. `ssl.create_default_context()` for `starttls`. Django: `EmailMessage` raises `BadHeaderError`; the reset uses the `Host`: a narrow `ALLOWED_HOSTS`, or the Sites framework.

### for: javascript, typescript
nodemailer cleans the headers when they are given as fields; an address given as an object, `{ name, address }`, avoids the reading of lists inside the text. Check the address yourself, and refuse commas and new lines.

### for: php
Symfony Mailer or PHPMailer with exceptions on, instead of `mail()`. Never values from outside in its fifth parameter: they become options of the program that sends. Laravel: `URL::forceRootUrl(config('app.url'))` and the middleware for trusted hosts.

### for: java, kotlin, csharp, go, ruby
Java: `MimeMessageHelper`, `InternetAddress(…, true)`. .NET: MailKit; `System.Net.Mail.SmtpClient` is not advised for new code. Go: `net/smtp` sends the text you prepare, so headers must be cleaned by you: refuse `\r` and `\n`. Rails: `default_url_options[:host]` fixed, `config.hosts` filled in.

### for: terraform, yaml
Record and resource in the same module, with the record that takes its target from the resource (`aws_s3_bucket.site.bucket_domain_name`) and not from a text: when one goes, the other goes as well.

## How to prove it
kind: check
- `dig +short TXT example.com`, `dig +short TXT _dmarc.example.com`, `dig +short TXT selector._domainkey.example.com`. Then send a message to a mailbox outside and read `Authentication-Results`: `spf`, `dkim` and `dmarc` with `pass`, for each supplier that sends.
- Go through all the records of the zone: does the target answer, is it still ours, does its page belong to us? A `CNAME` that gives `NXDOMAIN`, or a page such as “no such bucket”, is a finding. Do not register the name in order to prove it on systems that are not yours.
- Tests: subject and name with `\r\nBcc: x@example.org`, an address with a comma, a name with `<b>`: refused or escaped, only one recipient.
- Reset asked with `Host: example.org`: the link has the address of the configuration.
- `GET` on the link of confirmation, twice, without cookies: nothing changes.

## What looks like it and is not
kind: not
- `~all` in place of `-all`, with DMARC in force: equivalent in practice.
- `p=none` in the first weeks: it is the right start, if somebody reads the reports.
- A `CNAME` to a supplier that asks for a proof of ownership with a `TXT` record before giving the name: it cannot be taken. Remove it all the same.
- The lack of BIMI or of DANE: improvements, not faults.
