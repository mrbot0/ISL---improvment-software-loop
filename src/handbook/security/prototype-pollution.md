---
title: Prototype pollution
about: Keys from outside (__proto__, constructor, prototype) that change the common ancestor of all JavaScript objects, and similar faults elsewhere.
group: injection
cwe: 1321, 915
checked: 2026-12
---
In JavaScript nearly every object inherits from `Object.prototype`. Code that writes to a path of keys chosen by somebody else can climb
to that ancestor and write there: from then on every object of the process has the new property, and the effect shows up far from the cause.

## What goes wrong
kind: danger
- A property added to the ancestor is seen by every `if (options.x)` of the program and of its libraries: `isAdmin`, `shell`, `env`, `escape`, `headers`, `proxy`. From a merged JSON one gets to a permission, to cross-site scripting or to a command.
- On a server it lasts until the process restarts, and touches the requests of everybody else. Changing something that every object uses (`toString`) stops the process.
- In the browser the source is often the address: `?a[b]=c` or `#…` read by a small parser of query strings.
- Neighbour fault, more frequent: a plain object used as a dictionary answers to `constructor`, `toString`, `__proto__` even if nobody put them there. `roles[name]` is truthy with the name `constructor`.
- Severity: high when a body or a query of a request reaches a recursive merge on a server. Medium in the browser without a known consequence. It becomes critical if a library in use reads options from the object that was changed.

## How to recognise it in the code
kind: signs
when: __proto__, merge(, _.merge, defaultsDeep, _.set, _.setWith, zipObjectDeep, deepmerge, extend(true, $.extend, Object.assign, for (const key in, for (var key in, hasOwnProperty, setPath, setValue, dot-prop, lodash, qs.parse, flatten, unflatten, setattr, .prototype, constructor.prototype
- A recursive function that goes through the keys of an object and writes `target[key] = …`: merge, deep copy, defaults, applying a patch, “unflatten” of `a.b.c`.
- Writing to a path from outside: `_.set(obj, req.body.path, value)`, `path.split('.').reduce(…)`, names of fields in a form such as `user[address][city]`.
- `obj[a][b] = c` with `a` and `b` both from outside: two levels are enough.
- `JSON.parse` followed by a merge: `JSON.parse` by itself creates `__proto__` as an ordinary own key and does no harm; the merge that follows is the one that climbs.
- Old versions of libraries that merge or set paths: lodash before 4.17.21 (and before 4.17.23 for `_.unset` and `_.omit`), jQuery before 3.4, minimist before 1.2.6, qs, set-value, dot-prop, immer, flat. Look at the lock file, not only at package.json.
- A check that compares only with `__proto__`: `constructor` followed by `prototype` arrives at the same place.

## The safe way
kind: safe
when: merge, Map, Object.create(null, Object.hasOwn, structuredClone, freeze, schema, additionalProperties, disable-proto, set(, options, defaults
- Validate the body with a schema that refuses unknown keys, before any merge. This closes most cases by itself: with declared fields there is nothing to merge blindly.
- Dictionaries with keys from outside are a `Map`, or `Object.create(null)`. A `Set` for lists of words.
- Ask with `Object.hasOwn(obj, key)` (Node 16.9+), never with `key in obj` or with `if (obj[key])`.
- Merge one level, by name: `{ theme: DEFAULTS.theme, ...pick(body, ['theme', 'language']) }`. A spread or `Object.assign` does not climb to the common ancestor, but `Object.assign({}, parsed)` with a `__proto__` key changes the prototype of that one object: properties appear that `Object.keys` does not show.
- If a deep merge is needed, use a maintained library, or skip the three keys at every level.
- Walls for the whole process: start Node with `--disable-proto=delete`, and `Object.freeze(Object.prototype)` at the very beginning after trying all the tests, because some libraries write there. They come in addition to the repair.

### for: javascript, typescript
```js
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function merge(target, source) {
  for (const key of Object.keys(source)) {
    if (FORBIDDEN.has(key)) continue;
    const next = source[key];
    if (isPlain(next)) target[key] = merge(Object.hasOwn(target, key) && isPlain(target[key]) ? target[key] : {}, next);
    else target[key] = next;
  }
  return target;
}
```
For a copy, `structuredClone`. With zod `z.strictObject({…})`, with Ajv `additionalProperties: false`; `secure-json-parse`, used by Fastify, refuses the two dangerous keys while parsing. Options read by your code: `const { shell = false } = Object.hasOwn(opts, 'shell') ? opts : {}`, or an object without a prototype. In TypeScript `Record<string, T>` says nothing about inherited keys: `Map<string, T>`.

### for: python
The relative of this fault: a recursive `setattr` or a merge that follows names from outside reaches `__class__`, `__init__`, `__globals__` and changes classes and global variables. Accept only declared fields (pydantic, dataclass), refuse names that start with `_`, and merge dicts, not attributes of objects.

### for: php, ruby, java, kotlin, csharp, go
There is no common ancestor that can be written with data. What to look for instead is the binding of a whole request to an object, and setting properties along a path by reflection (`BeanUtils.populate` and `getClass().getClassLoader()` in Java): only with a list of the names allowed.

## How to prove it
kind: check
when: test, security, merge, lodash, prototype
- A test for each function that merges or sets paths, with the text parsed as it would arrive:
```js
test('merge does not climb to the prototype', () => {
  merge({}, JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}'));
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});
```
- The JSON has to go through `JSON.parse`: written as a literal in the code, `{ __proto__: … }` sets the prototype and creates no key, and the test proves nothing.
- The same through HTTP: send the body and the query to each route that accepts settings, preferences, filters; then ask for something else and compare with the answer of before.
- For dictionaries: ask for `constructor`, `toString`, `__proto__` as a name of role, language or key: the answer is “not found”.
- Clean up in the test (`delete Object.prototype.polluted`), otherwise a failure makes all those that follow fail.
- `npm audit` on the lock file, looking for the libraries that merge or set paths (lodash, jQuery, minimist, qs, set-value), and a check that the version really used changed after the update.

## What looks like it and is not
kind: not
- `Object.assign(target, source)` and spread with one level: they copy values, they do not climb. Point out only the use as a dictionary.
- Classes with `Foo.prototype.bar = …` written in the code, polyfills.
- A merge between constants of the project, or with a configuration file written by who deploys.
- `obj[key] = value` with one level only and a key from outside: with `__proto__` it changes the prototype of that object alone. It is a defect to repair with a `Map`, not a pollution of the process.
