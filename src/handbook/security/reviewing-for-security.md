---
title: Reviewing code for security
about: The order of work of an auditor: from the entrances to the dangerous calls, what to look at in a change, and the evidence a finding needs.
group: method
checked: 2026-12
---
Reading files from the first to the last finds style. Faults of security are found by following a value from where it enters to where it does
something, and by asking of each action who may do it. The result is not a list of suspicions: it is a few facts, each with a proof.

## The order of the work
kind: safe
when: audit, security review, vulnerability, finding, threat, pentest, review, attack surface, scope, entry point, sink, taint, trust boundary
- 1. What does it protect, and from whom: which data, which actions, which people (nobody, user, another customer, collaborator, administrator). Ten lines are enough. Without them a list of refusals cannot be judged.
- 2. List the entrances: routes, consumers of queues, scheduled jobs, commands, webhooks, files imported, messages between windows, tools given to a model.
- 3. For each entrance two questions: who may call it, and on which objects. Look where the answer is written in the code: middleware, decorator, condition in the query. “It is checked by the interface” is a no.
- 4. List the dangerous calls (database, shell, files, network, HTML, deserialisation, templates, redirects) with a search on the whole project.
- 5. Join the two: from the dangerous call go backwards until a constant or an entrance. It is quicker than going forwards, because the dangerous calls are few.
- 6. Then what no search finds: order of the steps, limits, repetitions, two requests together, what happens on an error.
- 7. Configuration, dependencies, pipeline, images: half of the serious faults are there.
- Begin from what can be reached without signing in, then from what touches money, identity, files and administration. If time ends, say what was not looked at.
- For every fault found search for its brothers: the same call, the same author, the same copied function.

