---
title: Security tools
about: Static and dynamic analysis, fuzzing, search for secrets, for each language: what to switch on, what each one does not see, how to make people use it.
group: method
owasp: A03:2025, A05:2025
checked: 2026-12
---
A tool repeats without getting tired what somebody has already understood. It finds the forms it knows; it does not know who may do what in this
program. It serves to keep a door closed, and to say where to look, not to say that all is well.

## What each kind sees and does not see
kind: safe
when: SAST, DAST, SCA, IAST, fuzzing, static analysis, scanner, codeql, semgrep, zap, burp, trivy, gitleaks, pipeline, security testing
- Static analysis (SAST) reads the code: joined queries, commands, HTML without escaping, weak cryptography. It does not see permissions missing, rules of business, configuration, code generated or loaded while running. It gives many false alarms where the framework already protects.
- Analysis of dependencies (SCA) compares versions with the published faults. It does not see malicious packages of today, code copied in, whether the function is used.
- Search for secrets: strings with a known form. It does not see passwords of ordinary words, nor those in images, logs, tickets.
- Dynamic analysis (DAST) calls the program from outside: headers, errors, reflected injection, forgotten pages. It does not reach what is behind a sign-in unless it is given one, nor objects of others unless it has two users.
- Fuzzing: thousands of random inputs on one function. Excellent for parsers and native code; it needs somebody to write what must never happen.
- Configuration (containers, Terraform, Kubernetes, workflows): open ports, wide rights, tags not fixed. It sees the file, not what is really on.
- None of these finds that `GET /invoices/7` answers to the wrong customer. For that there are tests with two users.

## Static analysis by language
kind: safe
when: lint, linter, eslint, ruff, bandit, gosec, spotbugs, brakeman, psalm, clippy, clang-tidy, shellcheck, analyzer, codeql, semgrep, sonar, static analysis
- First the one the project already has: often the security rules are there and switched off.
- Many languages: CodeQL (C, C++, C#, Go, Java, Kotlin, JavaScript, TypeScript, Python, Ruby, Rust, Swift, workflows of GitHub) follows the values from function to function, and is free on public repositories. Semgrep or Opengrep: quick, rules that look like code, easy to write for the project; the free version follows values within limits.

### for: javascript, typescript, vue, svelte
CodeQL or Semgrep for the server. In ESLint: `no-eval`, `no-implied-eval`, `no-new-func`, `react/no-danger`, `vue/no-v-html`, `eslint-plugin-no-unsanitized`. `eslint-plugin-security` makes a great deal of noise: choose single rules. `no-floating-promises` of typescript-eslint finds checks not awaited.

### for: python
`ruff check --select S` contains the rules of Bandit; in the tests switch off `S101`. Strong ones: `S307` eval, `S602` and `S605` shell, `S608` joined SQL, `S501` certificates, `S506` yaml. Django: `manage.py check --deploy`.

### for: java, kotlin, scala, groovy
SpotBugs with Find Security Bugs, Error Prone, CodeQL. Android: `lint` with the category Security, and `mobsfscan`.

### for: csharp, fsharp, vbnet
The analysers of the SDK: `<AnalysisModeSecurity>All</AnalysisModeSecurity>` switches on `CA2100`, the families `CA30xx` (injection) and `CA53xx` (cryptography). CodeQL for the values from function to function.

### for: go
`go vet`, `staticcheck`, `gosec` (often through golangci-lint), `govulncheck`, `go test -race`.

### for: rust
`cargo clippy -- -D clippy::undocumented_unsafe_blocks`, `cargo audit`, `cargo deny`, Miri for `unsafe`.

### for: c, cpp, objc
Warnings of the compiler as errors, `clang-tidy` with `bugprone-*`, `cert-*`, `clang-analyzer-*`, cppcheck; then the tests with the sanitizers, which are worth more than all of them.

### for: php, ruby, elixir
PHP: `psalm --taint-analysis`, Semgrep. Ruby: `brakeman` for Rails, `bundler-audit`. Elixir: `mix sobelow`, `mix hex.audit`.

### for: shell, powershell, dockerfile, yaml, terraform
`shellcheck` (quotes: `SC2086`); PSScriptAnalyzer (`PSAvoidUsingInvokeExpression`, `PSAvoidUsingConvertToSecureStringWithPlainText`); `hadolint`; `actionlint` and `zizmor` for the workflows of GitHub; `trivy config`, Checkov or KICS for Terraform and Kubernetes.

### for: apex, abap, solidity, sql, cobol
Apex: Salesforce Code Analyzer (rules `ApexSOQLInjection`, `ApexCRUDViolation`). ABAP: Code Vulnerability Analyzer. Solidity: Slither, Aderyn. SQL and COBOL: commercial analysers; without them, a search by hand for `EXECUTE IMMEDIATE`, `sp_executesql`, `EXEC SQL PREPARE`.

## Secrets, dependencies, images
kind: safe
when: gitleaks, trufflehog, secret scanning, push protection, pre-commit, osv-scanner, trivy, grype, npm audit, sbom, dependabot, image, container
- Secrets: `gitleaks git .` goes through the history, `gitleaks dir .` through the files of today. TruffleHog can ask the service whether the key is still valid: it is a real call, do it only on your own keys. Block at the moment of the push where the platform offers it.
- A secret found is changed, not only deleted: whoever has a copy of the history has it.
- Dependencies: one tool that reads all the lock files (`osv-scanner`, `trivy fs`), next to the one of the ecosystem.
- Images: `trivy image` or `grype` on the image that is published, not on the Dockerfile; again every week, because the faults appear afterwards.
- These tools run in the pipeline with its rights: version fixed with the complete hash, a job without secrets, only reading. A scanner is a dependency too.

## Trying the program from outside
kind: safe
when: zap, burp, nuclei, schemathesis, openapi, fuzz, libfuzzer, afl, atheris, jazzer, cargo fuzz, hypothesis, fast-check, property test, dast, dynamic
- Only on systems of your own, or with written permission, in a test environment with invented data.
- ZAP in passive mode at every change (`zap-baseline.py`), the active one at night, with a session of an ordinary user.
- From the OpenAPI document: Schemathesis sends limits, wrong types, missing fields, and finds the 500s.
- Fuzz a function that reads text or bytes: `go test -fuzz`, `cargo fuzz`, Atheris (Python), Jazzer (Java), libFuzzer and AFL++ (C, C++). One minute at every change, some hours at night; every input that broke something becomes a test.
- With a property the search is also good for rules: “read what I have written and get the same”, “the total never goes below zero” (Hypothesis, fast-check, jqwik, proptest).

## Bringing them into a project
kind: safe
when: baseline, sarif, quality gate, suppress, nosec, pre-commit, pull request, false positive
- One at a time, on the lines that change: an old project with eight hundred results at once makes everybody switch it off. The existing ones go in a baseline, with a plan.
- It stops the change only for rules that are right nine times in ten; the others are a comment.
- Time: a few minutes in the change, the rest at night.
- Every silence on one line, with the code of the rule and the reason. Count them: if they grow, the rule or the code is wrong.
- After every repair write the rule that would have found it: with Semgrep it is ten lines.
- The results in one place only (SARIF), with who looks at them. A report nobody reads is worse than none.

## Proving that they work
kind: check
- Put on a test branch one fault for each tool (a joined query, a false key in the form of a real one, an old library): it has to go red. Take it away: it has to go green.
- Look at the log of the tool: how many files it analysed, in which languages. Zero files and zero results look the same as a clean project.
- Look at the folders excluded and at the rules switched off in the configuration.
- Change the version of a tool in a change of its own: the new results are not the fault of who is working on something else.
