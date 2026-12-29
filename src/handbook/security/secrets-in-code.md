---
title: Secrets in the code
about: Passwords, keys and tokens written in code, history, images, pages and logs: how to find them, what to do first, where to keep them.
group: crypto
cwe: 798, 259, 312, 532, 540
owasp: A07:2025, A02:2025
checked: 2026-12
---
A secret in a repository is known to all who had a copy, today and in the past. The repair is to change the secret. Deleting the
line is only cleaning, and the version before still has it.

## What goes wrong
kind: danger
- Public repositories are read by programs within minutes: a cloud key is used to start machines before its owner notices.
- A private repository has copies on every laptop, in the pipeline, in forks, in the tools that index the code: one of them is enough.
- What is given to the browser or to an app is public, however it is hidden: the text of the package can be read.
- The layers of an image keep the files deleted by a later line, and the values of `ARG` stay in its history.
- Severity: critical for a valid secret with access to data or money, wherever it is; high if you do not know whether it is still valid; low for one proved dead. Whether the repository is private changes the hurry, not the point.

## How to recognise it in the code
kind: signs
when: password = ", password = ', password: ", password: ', password=, secret = ", secret = ', secret: ', apiKey: ", apiKey: ', api_key = ", token = ", -----BEGIN, .env.local, dotenv, connectionString, DATABASE_URL, _authToken, .npmrc, appsettings.json, application.properties, SECRET_KEY, AWS_SECRET_ACCESS_KEY, import.meta.env, BuildConfig, IDENTIFIED BY
- Names near a constant: password, pwd, secret, token, key, credential, connection string with `user:password@`.
- Known beginnings: `AKIA` and `ASIA` (AWS), `sk_live_` and `rk_live_` (Stripe), `ghp_`, `gho_` and `github_pat_`, `glpat-`, `xoxb-` (Slack), `AIza` (Google), `npm_`, `-----BEGIN … PRIVATE KEY-----`, a JSON with `"type": "service_account"`.
- Files that should not be there: `.env`, `.pem`, `.p12`, `.jks`, `id_rsa`, `credentials.json`, `terraform.tfstate`, dumps, notebooks with their output, recordings of tests (`cassettes`).
- A default that works: `process.env.JWT_SECRET ?? 'dev-secret'`, `os.getenv("KEY", "changeme")`, `${DB_PASSWORD:postgres}`. In production, a missing variable becomes a known key without any error.
- Variables that the bundler writes into the page: `NEXT_PUBLIC_*`, `VITE_*`, `REACT_APP_*`, `EXPO_PUBLIC_*`, `PUBLIC_*`.
- `ARG TOKEN`, `ENV PASSWORD`, `COPY . .` without `.dockerignore`; secrets on the command line, visible in the list of the processes.
- `console.log(config)`, `logger.debug(headers)`, errors that carry the whole request, `printenv` in a pipeline.
- Comments, documentation, examples, and earlier versions: `git log -p -S'word'`.

## When one is found
kind: safe
when: secret, leak, rotate, revoke, history, git, filter-repo, gitleaks, trufflehog
- First: make a new one, put it in place, switch the old one off. In this order if the service cannot stop, the opposite if it is being abused.
- Never try whether it works from your machine without the owner: ask who has the service to look.
- Look at the log of the provider for uses that nobody recognises, from the day it was written, not from today.
- Then take it out of the code. Rewriting the history (`git filter-repo`) is useful only after the change: forks, copies and pages of old requests keep the value.
- In a report write the file, the line, the kind and the first four characters. Never the whole value, also not in a test or in the text of a commit.
- Close the door: a scan before the commit (`gitleaks`, `trufflehog`) and in the pipeline, the protection at the push of the platform, the names of files in `.gitignore`.

## Where to keep them
kind: safe
when: env, vault, secret manager, kms, config, environment, settings, configuration, credentials
- Best: none. The role of the machine, the workload identity, the sign-in of the pipeline with OpenID Connect give credentials that last an hour.
- Otherwise in a manager (of the cloud, Vault, of the platform where it runs), read at the start or when needed, with a different value for each environment and an owner.
- Files mounted in memory are better than variables: variables pass to child processes, and end in dumps and in pages of diagnosis.
- At the start check that all are there and that none has the example value; if not, stop with the name of the missing one.
- In the repository only `.env.example` with names and invented values. Encrypted files (`sops`, credentials of Rails) are right if the key is elsewhere.
- The browser calls your server, which adds the key. For the phone the same.
- In a build: `RUN --mount=type=secret,id=npm …`, never `ARG`.
- In the logs hide by name of the field, in one place, and put the secret in a type that does not print itself.

### for: javascript, typescript
Check with a schema at the start: `z.object({ JWT_SECRET: z.string().min(32) }).parse(process.env)`. `node --env-file=.env` (20.6+) only for development. pino: `redact: ['req.headers.authorization', '*.password']`. In Next.js `import 'server-only'` in the module that reads secrets.

### for: python
`os.environ["KEY"]`, which raises, not `os.getenv("KEY", "x")`. pydantic-settings with `SecretStr`: it prints asterisks, and `get_secret_value()` shows where it is used. Django: `SECRET_KEY` without a default, `SECRET_KEY_FALLBACKS` (4.1+) while changing it.

### for: java, kotlin
Spring: `${DB_PASSWORD}` without `:default`, `spring.config.import=configtree:/run/secrets/`, or the client of the manager. Lombok `@ToString.Exclude` on the secret fields. Android: `BuildConfig`, `strings.xml` and native code can all be read.

### for: csharp
`dotnet user-secrets` in development, and the provider of the vault in production. No passwords in `appsettings.json`. `ValidateOnStart()` on the options.

### for: go
A type with `func (Secret) String() string { return "***" }`, and `LogValue` for `slog`. Read `os.LookupEnv` and stop when it is missing. `-ldflags -X` writes the value in the program: never for a secret.

### for: php
`.env` outside the folder served by the web server. Laravel: `env()` only in `config/`, because after `config:cache` elsewhere it gives null. Delete pages with `phpinfo()`. `#[\SensitiveParameter]` (8.2+) keeps the value out of the traces.

### for: ruby
`ENV.fetch("KEY")` without a second argument. `rails credentials:edit --environment production`, with `config/credentials/production.key` out of the repository. `config.filter_parameters` covers the logs of the parameters.

## How to prove it
kind: check
when: test, secret, scan, env
- Scan the whole history, not only the last version: `gitleaks git .`, or `trufflehog git file://. --no-verification`. Without that option trufflehog tries the keys on the services: only with the consent of the owner.
- Start the program without each variable: it stops and says which one. With the example value: it stops as well.
- Build the frontend and search in the output for the names and the first characters of the secrets of the server. `docker history --no-trunc` and a search in the layers for the image.
- Call the program with a wrong key and with a failing service, then search the log for the value.
- The old secret is refused by the service: it is the only proof that the matter is closed.

## What looks like it and is not
kind: not
- Publishable keys: `pk_live_`, the key of Firebase or of maps in a page, a client identifier, a DSN of Sentry, public keys and certificates. Look at their limits at the provider.
- Example values in documentation, keys of local emulators, passwords of a database that lives only in a test container.
- Digests, identifiers and `integrity` of a lock file, which look random to a scanner. Put them in the list of the exceptions with a reason, one by one.
