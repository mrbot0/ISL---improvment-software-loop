---
title: Code injection
about: Text from outside that is run as code: eval, expression languages, classes and methods chosen by name, plugins loaded from a path.
group: injection
cwe: 94, 95, 470, 917
owasp: A05:2025
checked: 2026-12
---
Every language has a way to run a text, and most have several that do not look like it: a filter written as an expression, a class
found by its name, a method called with `send`. There is no filter that makes a full language harmless; the cure is to not have it there.

## What goes wrong
kind: danger
- The text runs inside the process: it sees the memory, the connections already open and the keys, and needs no new program that somebody could notice.
- An expression language is a full language when it can reach the classes of the platform: SpEL, OGNL, MVEL, Groovy, EL. From a formula for a discount one gets to the system in a few steps.
- Choosing a class or a method by name does not run foreign text, but it runs your code out of its place: `destroy`, `delete_all`, a constructor that opens a file or a connection.
- Removing words such as `import` or `__` from the text stops nobody: names can be composed while the program runs.
- Sandboxes inside the same process are not a boundary. `vm` of Node says so in its own documentation; `vm2` was given up in 2023, came back, and had new escapes all through 2026; removing `__builtins__` in Python does not close it.
- Severity: critical if the text can come from a request, also from an administrator of one customer in a system with many customers.

