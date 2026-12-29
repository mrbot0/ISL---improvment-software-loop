---
title: JSON, YAML, TOML and XML
about: Configuration and data files: values that change type on the way, edits that keep the file readable, and parsers that trust too much.
language: json, yaml, toml, xml
checked: 2026-12
versions: YAML 1.1 and 1.2 read the same text differently, and the parser decides (PyYAML and Ruby 1.1, most others 1.2 or a mixture). TOML 1.0. JSON with comments is another format (.jsonc, tsconfig.json).
---
These files are read by programs that seldom say what they did not understand. A name written wrong is ignored, a value takes another
type, and the fault shows itself far away. The reader, not the format, has the last word: look at which program reads the file.

## Changing a file that others read
kind: idiom
- Change only the lines that are needed: keep order, indentation, quotes, comments and the last newline. Loading and writing again with a program loses comments and rewrites everything.
- Look up the name of a key in the documentation of the version in use, or in its schema: nearly all programs ignore an unknown key without a word.
- Do not write by hand what a tool writes: `package-lock.json`, `pnpm-lock.yaml`, `Cargo.lock`, generated manifests. Change the source and run the tool.
- After the change, load the file with the program that uses it and compare the result (`docker compose config`, `helm template`, `kubectl diff`, `npm pkg get`), not only the text.

## What becomes of a value
kind: data
when: version, null, true, false, : yes, : no, on:, : off, date, encoding, <<:, {{, xmlns, CDATA, NaN
- Versions, telephone numbers, postcodes and identifiers are text, in quotes: `1.10` as a number is `1.1`, and `007` is 7.
- Encoding UTF-8 without BOM; the BOM breaks many parsers at the first character.
- Dates in ISO 8601 with the zone. Durations and sizes with the unit in the name, `timeoutSeconds`.
- A key missing, a key with `null` and a key with an empty text are three things: say which one the reader expects.
- A key written twice is accepted by many parsers, and the last one wins.

### for: json
- No comments, no comma after the last element, only double quotes, no `NaN` nor `Infinity`.
- Whole numbers above 2^53 lose digits in JavaScript and others: send them as text.
- One record for each line (`.jsonl`) for logs and large exports: a single array has to be read whole.

### for: yaml
- With a 1.1 parser `no`, `off`, `on`, `yes` are booleans (the country `NO`, the key `on:` of a GitHub workflow), `22:30` is a number, `0123` is octal. Put them in quotes whatever the parser.
- Text that has `: ` or ` #`, or begins with `*`, `&`, `!`, `%`, `@`, `{`, `[`, `` ` `` needs quotes.
- `|` keeps the lines, `>` joins them; `|-` removes the last newline, which matters in keys, tokens and scripts.
- In double quotes `\` is an escape, in single quotes it is not: regular expressions and Windows paths in single ones.
- `<<: *base` is copied one level deep: a nested block is replaced, not joined. YAML 1.2 does not have it: js-yaml 5 reads it only if asked.
- In templates (Helm, Ansible) use `toYaml | nindent 8` and `quote`; `{{ x }}` at the beginning of a value needs quotes.

### for: toml
- After `[table]` all keys belong to it, up to the next one: general keys go at the top of the file.
- `[[name]]` adds an element to a list, `[name]` opens the table once: twice is an error.
- An inline table `{ a = 1 }` stays on one line in TOML 1.0, and cannot be extended further down.

### for: xml
- Elements belong to a namespace: a search for `item` finds nothing when the root has `xmlns="…"`. Give the parser a map of prefixes.
- `&` and `<` in text are written `&amp;` and `&lt;`; build with a library, never by joining strings. `CDATA` cannot contain `]]>`.
- Spaces and new lines between elements are text for many parsers; formatting again a signed document breaks the signature.

## Reading what comes from outside
kind: security
when: yaml.load, safe_load, DOCTYPE, ENTITY, SYSTEM, !!, DocumentBuilder, etree, XmlDocument, unmarshal, $ref, __proto__, SAXParser, xinclude
- Limit the size before parsing, and the depth: many nested brackets exhaust the stack.
- After parsing, check the shape with a schema that refuses unknown keys. Parsing says that it is well written, not that it is right.

### for: json
- Keys such as `__proto__` and `constructor`: do not merge a received object into another without checking the keys.

### for: yaml
- Tags `!!python/object`, `!ruby/object`, `!!javax…` create objects and may run code: `yaml.safe_load` in PyYAML, `YAML.safe_load` in Ruby, `SafeConstructor` in SnakeYAML before 2.0.
- Aliases that refer to aliases grow without end: set a limit (`maxAliases`, `maxAliasCount`), or do not accept YAML from outside.

### for: toml
- Few types and no references: the danger is in what the program does with the values. Commands, paths and addresses in a project file (`pyproject.toml`, `Cargo.toml`) are chosen by who wrote the project.

### for: xml
- External entities read files and call internal addresses, nested ones fill the memory: refuse `DOCTYPE` altogether (`disallow-doctype-decl` in Java, `DtdProcessing.Prohibit` in .NET, `defusedxml` in Python).
- Switch off XInclude, external schemas and external stylesheets as well. XSLT from outside is a program.
- For signed documents (SAML) read the values from the element that was verified, not from the first with that name.

## Secrets and environments
kind: security
when: password, secret, token, api_key, apiKey, credentials, private_key, connectionString, .env, Secret, base64, stringData
- No passwords, keys or tokens in the repository, not even “for tests”: a reference to the environment or to a secret store, and an `.env.example` with the names only.
- What was committed is known: change the secret, removing the line is not enough.
- A `Secret` of Kubernetes is base64, which hides nothing: sealed-secrets, SOPS or an external store.

## Checks
kind: tooling
when: $schema, jsonschema, yamllint, actionlint, kubeconform, taplo, xmllint, ajv, prettier, pre-commit, xsd
- `"$schema": "…"` in the file, or `# yaml-language-server: $schema=…`: the editor and `check-jsonschema` find wrong names and types.
- In CI one tool for each kind: `yamllint`, `actionlint` for GitHub workflows, `kubeconform` for Kubernetes, `taplo` for TOML, `xmllint --noout --schema x.xsd` for XML.
