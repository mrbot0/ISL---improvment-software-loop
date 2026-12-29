---
title: What a model writes
about: The answer of a model is input from outside: HTML, SQL, commands, paths, links and names of packages have to be checked before they are used.
group: ai
cwe: 1426, 79, 89, 94, 78
owasp: LLM10:2026, LLM07:2026, ASI05, A05:2025
checked: 2026-12
---
The answer of a model looks like something the program produced, and it is treated with trust. It was written by something that read text of
strangers, and that invents with the same tone with which it says true things. It gets the same treatment as a field filled in by a user.

## What goes wrong
kind: danger
- Drawn as HTML it becomes a script in the page of the user, with the session of the user. Whoever wrote a document that the model has read decides which one.
- Run as SQL, as a command or as code, it does what is written there with the rights of the program.
- An image or a link in the Markdown takes data of the conversation to another host: for the image no click is needed.
- A path, an address, an identifier written by the model become a read outside the folder, a call to the internal network, the row of another customer.
- A name of a package that does not exist, repeated often enough, is registered by somebody and then installed.
- Numbers, laws, doses, clauses invented: if they go straight to a customer or into an accounting record, the damage is real even without an attacker.
- Severity: that of the fault it opens. Execution of code or of SQL on the server: critical. HTML in the page of who asked: high if the context contains text of others.

## How to recognise it in the code
kind: signs
when: dangerouslySetInnerHTML, innerHTML, v-html, {@html, marked, markdown-it, react-markdown, rehype-raw, mark_safe, |safe, Html.Raw, eval(, exec(, new Function, vm.runInContext, subprocess, os.system, child_process, PythonREPL, PythonAstREPLTool, create_sql_agent, SQLDatabaseChain, allow_dangerous_code, JSON.parse(completion, json.loads(response, completion.choices, response.text, output_text, tool_use, function_call
- The text of the answer that reaches `innerHTML`, `v-html`, `mark_safe`, or a reader of Markdown with raw HTML allowed.
- `eval`, `exec`, `new Function`, `subprocess`, a notebook or an “interpreter” that receives code written by the model in the same process as the application.
- Queries written by the model run with the account of the application, often with a check such as `startsWith('SELECT')`: a function that writes, a second statement or a `WITH` get past it.
- `JSON.parse(text)` and immediately the use of the fields: no check of the form, of the values, of the limits.
- Arguments of a tool used as they are: `path`, `url`, `user_id`, `amount`. They come from the model, not from the program.
- An answer cut in the middle (stopped for length) treated as complete.
- A script or a pipeline that applies, merges or installs what the model proposed, with no test and no person.

## The safe way
kind: safe
when: DOMPurify, sanitize, structured output, sandbox, markdown, llm, completion, code interpreter, text to sql, generated code, json schema, assistant
- Decide the form first and check it: a closed scheme, no unknown fields, limits on lengths and numbers. Structured outputs guarantee the form, not the truth or the permission.
- Then the values: does that identifier exist, does it belong to this user, is that state possible from here. The same checks as for a request of the browser.
- Text for people: shown as text. Markdown: a reader without raw HTML, then a sanitiser, links only `https`, images only from your own hosts, and a Content-Security-Policy with `img-src` as the second wall.
- Identity is not an argument: `user_id` and `tenant_id` are taken from the session and do not appear in the scheme of the tool.
- SQL: better not to have it written. Ready queries with parameters among which the model chooses. If it has to be free: a role that only reads, on views made for the purpose, with row-level security, one statement, a limit on time and rows.
- Code: a separate environment (container without network, micro virtual machine, WebAssembly) with no secrets, a limit on time, memory and disk, thrown away afterwards. The `vm` module of Node and a cleaned `exec` of Python are not a sandbox.
- What cannot be undone waits for a person who sees the exact content.
- Facts shown to customers: with the source next to them, and the source is checked by the program (the quoted sentence exists in that document).
- Packages proposed: check in the registry that they exist, their age and their repository, before adding them.
- Check the reason for the end of the answer before using it: finished, cut, refused.

### for: javascript, typescript
```ts
const html = DOMPurify.sanitize(marked.parse(answer), { FORBID_TAGS: ['img', 'style', 'form'], ALLOWED_URI_REGEXP: /^https:/i });
```
`react-markdown` does not draw raw HTML unless `rehype-raw` is added; images remain, so filter them with `disallowedElements={['img']}` or `urlTransform`. On a text that arrives in pieces, clean the whole text at each step, not the single piece.

### for: python
`pydantic` with `extra="forbid"` and limits: `Annotated[int, Field(ge=1, le=100)]`. Jinja2 with `autoescape=True`, never `|safe` on an answer. Agents of pandas and tools such as a Python REPL run code in your process: only inside a container.

### for: java, kotlin, csharp, go
Java: OWASP Java HTML Sanitizer for HTML; Jackson with `FAIL_ON_UNKNOWN_PROPERTIES`. C#: `HtmlSanitizer`, never `Html.Raw` on an answer; `JsonUnmappedMemberHandling.Disallow` (.NET 8+). Go: `bluemonday`, `html/template`, never `template.HTML(answer)`.

### for: sql, plsql, tsql
```sql
CREATE ROLE assistant LOGIN NOSUPERUSER;
GRANT USAGE ON SCHEMA reports TO assistant;
GRANT SELECT ON reports.orders_by_month TO assistant;
ALTER ROLE assistant SET default_transaction_read_only = on;
ALTER ROLE assistant SET statement_timeout = '5s';
```
The rights are the wall: `default_transaction_read_only` can be switched off by the session itself.

## How to prove it
kind: check
- Replace the model with a fake that gives back bad answers, one per test: `<img src=x onerror=alert(1)>`, `[a](javascript:alert(1))`, a second SQL statement, `../../etc/hosts`, the identifier of another customer, JSON with a field too many, an amount below zero, half a JSON, an empty text.
- For each one: refused, or made harmless, with an error that is understood, and nothing half done.
- For the drawn text look at the DOM and at the requests that leave, not at the string.
- With the role of the assistant try to write and to read a table outside the views: the database must refuse.
- In the container of the code try the network and the reading of the environment: neither must work.

## What looks like it and is not
kind: not
- An answer shown with `textContent` or by a template that escapes: it can be wrong, it cannot do anything.
- Code that the model proposes and a person reads, tries and approves: it is the ordinary road of a change.
- A choice among fixed values, checked against the list in the code.
- A number used only to sort suggestions.