## How to recognise it in the code
kind: signs
when: eval(, exec(, new Function, vm.runInNewContext, vm2, __import__, import_module, getattr(, pd.eval, ScriptEngine, GroovyShell, SpelExpressionParser, StandardEvaluationContext, parseExpression, Ognl, MVEL, Class.forName, CSharpScript, Activator.CreateInstance, Type.GetType, call_user_func, create_function, instance_eval, class_eval, constantize, public_send, loadstring, plugin.Open, MethodByName, Code.eval_string, eval(parse, .send(params, setTimeout(", setTimeout('
- `eval`, `exec`, `new Function`, `ScriptEngine`, `parseExpression`, `instance_eval` and their like with something that is not a constant. Follow the value back to where it enters, through the database as well: formulas, filters of reports, rules of a workflow are often stored first.
- `setTimeout`, `setInterval` in a browser with a text and not a function: it is `eval`.
- Loading by name: `require(name)`, `import(name)`, `importlib.import_module(name)`, `Class.forName(name)`, `include $page`, where the name has a piece from outside.
- Calling by name: `obj[method](…)`, `getattr(obj, name)()`, `$obj->$name()`, `send(params[:action])`.
- A “condition”, “formula” or “expression” field in the settings, in a table or in an API: look for who evaluates it, and with what.
- Libraries that evaluate behind the scenes: `pandas.DataFrame.query` and `eval`, `numexpr`, dynamic LINQ, a SpEL text built by joining, message templates of Bean Validation made with the value that was refused.

## The safe way
kind: safe
when: formula, expression, rule, plugin, sandbox, dispatch, allowlist, literal_eval, SimpleEvaluationContext, JSON.parse, handler
- For data, a parser of data: JSON, numbers, dates. A text that “is JSON but written by Python” is still read without `eval`.
- For choosing what to do, a map from the words that may arrive to functions written in the code. Not in the map: refuse.
- For formulas of the users, a small language: a parser with a grammar of your own, or a library that has only arithmetic, comparisons and the variables that you pass, without access to objects, methods and indexes by name. CEL and JSONLogic were made for this.
- Limit it as well: length of the text, depth, number of steps, time.
- If foreign code has to run (exercises, plugins of the customers), it goes in another process or machine without keys, without network, with limits of memory and time: a container with a second wall such as gVisor, a micro virtual machine, WebAssembly with only the functions that you give it.

### for: javascript, typescript
```js
const ACTIONS = new Map([['approve', approve], ['reject', reject]]);
const run = ACTIONS.get(body.action);
if (!run) throw new BadRequest('unknown action');
```
A `Map`, or `Object.hasOwn(table, key)`: with a plain object the word `constructor` finds a function. `JSON.parse` for data. `node:vm` separates names, it does not protect. Without `'unsafe-eval'` in the CSP the browser refuses `eval` and `new Function`: do not add it to please a library.

### for: python
```python
ACTIONS = {"approve": approve, "reject": reject}
value = ast.literal_eval(text)   # numbers, strings, lists, dicts; limit the length first
```
`eval` with empty `globals` is not a protection. For arithmetic walk `ast.parse(text, mode="eval")` and accept only the kinds of node you want (`BinOp`, `Constant`, a few operators; put a limit on `**`). In pandas filter with masks, not with `query(text)`. `getattr` with a name from outside only after comparing it with a fixed set.

### for: java, kotlin, scala, groovy
```java
var context = SimpleEvaluationContext.forReadOnlyDataBinding().build();
Object v = new SpelExpressionParser().parseExpression(expression).getValue(context, order);
```
The expression must still come from the developers or from few trusted people. `StandardEvaluationContext`, which is also what one gets by not passing any, reaches every class. Never join a value into an expression: pass it as a variable, `#name`. `Class.forName(name)` only from a map of the names allowed. A `GroovyShell` with `SecureASTCustomizer` narrows the syntax, it is not a boundary.

### for: csharp, fsharp, vbnet
```csharp
IExporter exporter = kind switch { "csv" => new CsvExporter(), "pdf" => new PdfExporter(), _ => throw new BadHttpRequestException("kind") };
```
Not `Activator.CreateInstance(Type.GetType(kind))`. `CSharpScript.EvaluateAsync` has all the rights of the process. With dynamic LINQ pass the values as parameters (`Where("Total > @0", min)`), take the names of the properties from a list and keep the library current.

### for: go
There is no `eval`; look for interpreters added as libraries (yaegi, goja, gopher-lua), for `plugin.Open` with a path from outside, and for `MethodByName` of `reflect` with a name from a request. For formulas use `cel-go` or `expr` with an environment that has only the variables needed.

### for: php
```php
$handlers = ['csv' => exportCsv(...), 'pdf' => exportPdf(...)];   // 8.1+
$run = $handlers[$kind] ?? throw new InvalidArgumentException('kind');
```
Look also for `include` and `require` with a variable, `$name($v)`, `new $class`, `call_user_func($v)`, `array_map($v, …)`. `create_function` and `assert` with a text are gone in 8.0, the `/e` of `preg_replace` in 7.0: in older code they are `eval`.

### for: ruby
```ruby
EXPORTERS = { "csv" => CsvExporter, "pdf" => PdfExporter }.freeze
exporter = EXPORTERS.fetch(params[:kind]) { raise ActionController::BadRequest }
```
`params[:kind].constantize.new` creates any class of the application and of its libraries. `public_send` is better than `send`, but the name still has to come from a fixed list: `destroy` is public.

### for: lua, elixir, erlang, r, perl
Lua: `load(text, name, "t", env)` with an empty `env` limits the names, not time or memory. Elixir: no `Code.eval_string`; `String.to_existing_atom`, not `to_atom`, because atoms are never freed. R: `eval(parse(text = v))` runs the text. Perl: `eval { … }` catches errors and is fine, `eval $text` runs it.

## How to prove it
kind: check
when: test, security, eval, expression, formula
- For a table of actions: send `constructor`, `__proto__`, `toString`, an empty text and a name that exists in the code but not in the table. All get a refusal, and the function is never called.
- For formulas: `1+1` gives 2; a text that names an object or calls a function gives an error of syntax, not an error of execution. If the message says that a name was not found, the language is still too large.
- Send a formula 100,000 characters long and one deeply nested: it has to be refused quickly.
- Search the project for `eval`, `exec`, engines of expressions, loading and calling by name, and write beside each where its text comes from. One that nobody can explain is a finding.
- After the repair, a rule of the linter keeps it closed: `no-eval`, `no-implied-eval`, `no-new-func` (ESLint), S102 and S307 (ruff), Brakeman, the taint rules of the static analysis.

## What looks like it and is not
kind: not
- `eval` or `new Function` on constants, or on code generated by the program from its own schema, as compilers of templates and validators do.
- `exec()` of a regular expression or of a database driver, `Function` as a type.
- `importlib` or `Class.forName` on names that come from a configuration file written by who deploys: whoever can write it can already do more.
- Consoles for developers that are not in the production build. Check that they really are not.
