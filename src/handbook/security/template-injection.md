---
title: Template injection
about: Text from outside that becomes part of a template and not one of its values: Jinja2, Twig, Freemarker, Thymeleaf, ERB, Handlebars, Razor.
group: injection
cwe: 1336, 94
owasp: A05:2025
checked: 2026-12
---
A template is a program. A value shown by a template is escaped and harmless; the same value joined into the text of the template is
compiled and run on the server. The difference is one line of code, and both give the same page in every normal test.

## What goes wrong
kind: danger
- Most engines can reach the objects they are given and, from there, the classes of the language: from an expression that is calculated to a command on the server is a short way in Jinja2, Twig, Freemarker, Velocity, Thymeleaf, ERB, Razor.
- Even a small engine leaks: a template that can name the variables of the context reads settings, keys and data of others.
- It is often taken for cross-site scripting, because `<b>x</b>` works there too. The one is in the browser of a user, the other on your server.
- The usual ways in: the text of a mail or of a notice that customers can personalise, an error page that repeats the address, the name of a view built from a parameter, a preview.
- Severity: critical with engines that run code and a value that comes from outside. High when only trusted people of one customer can write templates, but the server is shared with others.

## How to recognise it in the code
kind: signs
when: render_template_string, from_string, Template(, Environment(, Handlebars.compile, ejs.render, pug.render, pug.compile, _.template, renderString, createTemplate, template_from_string, Blade::render, ERB.new, freemarker, Velocity.evaluate, templateEngine.process, RazorEngine, RazorLight, Scriban, Liquid, template.New, template.Parse, render inline:, res.render, str.format
- The function that takes the text of the template receives something other than a constant: joined, formatted, read from a table that users can write.
- The first formatting done by one tool and the second by another: an f-string or a `sprintf` whose result is given to the engine, a page made by PHP that is then read by Vue or Angular in the browser.
- The name of the view built from a request: `return "user/" + page` in Spring with Thymeleaf, `render(params[:view])`, `res.render(req.query.page)`.
- All the parameters passed as context: `res.render('x', req.query)`. In EJS and others the options of the engine travel in the same object, and one of them may be code.
- Template texts in the database: who can write that column, and in how many ways?
- The formatting of the language with a format from outside: `fmt.format(obj=obj)` in Python reads attributes and indexes of what it is given, and from there the global variables of the module.

## The safe way
kind: safe
when: render, template, context, sandbox, SandboxedEnvironment, partial, view, mail template, autoescape, Liquid, Mustache
- The template is a file of the project. What comes from outside is only ever a value of the context.
- The name of the view is chosen from a map written in the code.
- Pass to the template the few fields it shows, not the request, the session, the settings or an object of the ORM with its methods.
- If customers write templates, use an engine without code: Liquid, Mustache, or placeholders replaced by hand from a list (`{first_name}`, `{order_number}`). Limit length, loops and time, and escape the result like any other text.
- A sandboxed mode of a full engine is a second wall. It has been passed more than once in all of them: keep it current and put what runs there in a process without keys.

### for: python
```python
return render_template("hello.html", name=name)               # name is a value
return render_template_string("<h1>Hello " + name + "</h1>")  # name is code: the hole
```
Jinja2 by itself has `autoescape=False`: use `Environment(autoescape=select_autoescape())`. For templates of the customers `jinja2.sandbox.ImmutableSandboxedEnvironment`, passing plain dicts and texts. `string.Template(text).safe_substitute(names)` only replaces names, and is enough for many notices. No `str.format` with a format from outside.

### for: javascript, typescript
```js
const page = Handlebars.compile(fs.readFileSync('hello.hbs', 'utf8'));   // once, from a file
res.send(page({ name: req.body.name }));
```
Compile only files of the project. EJS, Pug, Nunjucks, `_.template` and doT turn a text into JavaScript. With EJS pass a new object with the fields you need, never `req.query` or `req.body` whole. Handlebars: do not switch on `allowProtoMethodsByDefault` or `allowProtoPropertiesByDefault`.

### for: java, kotlin, scala, groovy
```java
private static final Map<String, String> VIEWS = Map.of("profile", "user/profile", "orders", "user/orders");
String view = Optional.ofNullable(VIEWS.get(page)).orElseThrow(NotFoundException::new);
```
Spring with Thymeleaf evaluates the name of a view that contains an expression (`__${…}__`): never join a request into it. A handler that returns `void` uses the address as name of the view: return an explicit one. Freemarker: `setNewBuiltinClassResolver(TemplateClassResolver.ALLOWS_NOTHING_RESOLVER)`, `setAPIBuiltinEnabled(false)`. Velocity: the `SecureUberspector`. In Thymeleaf `th:text`, not `th:utext`.

### for: csharp, fsharp, vbnet
Razor compiled from a text (RazorEngine, RazorLight) is C# with all its rights: only for files of the project. For texts of the customers, Fluid or Scriban with a model of plain fields and with their limits on loops and recursion set.

### for: go
```go
var page = template.Must(template.ParseFS(files, "views/*.html"))
err := page.ExecuteTemplate(w, "hello.html", map[string]string{"Name": name})
```
A template can call every exported method and field of what it receives: give it a struct made for the page, not the user, the request or the connection. `html/template` for pages: `text/template` escapes nothing. Never `Parse(fmt.Sprintf(…, name))`.

### for: php
```php
echo $twig->render('hello.html.twig', ['name' => $name]);
```
Not `$twig->createTemplate($text)` and not the function `template_from_string` with a text from outside. For customers, the `SandboxExtension` with a policy that lists tags, filters, methods and properties. Laravel: `Blade::render($text)` compiles to PHP. Smarty: `string:` and `eval:` resources only with constants, and a security policy (`enableSecurity()`).

### for: ruby
`ERB.new(text).result(binding)` runs Ruby: only on files of the project. No `render inline:` with interpolation, and no `render params[:page]`: choose from a hash. For customers, the `liquid` gem with `Drop` classes that expose only what is wanted.

### for: vue, svelte, html
A page made by the server that contains text of a user inside the element where Vue, Angular or Alpine starts is compiled in the browser: `{{ … }}` in a comment becomes code. Pass data as JSON or attributes, put `v-pre` (`ngNonBindable`) on the blocks made by others, and use the build of Vue without the compiler.

## How to prove it
kind: check
when: test, security, template, render, preview
- Send in each field that ends up in a page, a mail or a PDF: `{{7*7}}`, `${7*7}`, `<%= 7*7 %>`, `#{7*7}`, `{7*7}`. The result must show the text as it was written. If 49 appears, it is this fault, and critical until the contrary is proved.
- A field with `{{` alone must not give an error of the engine: an error of syntax is the proof that the text was compiled.
- For the name of the view: `../x`, `__${7*7}__`, and a name not in the list give 404.
- A test on the context: the keys passed to the template are exactly those of the list, none of the settings.
- Search all the calls that take a text and not a file, and check where the text comes from, through the database too.

## What looks like it and is not
kind: not
- A constant text in the code given to `render_template_string` or `Template(…)`, with the values passed apart.
- A user who sees `{{7*7}}` unchanged: the value was escaped as it should be.
- HTML of the user that is shown unescaped by a fixed template (`|safe`, `{{{ }}}`): it is cross-site scripting, to be repaired there.
- Templates edited by the administrators of the whole installation, who can already deploy code. Say it, with a low priority.
