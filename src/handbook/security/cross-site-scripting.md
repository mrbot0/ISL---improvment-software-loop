---
title: Cross-site scripting
about: Text of somebody else that becomes HTML or script in the page of a user: doors of each framework, contexts, sanitizers, how to prove it.
group: browser
cwe: 79, 80, 83, 87, 116
owasp: A05:2025
checked: 2026-12
---
Frameworks of today escape what they show, so this fault now lives in the exceptions: the raw door of a template, an address in `href`,
data written inside a script, HTML that is really wanted, old pages without a framework. The place of output decides what is dangerous.

## What goes wrong
kind: danger
- Script of somebody else runs with the identity of who looks at the page: it reads what they see, calls the API in their name, changes the page, records what is typed. `HttpOnly` cookies are not read, but the calls carry them all the same.
- Stored: in a comment, in the name of a file, in a profile, in a ticket. It reaches everybody who opens the page, often the staff in the back office, where the rights are greatest.
- Reflected: in an address that is opened with a click. In the browser (DOM): the server never sees it, because it is in the part after `#`.
- Also where nobody thinks of a page: mails in HTML, PDF made from HTML on the server (there it reads local files and internal addresses), applications in Electron and WebView, where it can reach the machine.
- Severity: critical when it is stored and seen by administrators, or in a desktop application with access to the system; high when stored or in a page with a session; medium when it takes an unlikely action.

