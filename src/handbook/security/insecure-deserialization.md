---
title: Insecure deserialization
about: Formats that rebuild objects and run code while reading: pickle, Java serialization, BinaryFormatter, unserialize, Marshal, YAML, JSON with types.
group: files
cwe: 502, 915
owasp: A08:2025
checked: 2026-12
---
A format of data gives back numbers and texts. A format of objects gives back objects, choosing their classes from the content of the file,
and calls their methods while it builds them. With the second kind, who writes the file decides what the program does.

## What goes wrong
kind: danger
- The code runs during the reading, before any check on the result: a cast or a check of type after it comes too late.
- No fault is needed in your classes: those of the libraries among the dependencies are enough, put in a row. Removing one class that is known to be dangerous only waits for the next.
- Without running code: an object with the fields the attacker wants (role, path of a file to be deleted at the end), or a structure that takes all the memory.
- It arrives from where one does not look: session cookies, hidden fields, queues, Redis, files of models and notebooks, `phar://` paths, remote calls between services.
- A signature protects as long as the key is secret: with a key committed to the repository, or the one of the example, it is again an open door.
- Severity: critical when the bytes can come from outside; high when who can write in the queue or in the cache is another service.

## How to recognise it in the code
kind: signs
when: pickle, cPickle, dill, joblib, shelve, torch.load, read_pickle, allow_pickle, yaml.load, jsonpickle, ObjectInputStream, readObject, XMLDecoder, XStream, Kryo, enableDefaultTyping, activateDefaultTyping, @JsonTypeInfo, SnakeYAML, SerializationUtils, BinaryFormatter, TypeNameHandling, NetDataContractSerializer, LosFormatter, SoapFormatter, unserialize(, phar://, Marshal.load, YAML.unsafe_load, Oj.load, node-serialize, binary_to_term, Storable, readRDS, gob.NewDecoder
- One of these functions on bytes from the network, from an upload, from a cookie, from a queue or a cache written by others.
- Bytes that can be recognised: `rO0AB` in base64 or `AC ED 00 05` (Java), `AAEAAAD/////` (.NET), `O:8:"` and `a:2:{` (PHP), `\x04\x08` (Ruby), `\x80` followed by the number of the protocol (pickle).
- JSON that carries the name of a class: `$type`, `@class`, `@type`, `__type`, and a library told to believe it.
- `Type.GetType(name)` or `Class.forName(name)` given to a serializer that is otherwise good.
- Sessions, caches and tasks with a serializer of objects: `CELERY_ACCEPT_CONTENT` with pickle, `JdkSerializationRedisSerializer`, `cookies_serializer = :marshal`.
- Dependencies older than the repair: SnakeYAML before 2.0, React Server Components before the updates of December 2025 (CVE-2025-55182, code run from a request).

## The safe way
kind: safe
when: json, protobuf, schema, safe_load, SafeConstructor, ObjectInputFilter, allowed_classes, hmac, signature, weights_only, safetensors, serializer, dto
- Change format: JSON, Protocol Buffers, Avro, MessagePack, CBOR, with a schema, towards types declared in the code. It is the only repair that closes everything.
- If a field decides between several types, it carries a name of your own (`"kind": "card"`), translated by a list written in the code.
- If the format cannot change now: a closed list of the classes admitted, limits on depth and size, and an HMAC on the bytes checked before reading. All three, and a date for leaving it.
- Data already saved in the old format: a program that converts them once, run in a closed place, and then the reading is removed.
- Limit bytes, depth and number of elements with good formats too.
- What was read remains data from outside: identifiers, roles and amounts are checked again.

### for: python
```python
order = Order.model_validate_json(body)              # pydantic, in place of pickle.loads(body)
config = yaml.safe_load(text)
weights = torch.load(path, weights_only=True)        # default since 2.6; better safetensors
```
`numpy.load(allow_pickle=False)` is the default. `joblib.load`, `pandas.read_pickle`, `shelve`, `dill` are pickle. Celery: `accept_content=["json"]`. A subclass of `Unpickler` with `find_class` that admits a few names narrows, and it is easy to admit too much.

### for: java, kotlin, scala, groovy
```java
in.setObjectInputFilter(ObjectInputFilter.Config.createFilter("com.example.Order;java.util.ArrayList;java.lang.*;maxdepth=5;maxbytes=100000;!*"));
```
The filter exists since 9 (and in the updates of 8); for the whole process `-Djdk.serialFilter=…`. It always ends with `!*`. Jackson: no `activateDefaultTyping`, no `@JsonTypeInfo(use = Id.CLASS)`; `Id.NAME` with `@JsonSubTypes`. SnakeYAML 2+, or `new Yaml(new SafeConstructor())` before. XStream: `allowTypes`. Kryo: `setRegistrationRequired(true)`. Redis: a JSON serializer for a fixed type.

### for: csharp, fsharp, vbnet
```csharp
[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(Card), "card"), JsonDerivedType(typeof(Transfer), "transfer")]
public abstract record Payment;
```
`BinaryFormatter` always raises from .NET 9: do not add the compatibility package, change format. Newtonsoft: `TypeNameHandling.None` (the default); any other value on data from outside is the hole, also with a `Binder` that is not a closed list. No `NetDataContractSerializer`, `SoapFormatter`, `LosFormatter`, `ObjectStateFormatter`.

### for: php
```php
$data = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
$old = unserialize($bytes, ['allowed_classes' => false]);
```
`allowed_classes` with a list of plain classes, without `__wakeup`, `__destruct`, `__toString` that do something. Before PHP 8.0 a function on files (`file_exists`, `getimagesize`) with a `phar://` path read objects: refuse the schemes. In Laravel queues and cookies are signed with `APP_KEY`: if it has got out, change it.

### for: ruby
```ruby
data = JSON.parse(body)                      # not JSON.load, not create_additions: true
config = YAML.safe_load(text, permitted_classes: [Date])
```
`YAML.load` is safe only from Psych 4 (Ruby 3.1). `Oj.load` with `mode: :strict`, or `Oj.safe_load`. Rails: `config.action_dispatch.cookies_serializer = :json`. `Marshal.load` only on files that nobody else can write.

### for: javascript, typescript
`JSON.parse` and then a schema. No `node-serialize`, no `eval` to read what `serialize-javascript` wrote. `js-yaml` from version 4 is safe with `load`; before, `safeLoad`. `react-server-dom-*` and Next.js at the newest correction of their version. `v8.deserialize` only on your own bytes.

### for: go, rust
They build only the types declared: no code is run. What remains is consumption: `io.LimitReader` before `gob` or `json`, limits in `bincode` (`with_limit`), depth.

### for: elixir, erlang, perl, r
`:erlang.binary_to_term(bin, [:safe])` does not create atoms, but still gives back functions: `Plug.Crypto.non_executable_binary_to_term`. Perl: `Storable` only on your own files. R: `readRDS` and `load` only on trusted files, and R 4.4.0 or later.

## How to prove it
kind: check
when: test, security, serialize, pickle, unserialize, yaml, session
- In the test, a harmless class whose reading leaves a mark (in Python `__reduce__` that calls a function which sets a variable of the test; in PHP `__wakeup`; in Java `readObject`). Give its bytes to the entrance: an error, and no mark.
- Bytes changed by one bit, without a signature, with the signature of another key: refused before the reading. Check the order with a counter on the function that reads.
- For JSON: add `$type`, `@class`, `@type` with the name of a class of the system: ignored or 400.
- Depth of 100,000 brackets and a list of ten million elements: refused in a short time.
- If old data are converted to the new format: a sample of the good ones, compared field by field.
- Search the whole project, then the dependencies: sessions, cache, queue and tasks have a serializer chosen in the settings, not in the code.

## What looks like it and is not
kind: not
- `JSON.parse`, `json.loads`, `System.Text.Json`, `kotlinx.serialization`, `serde`, protobuf towards declared types.
- `pickle` between processes of the same program (`multiprocessing`), or on a cache on disk that only the same account can write: say what it depends on.
- `Serializable` on a class that nobody ever reads from a stream.
- `yaml.safe_load`, `yaml.load(…, Loader=SafeLoader)`.
