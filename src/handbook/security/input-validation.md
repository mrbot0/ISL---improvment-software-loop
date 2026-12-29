---
title: Checking what comes in
about: Type, length, range and form of what arrives from outside; regular expressions that let too much through or never end; Unicode and numbers.
group: injection
cwe: 20, 1287, 1284, 1333, 625, 180
owasp: A05:2025
checked: 2026-12
---
A check at the entrance does not replace parameters, escaping and permissions: it makes the rest of the code work on values of the kind
it was written for. The faults are of three sorts: no check, a check that says yes too often, a check that costs more than the work.

## What goes wrong
kind: danger
- A value of another kind: a list or an object where a text was expected. Comparisons, `length`, `includes`, `startsWith` give an answer all the same, and it is the wrong one.
- Without a maximum length or number: a text of 50 MB, a page of a million rows, ten thousand identifiers in a list, a name that fills the column and fails later.
- Numbers: a negative quantity gives money back, `NaN` makes every comparison false, `1e9` is an integer for many parsers, a large identifier loses its last digits in JavaScript.
- A regular expression with repeated groups inside a repetition, or alternatives that overlap, takes exponential time on a text of forty characters: one request stops the process.
- Checking first and transforming after: decoding, normalising, trimming, small letters done after the check make a refused value out of an accepted one.
- Checking in the browser only: whoever calls the API directly does not run it.
- Severity: by itself often low or medium; high when the missing check is the only thing before a payment, a file, a query, or when one request blocks the service.

