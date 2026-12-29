---
title: Map of OWASP and CWE
about: From a code of OWASP or a CWE number to the pages of this shelf that treat it, and from the words of a report to the right number.
group: method
owasp: A01:2025, A02:2025, A03:2025, A04:2025, A05:2025, A06:2025, A07:2025, A08:2025, A09:2025, A10:2025
checked: 2026-12
---
OWASP groups the risks, CWE names the single weakness. A report should carry the CWE of the cause, the most precise that fits, and at most one
category of OWASP. The names between backquotes are pages of this shelf.

## OWASP Top 10 of 2025, first five
kind: signs
when: A01, A02, A03, A04, A05, A01:2025, A02:2025, A03:2025, A04:2025, A05:2025, owasp, broken access control, security misconfiguration, cryptographic failures
- A01 Broken Access Control. Objects and functions: `broken-access-control`, `function-level-access`, `multi-tenancy`, `graphql-security`, `realtime-security`. Files: `path-traversal`, `windows-and-linux-services`. Requests in the name of others: `cross-site-request-forgery`, `cors`, `open-redirect`. SSRF is here since this edition: `server-side-request-forgery`. Data that come out: `personal-data`.
- A02 Security Misconfiguration. `security-misconfiguration`, `security-headers`, `content-security-policy`, `cors`, `xml-external-entities`, `container-security`, `kubernetes-security`, `cloud-permissions-and-storage`, `infrastructure-as-code-security`, `database-hardening`, `email-and-domains`, `caches-and-proxies`, `desktop-app-security`, `mobile-app-security`.
- A03 Software Supply Chain Failures. `vulnerable-dependencies`, `supply-chain-attacks`, `third-party-scripts`, `pipeline-security`.
- A04 Cryptographic Failures. `cryptography`, `randomness`, `tls-and-certificates`, `data-at-rest-and-keys`, `password-storage`, `json-web-tokens`, `timing-and-side-channels`.
- A05 Injection. `sql-injection`, `nosql-injection`, `command-injection`, `code-injection`, `template-injection`, `ldap-and-xpath-injection`, `header-and-log-injection`, `cross-site-scripting`, `prototype-pollution`, `input-validation`. With a model in between: `prompt-injection`, `model-output`.

## OWASP Top 10 of 2025, last five
kind: signs
when: A06, A07, A08, A09, A10, A06:2025, A07:2025, A08:2025, A09:2025, A10:2025, owasp, insecure design, authentication failures, integrity failures, logging and alerting, exceptional conditions
- A06 Insecure Design. `secure-design`, `threat-modelling`, `business-logic`, `payments`, `race-conditions`, `rate-limits-and-abuse`, `file-upload`, `api-inventory`, `model-costs-and-limits`.
- A07 Authentication Failures. `authentication`, `sessions-and-cookies`, `account-recovery-and-second-factor`, `oauth-and-openid`, `saml`, `json-web-tokens`, `api-keys-and-service-identity`, `password-storage`, `secrets-in-code`.
- A08 Software or Data Integrity Failures. `insecure-deserialization`, `signatures-and-webhooks`, `mass-assignment`, `supply-chain-attacks`, `third-party-scripts`, `desktop-app-security` for updates.
- A09 Security Logging and Alerting Failures. `security-logging`, `secrets-in-logs-and-errors`, `header-and-log-injection`, `after-an-incident`.
- A10 Mishandling of Exceptional Conditions. `failing-open`, `secrets-in-logs-and-errors`, `denial-of-service`, `race-conditions`.
- In 2021 the numbers were others: Cryptographic A02, Injection A03, Insecure Design A04, Misconfiguration A05, Vulnerable Components A06, SSRF A10. Always write the year: `A05:2025`.

## The other lists of OWASP
kind: signs
when: API1:2023, API3:2023, API5:2023, API9:2023, LLM01, LLM02, LLM03, LLM04, LLM05, LLM06, LLM07, LLM08, LLM09, LLM10, ASI01, MASVS, M9:2024, SC01, SC08, owasp api, owasp llm, agentic, mobile top 10, smart contract top 10
- API, 2023: API1 objects `broken-access-control`; API2 `authentication`; API3 properties `mass-assignment`, `personal-data`; API4 `rate-limits-and-abuse`, `denial-of-service`; API5 `function-level-access`; API6 `business-logic`; API7 `server-side-request-forgery`; API8 `security-misconfiguration`; API9 and API10 `api-inventory`.
- LLM, 2026: LLM01 Prompt Injection and LLM08 Hidden Context Exposure `prompt-injection`; LLM02 Sensitive Information Disclosure `retrieval-and-training-data`, `personal-data`; LLM03 Excessive Agency `agents-and-tools`; LLM04 Supply Chain `supply-chain-attacks`, `retrieval-and-training-data`; LLM05 Data and Model Poisoning and LLM09 Vector and Embedding Weaknesses `retrieval-and-training-data`; LLM06 Unbounded Consumption `model-costs-and-limits`; LLM07 Misinformation and LLM10 Improper Output Handling `model-output`. The numbers of 2025 are different: LLM05 was then the output, LLM06 the agency, LLM10 the consumption.
- Agents, ASI01 to ASI10: `agents-and-tools`, with `prompt-injection` for ASI01, `model-output` for ASI05, `retrieval-and-training-data` for ASI06.
- Mobile, 2024, and MASVS: `mobile-app-security`. Smart contracts, SC01 to SC10 of 2026: `smart-contract-security`.