## How to recognise it in the code
kind: signs
when: innerHTML, outerHTML, insertAdjacentHTML, document.write, dangerouslySetInnerHTML, v-html, {@html, [innerHTML], bypassSecurityTrustHtml, unsafeHTML, srcdoc, createContextualFragment, .html(, setHTMLUnsafe, |safe, mark_safe, Markup(, autoescape, <%-, {{{, !{, Html.Raw, MarkupString, th:utext, template.HTML, text/template, {!!, |raw, html_safe, raw(, echo $, <%=, javascript:, marked, res.send(
- The raw doors of the templates (`dangerouslySetInnerHTML`, `v-html`, `{@html}`, `|safe`, `Html.Raw`, `th:utext`, `{!! !!}`, `html_safe`, `<%-`) and of the browser (`innerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`), with something that is not a constant of the code or the result of a sanitizer called right there.
- Addresses: `href`, `src`, `action`, `formaction`, `xlink:href` and `window.open` with a value from outside. Escaping does not touch `javascript:`.
- Data in a script: `<script>var user = {{ user|tojson }}</script>` is right only with the function made for it; `JSON.stringify` alone lets `</script>` close the block.
- Attributes without quotes, `onclick="…{{ v }}…"`, styles: escaping for HTML is not enough there.
- HTML composed by hand in the server: `res.send('<h1>' + q + '</h1>')`, `"<td>" + name`, error messages that repeat the parameter.
- An answer of the API with user text and `Content-Type: text/html`, which is the default of several frameworks when one returns a text.
- Markdown turned into HTML: most libraries let HTML and `javascript:` links through.
- Something done after the sanitizer: replacing, joining, cutting, decoding, adding links.
- `$(value)` in jQuery: a text that starts with `<` is created as HTML.

## The safe way
kind: safe
when: escape, sanitize, DOMPurify, textContent, createElement, setHTML, nonce, encode, autoescape, href, URL, markdown, render
- Show text as text: the normal interpolation of the framework, `textContent` in the browser. Do not clean on the way in: keep what was written, and escape on the way out for the place where it goes.
- When HTML is wanted: a maintained sanitizer with a list of allowed tags and attributes, called as the last step just before the raw door. Put the pair (sanitizer plus door) in one component, and forbid the door elsewhere with a rule of the linter.
- Addresses: parse, allow `https:`, `http:`, `mailto:` and relative ones, refuse the rest.
- Data for a script: a block `<script type="application/json">` with `<` written as `\u003c`, or an attribute `data-…`, read by a script of your own.
- No values from outside in `on…` attributes, in `style`, in names of tags and attributes. Handlers are attached in the code.
- Second wall: a CSP with nonce and without `unsafe-inline`, Trusted Types (in all current browsers since 2026), `HttpOnly` cookies, user files on another domain.

### for: javascript, typescript
```jsx
<a href={safeUrl(site)}>{name}</a>
<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />
```
```js
export function safeUrl(v) {
  try { const u = new URL(v, location.origin); return ['https:', 'http:', 'mailto:'].includes(u.protocol) ? u.href : '#'; } catch { return '#'; }
}
```
React escapes children and attributes, not the value of `href` before version 19. Angular cleans `[innerHTML]` by itself: `bypassSecurityTrust…` is what to look for. In Node DOMPurify needs jsdom, kept current; `sanitize-html` does without. `Element.setHTML()` sanitizes in the browser, but is not everywhere yet: check that it exists. JSON in a page: `JSON.stringify(data).replace(/</g, '\\u003c')`. In Express `res.json`, or `res.type('text/plain')`, not `res.send` of a text with user data.

### for: vue, svelte, html
Vue `v-html`, Svelte `{@html}` and Astro `set:html` escape nothing: sanitize in the same line. `:href` and `:src` with an address of the user need the check of the protocol. `v-bind="object"` and `{...object}` with keys from outside add attributes such as `onclick`. No template compiled in the browser from text of the server.

### for: python
Jinja2 by itself does not escape: `Environment(autoescape=select_autoescape())`; Flask does it for files ending in `.html`, `.htm`, `.xml`, `.xhtml`, `.svg`. Django: `format_html("<b>{}</b>", name)`, not `mark_safe(f"…")`; data in a script with `{{ data|json_script:"data" }}`. To clean HTML: `nh3` (`bleach` is no longer developed). FastAPI: `HTMLResponse` with joined text is the hole. Attributes always in quotes.

### for: java, kotlin, scala, groovy
Thymeleaf `th:text`, not `th:utext`; in a script `<script th:inline="javascript">` with `[[${v}]]`. In JSP `${v}` does not escape: `<c:out value="${v}"/>` or `fn:escapeXml`. By hand, OWASP Java Encoder: `Encode.forHtml`, `forHtmlAttribute`, `forJavaScript`. To clean HTML: OWASP Java HTML Sanitizer, or jsoup with `Safelist`. A `@RestController` that returns a `String` may answer with `text/html`: declare `produces`.

### for: csharp, fsharp, vbnet
Razor escapes `@v`; `Html.Raw`, `MarkupString` in Blazor and `new HtmlString` do not. Data in a script: `Json.Serialize` in Razor, which escapes `<`; do not set `JavaScriptEncoder.UnsafeRelaxedJsonEscaping` for a page. To clean HTML: the package `HtmlSanitizer`. `Content(text, "text/html")` with user data is the hole.

### for: go
`html/template` escapes according to the place, scripts and addresses included; `text/template` does not escape. `template.HTML(v)`, `template.JS`, `template.URL` say “trust me”: only on constants or after `bluemonday`. `fmt.Fprintf(w, "<p>%s", v)` is the hole; without a `Content-Type` Go guesses, and may guess HTML.

### for: php
`htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')` at each `echo`; Blade `{{ }}` does it, `{!! !!}` does not; Twig `|raw` does not. Data in a script: `json_encode($v, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT)`, or `Js::from()` in Laravel. To clean HTML: `symfony/html-sanitizer` or HTML Purifier, not `strip_tags`, which leaves attributes on the tags it allows.

### for: ruby
Rails escapes `<%= %>`; `raw`, `html_safe`, `<%==` do not, and `"…#{v}…".html_safe` is the commonest form. `sanitize(html, tags: […])`, `tag.p(v)`, `safe_join`. `link_to v, url` with an address of the user needs the check of the protocol. ERB and Sinatra outside Rails do not escape: `ERB::Util.html_escape`.

### for: swift, dart
In a WebView load pages with user text through a template that escapes; `evaluateJavaScript("show('\(v)')")` is an injection: pass the value with `callAsyncJavaScript(_:arguments:…)`, or as JSON.

## How to prove it
kind: check
when: test, security, xss, render, escape, sanitize
- Put a harmless mark in each field: `"><b data-x="1">x</b>` and `</script><b data-x="1">`. In the page `document.querySelector('[data-x]')` must be null, and the text must be read as it was written.
- For addresses: `javascript:void(0)`, ` JavaScript:void(0)` with a space in front, `java` followed by a tab and `script:void(0)`, `data:text/html,x`: the `href` that comes out is `#` or is missing.
- Use a real browser (Playwright) or a parser of HTML on the answer, not a search of text in it: `&lt;b` and `<b` have to be told apart.
- For the sanitizer: a table of what must remain (`<b>`, lists, https links) and of what must go (`on…` attributes, `style`, `iframe`, `svg` with a script, unclosed tags).
- Every place where the same field is shown: list, detail, mail, PDF, title of the page, administration.
- When you repair, do not transform the data already stored: change the output. Otherwise `O&#39;Brien` appears everywhere.

## What looks like it and is not
kind: not
- `dangerouslySetInnerHTML`, `v-html` or `|safe` on constants, on icons of the project, on the output of a sanitizer called right there with nothing after it.
- Values escaped by the normal interpolation, also when they look frightening in the database.
- `innerHTML = ''` to empty an element; `innerHTML` with numbers or with words of a fixed list.
- Text of the user in an answer `application/json` or `text/plain` with `X-Content-Type-Options: nosniff`.
- HTML written by the editors of the site in a CMS, if they are trusted to publish pages: propose the sanitizer, with the priority of who can sign in there.