## The entrances, by language
kind: signs
when: app.get, app.post, router., @app.route, @router, APIRouter, urlpatterns, @RestController, @RequestMapping, @GetMapping, @PostMapping, @KafkaListener, @Scheduled, MapGet, MapPost, [HttpPost], ControllerBase, HandleFunc, Route::, $_GET, $_POST, $_REQUEST, params[, req.body, req.query, req.headers, request.args, request.form, process.argv, sys.argv, os.Args, onmessage, use server
- A value comes from outside also when it passes through a header, a cookie, the name of a file, a column written by a user, the message of a queue, a token decoded and not verified, the answer of another service or of a model.
- Look for the route without the check that its neighbours have: put them one under the other, and the hole can be seen.

### for: javascript, typescript
Express: `app.METHOD`, `router.METHOD`, and the order of `app.use`: what is registered before the authentication does not have it. Next.js: files `route.ts`, every function with `'use server'` (it is a public address, also if no page uses it), `proxy.ts` that alone is not a check. NestJS: controllers without `@UseGuards`. Fastify: `preHandler` for each group.

### for: python
Django: `urls.py`, views without `login_required` or `permission_classes`, `@csrf_exempt`. DRF: `get_queryset` that returns `.all()`. FastAPI: routes without `Depends(current_user)`. Flask: `@app.route`, `before_request`. Celery: the arguments of the tasks.

### for: java, kotlin, scala, groovy
Spring: `@…Mapping`, the order of `requestMatchers`, `permitAll()`, `@PreAuthorize` missing on one method of the service; repositories with `findById` used without the owner; `@KafkaListener`, `@Scheduled`; actuator.

### for: csharp, fsharp, vbnet
`[AllowAnonymous]`, missing `[Authorize]`, `MapGet` without `RequireAuthorization()`, `FallbackPolicy`; model binding on entities; `BackgroundService`; hubs of SignalR; Razor Pages with `OnPost…` handlers.

### for: go, rust
Go: `HandleFunc`, `r.Get`, groups with `r.Use`; `r.PathValue`, `r.FormValue`, `json.NewDecoder(r.Body)`. Rust: `Router::route`, extractors `Path`, `Query`, `Json`; handlers without the extractor of the user; `.layer` applied only to the routes registered before it.

### for: php, ruby
Laravel: `routes/*.php`, groups with `middleware`, `$request->all()`, `authorize()` that returns `true` in a FormRequest. Plain PHP: every `.php` file under the public folder. WordPress: `wp_ajax_nopriv_`, `permission_callback` with `__return_true`. Rails: `routes.rb`, `skip_before_action`, `params.permit!`, `find(params[:id])` not starting from `current_user`.

### for: c, cpp
`recv`, `read`, `fread`, `getenv`, `argv`, callbacks of parsers, ioctl, messages of IPC: for each, where the length comes from.

## The dangerous calls to search for
kind: signs
when: query(, execute(, raw(, exec(, eval(, system(, spawn(, subprocess, Runtime.getRuntime, ProcessBuilder, Process.Start, innerHTML, dangerouslySetInnerHTML, render_template_string, pickle, yaml.load, unserialize, ObjectInputStream, BinaryFormatter, readFile, sendFile, redirect(, fetch(, requests.get, HttpClient, curl_exec, XMLReader, DocumentBuilder, md5, Math.random, verify=False, jwt.decode
- Database with joined text: pages `sql-injection`, `nosql-injection`. Commands: `command-injection`. Code and templates: `code-injection`, `template-injection`.
- HTML without escaping: `cross-site-scripting`. Redirects: `open-redirect`. Requests to an address that came from outside: `server-side-request-forgery`.
- Files with a name from outside: `path-traversal`, `file-upload`, `archives`. Objects rebuilt from bytes: `insecure-deserialization`. XML: `xml-external-entities`.
- Whole bodies copied on an object: `mass-assignment`, `prototype-pollution`. Objects read by identifier alone: `broken-access-control`, `multi-tenancy`.
- `md5`, `sha1`, `ECB`, `Math.random`, `rand()` near passwords, tokens, signatures: `cryptography`, `randomness`, `password-storage`. `verify=False`, `alg`, `decode` without verification: `tls-and-certificates`, `json-web-tokens`.
- `catch` that returns `true`, a value or nothing at all: `failing-open`. Read, check and write in two steps: `race-conditions`.

## Reviewing a change
kind: safe
when: diff, pull request, merge request, commit, review, patch, change, regression
- Read first what was removed: a check, a condition in the `WHERE`, a middleware, a test, a limit. What is taken away makes less noise than what is added.
- A new entrance: authentication, permission on the object, scheme of the input, limit, trace. All five, or a reason.
- A new field in a type: does it go out in an answer, may it be written from outside, does it end up in a log.
- A new parameter that reaches old code: the old function counted on values that were always good.
- Changes to files of configuration, of the pipeline, to lock files, to permissions: read them line by line, also when there are many.
- Look at the lines around, and at who calls the function that was changed: the fault is often in the file that is not in the change.
- A test that changes its expected value from “refused” to “accepted” asks for an explanation.
- A repair of a fault: does it close the cause, or only the example of the report? Try the same with another method, another letter case, another encoding, another road.

## The evidence a finding needs
kind: check
when: finding, evidence, proof, exploitability, reproduce, severity, report, confidence, false positive
- Entrance: file and line, who can reach it, with which identity.
- Path: the calls in between, each with file and line. If a step is supposed, write that it is supposed.
- Dangerous point: the line, and what happens there with the value that arrives.
- What should have stopped it, and why it does not: the filter of the framework, the type, the check higher up. It is the question that removes most of the false alarms: open those files, do not imagine them.
- Proof: a test that fails today and passes after the repair, with a harmless value. If it cannot be run, say so, and lower the confidence.
- Consequence in one sentence, in terms of the program: “a customer reads the invoices of another”, not “possible IDOR”.
- Repair: the smallest one that closes the cause, in the style of the project, and the brothers to correct with it.
- Certain, probable, to be verified: one of the three on every finding. Five certain ones are worth more than fifty possible.

## What is not a finding
kind: not
- A dangerous function with a constant inside. A name such as `password` in a test or in an example.
- A missing header, a version shown, a cookie without an attribute where the cookie holds nothing: one line at the end, together.
- A fault that needs the rights that it would give.
- What was already found and accepted, with its reason in writing: check that the reason still holds, and do not report it again.