## CWE Top 25 of 2025
kind: signs
when: CWE, CWE-79, CWE-89, CWE-352, CWE-862, CWE-787, CWE-22, CWE-416, CWE-125, CWE-78, CWE-94, CWE-120, CWE-434, CWE-476, CWE-121, CWE-502, CWE-122, CWE-863, CWE-20, CWE-284, CWE-200, CWE-306, CWE-918, CWE-77, CWE-639, CWE-770
- 1 CWE-79 `cross-site-scripting`. 2 CWE-89 `sql-injection`. 3 CWE-352 `cross-site-request-forgery`. 4 CWE-862 missing authorisation: `broken-access-control`, `function-level-access`.
- 5 CWE-787, 7 CWE-416, 8 CWE-125, 11 CWE-120, 13 CWE-476, 14 CWE-121, 16 CWE-122: `memory-safety`, and `integers-and-conversions` when the cause is a number.
- 6 CWE-22 `path-traversal`, `archives`. 9 CWE-78 and 23 CWE-77 `command-injection`. 10 CWE-94 `code-injection`, `template-injection`.
- 12 CWE-434 `file-upload`. 15 CWE-502 `insecure-deserialization`. 22 CWE-918 `server-side-request-forgery`.
- 17 CWE-863 wrong authorisation and 24 CWE-639 key chosen by the user: `broken-access-control`, `multi-tenancy`. 19 CWE-284 is too general.
- 18 CWE-20 `input-validation`: use it only if nothing more precise fits. 20 CWE-200 `personal-data`, `secrets-in-logs-and-errors`: it says the effect, look for the cause.
- 21 CWE-306 function without authentication: `authentication`, `api-inventory`. 25 CWE-770 `rate-limits-and-abuse`, `denial-of-service`, `model-costs-and-limits`.
- Between two that are close: nobody asked for a permission, 862; it was asked and the answer is wrong, 863; the identifier in the request decides whose datum it is, 639; nobody asked who is calling, 306.

## Other frequent CWEs
kind: signs
when: CWE-90, CWE-113, CWE-117, CWE-190, CWE-209, CWE-250, CWE-269, CWE-287, CWE-295, CWE-307, CWE-312, CWE-319, CWE-327, CWE-330, CWE-338, CWE-347, CWE-362, CWE-367, CWE-384, CWE-400, CWE-409, CWE-444, CWE-494, CWE-532, CWE-601, CWE-611, CWE-613, CWE-640, CWE-732, CWE-798, CWE-829, CWE-841, CWE-915, CWE-916, CWE-942, CWE-943, CWE-1021, CWE-1104, CWE-1321, CWE-1333, CWE-1336, CWE-1385, CWE-1395, CWE-1427
- Text taken for an order: 90, 643 `ldap-and-xpath-injection`; 93, 113, 117 `header-and-log-injection`; 943 `nosql-injection`; 1321 `prototype-pollution`; 1336 `template-injection`; 1427 `prompt-injection`; 1426 `model-output`.
- Identity: 287, 307 `authentication`; 384, 613, 614, 1004 `sessions-and-cookies`; 640 `account-recovery-and-second-factor`; 256, 916 `password-storage`; 798, 321 `secrets-in-code`.
- Cryptography: 326, 327, 328 `cryptography`; 330, 338 `randomness`; 295, 319 `tls-and-certificates`; 311, 312 `data-at-rest-and-keys`; 345, 347 `signatures-and-webhooks`, `json-web-tokens`; 203, 208 `timing-and-side-channels`.
- Browser: 601 `open-redirect`; 942 `cors`; 346, 1021 `messages-and-frames`, `security-headers`; 922 `browser-storage`; 1385 `realtime-security`.
- Files and formats: 59, 23, 36 `path-traversal`; 409 `archives`; 611, 776 `xml-external-entities`; 444, 524, 525 `caches-and-proxies`.
- Rules and limits: 362, 367 `race-conditions`; 840, 841 `business-logic`, `payments`; 799 `rate-limits-and-abuse`; 400, 1333 `denial-of-service`; 636, 703, 754, 755 `failing-open`; 190, 191, 681 `integers-and-conversions`.
- Writing properties: 915 `mass-assignment`. Rights of programs and files: 250, 269, 276, 426, 427, 428, 732 `windows-and-linux-services`, `container-security`.
- Code of others: 494, 506, 829, 1357 `supply-chain-attacks`, `third-party-scripts`; 1104, 1395 `vulnerable-dependencies`.
- Traces: 209, 532, 598 `secrets-in-logs-and-errors`; 223, 778 `security-logging`; 359 `personal-data`. Defaults: 16, 489, 1188 `security-misconfiguration`.

## Choosing the number well
kind: check
when: CWE, owasp, category, classification, mapping, sarif, report, tag
- Start from the cause, not from the effect: “data come out” is almost never the right one, “the owner is not in the query” is.
- The CWE has to describe the line that will be changed. If the repair is an escape in the template it is 79; if it is a parameter in the query it is 89.
- Numbers of categories (CWE-16, 264, 310) and very general ones (20, 200, 284, 693) say little: go down a level.