## How to recognise it in the code
kind: signs
when: req.body, req.query, req.params, request.json, request.args, request.form, $_GET, $_POST, params[, @RequestParam, @RequestBody, parseInt, isNaN, float(, re.match, re.compile, RegExp, preg_match, Pattern.compile, matches(, Regex, FILTER_VALIDATE, as unknown as, validate, validator, regex
- A handler that reads fields and uses them with nothing in between. A cast of the type checker (`req.body as Order`, `cast()`) is a comment, not a check.
- A rule that only looks for forbidden things: `includes('<script')`, `replace('../', '')`, a list of words. The removal is done once and the value rebuilds itself.
- A regular expression without anchors: `/[a-z]+/.test(v)` is true if there is one letter anywhere.
- Anchors that do not close: in Ruby `^` and `$` match at each line; in Python, PHP and .NET `$` also matches before a last line break.
- `(a+)+`, `(.*a)+`, `(\w|\d)*$`, `(\s*…\s*)*`: a repetition inside another one, on text without a maximum length.
- `parseInt(v)` accepts `12abc`; `Number('')` is 0; `float('nan')` and `float('inf')` are valid in Python.
- Order: `decodeURIComponent`, `normalize`, `trim`, `toLowerCase` after the check; or the check on one value and the use of the original one.
- A failed check that writes in the log and goes on, or a function of validation whose result nobody reads.

## The safe way
kind: safe
when: schema, zod, pydantic, ajv, joi, class-validator, Bean Validation, FluentValidation, fullmatch, normalize, length, max, validate
- One place, at the border: parse the request into a typed value with a schema, and use only that from then on. Unknown fields are refused, or at least dropped.
- For each field: type, required or not, minimum and maximum, form. For each list: maximum number of elements. For the whole: maximum size of the body, depth of the JSON.
- Say what is allowed, not what is forbidden. A closed list is an enum. For free text, such as a name or a comment, only the length and the control characters: apostrophes and accents are good data.
- Order: decode, normalise (NFC for texts, NFKC for identifiers that must be unique), trim, check, use.
- Numbers: integers with a range, money in cents or decimals, no `NaN` and no infinite. Identifiers larger than 2^53 travel as text.
- Regular expressions: anchored on the whole text, after the check of the length, without repetitions inside repetitions, with an engine in linear time or a time limit where there is one. For addresses, mail, dates use a parser. For mail: one `@`, a length, and a message to confirm.
- The rules between fields (`end` after `start`, a quantity that is in stock) go with the logic, in the same transaction that writes.
- Refuse with 400 or 422, saying which field and not repeating the value as HTML.

### for: javascript, typescript
```js
const Order = z.strictObject({
  sku: z.string().regex(/^[A-Z0-9-]{3,20}$/),
  quantity: z.number().int().min(1).max(100),
  note: z.string().max(500).optional(),
});
const order = Order.parse(req.body);
```
Without the `m` flag `$` is really the end. In a query a parameter can be a text or a list: declare it. Express: `express.json({ limit: '100kb' })`. No limit of time exists for a `RegExp`: for expressions that come from outside use the package `re2`.

### for: python
```python
class Order(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{3,20}$")]
    quantity: Annotated[int, Field(ge=1, le=100, strict=True)]
```
With `re` use `re.fullmatch`, not `re.match(r"^…$")`, which accepts a last line break. pydantic uses the engine of Rust, in linear time. `math.isfinite` after every `float()`. `assert` is not a check: `python -O` removes it.

### for: java, kotlin, scala, groovy
```java
record OrderIn(@Pattern(regexp = "[A-Z0-9-]{3,20}") @NotNull String sku, @Min(1) @Max(100) int quantity, @Size(max = 500) String note) {}
```
Without `@Valid` on the parameter (and `spring-boot-starter-validation` among the dependencies) the annotations do nothing; nested objects need `@Valid` on the field. `matches()` covers the whole text, `find()` does not. Dangerous expressions: possessive quantifiers (`++`) or RE2/J.

### for: csharp, fsharp, vbnet
`[ApiController]` answers 400 by itself; without it check `ModelState.IsValid`. Minimal APIs check the annotations from .NET 10 with `AddValidation()`, before that not at all. In a `Regex` end with `\z`, give `matchTimeout`, or `RegexOptions.NonBacktracking` (.NET 7+). `[Required]` on an `int` never fails: use `int?` or `[Range]`.

### for: go
```go
r.Body = http.MaxBytesReader(w, r.Body, 100<<10)
dec := json.NewDecoder(r.Body); dec.DisallowUnknownFields()
```
A missing field is the zero value: use a pointer, or check it. After the decoding verify that nothing follows. `regexp` runs in linear time and `$` is the end. `strconv.Atoi` refuses what is not a number; check the range as well.

### for: php
`preg_match('/\A[A-Z0-9-]{3,20}\z/', $v) === 1`: the function returns `false`, and not 0, when it gives up. Every `$_GET` and `$_POST` can be an array: `is_string`. `filter_var($v, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100]])`, compared with `=== false` because 0 is valid. Always `===`.

### for: ruby
`/\A[A-Z0-9-]{3,20}\z/`: with `^` and `$` a second line passes everything. `Integer(v, 10)` raises, `to_i` gives 0. `Regexp.timeout = 1` (3.2+). Validations of the model do not run with `update_column`, `insert_all`, `save(validate: false)`.

### for: rust, c, cpp
Rust: `serde` with `deny_unknown_fields`, and types whose constructor checks (`TryFrom<String>`); the crate `regex` is linear. C and C++: `strtol` with `errno` and the end pointer, never `atoi`; check the length before copying and the product before allocating.

## How to prove it
kind: check
when: test, validation, schema, regex, limits
- For each field: absent, `null`, empty, a list, an object, a number as text, the minimum, the maximum, one more and one less, 10,000 characters, a line break at the end, an emoji. The answer is 400 or a right result, never 500.
- For each regular expression on outside text: a time test with 50,000 equal characters followed by one that does not match. It has to finish in milliseconds.
- Good data that rough checks refuse: `O'Brien`, `Nuñez`, `李`, `anna+shop@example.com`, a surname of two letters.
- Call the API without the page: the same refusals.
- A test that sends an unknown field and expects a refusal, or its absence from what was saved.

## What looks like it and is not
kind: not
- Functions inside the program without checks, when the only entrance already parses into a type: repeating them everywhere hides where the border is.
- A linear engine (Go, Rust, RE2) with an expression that looks dangerous.
- Expressions with nested repetitions on text of the project or of a few characters: a low point.
- Missing validation where the value is only a parameter of a query or an escaped text: propose a length, do not call it an injection.
