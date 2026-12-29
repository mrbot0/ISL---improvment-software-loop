---
title: NoSQL injection
about: Objects and operators from outside inside the queries of MongoDB, Redis, Elasticsearch, DynamoDB, Neo4j and similar.
group: injection
cwe: 943, 89
owasp: A05:2025
checked: 2026-12
---
These databases receive structures, not texts, so nobody closes a quote. The fault is of type: the code expects a word and receives an
object that contains an operator. In the languages with declared types it happens less, and comes back where a query is built from a text.

## What goes wrong
kind: danger
- An object such as `{ "$ne": null }` in place of a word makes the condition true for the first document of the collection. In a sign-in or in a password reset, that is the account of somebody else.
- `$regex`, `$gt`, `$in` in a field meant for a value read one character at a time what the answer never shows: tokens, codes, addresses.
- `$where`, `$function`, `$accumulator` and `mapReduce` run JavaScript inside the server. An aggregation pipeline from outside also reads (`$lookup`) and writes (`$out`, `$merge`) other collections.
- The filter that keeps customers apart disappears if the client can add its own keys to the same object.
- Severity: critical when it reaches sign-in, password reset or data of others; high in a search; medium when it only makes a query slow.

## How to recognise it in the code
kind: signs
when: findOne(, $where, $regex, $ne, $function, $accumulator, aggregate(, updateOne, updateMany, findOneAndUpdate, mongoose, MongoClient, pymongo, BsonDocument, Document.parse, BasicQuery, bson.M, MongoDB\Collection, redis.call, query_string, _search, FilterExpression, KeyConditionExpression, session.run, db.collection, .find({, find(req, EVALSHA
- A piece of the request used as it is: `User.findOne({ email: req.body.email })` where nothing says that `email` is text. JSON can carry an object, and some parsers of query strings build objects from `email[$ne]=1` (`qs`, used by Express 4 by default; PHP does it by itself).
- The whole body as filter or as update: `find(req.query)`, `updateOne({ _id }, req.body)`. An update with operators inside changes any field.
- The query written as text with a value joined in: `$where: "this.owner == '" + id + "'"`, `Document.parse("{ name: '" + n + "' }")`, a Lua script for Redis, a Cypher query, an ES|QL or `query_string` of Elasticsearch.
- A key of the filter built from outside: `{ [field]: value }`. With `$or` or `password` as field the client asks something you never meant to answer.
- Keys of Redis joined with `:` from values that may contain `:`: `user:${name}:role` with the name `a:role` meets another key.

## The safe way
kind: safe
when: schema, zod, sanitizeFilter, strictQuery, $eq, parameters, ObjectId, validate, String(, ARGV, ExpressionAttributeValues, session.run, findOne(
- Check the type at the entrance with a schema: text is text, with a length; an identifier is parsed to its own type (`ObjectId`, UUID) and refused if it fails.
- Build the filter by name, field by field, and add last what comes from the session: `{ ...allowed, tenantId: session.tenantId }`.
- Write `{ email: { $eq: email } }` where the value might still be an object: `$eq` compares and does not interpret.
- Names of fields and directions of sorting come from a map in the code.
- Switch off JavaScript on the server (`security.javascriptEnabled: false` in MongoDB, where these operators are deprecated since 8.0) and give the account of the application only the collections it uses.
- For texts to search: escape the special characters of the regular expression and limit the length, or use a real text index.

### for: javascript, typescript
```js
const { email } = z.object({ email: z.string().max(254) }).parse(req.body);
const user = await User.findOne({ email: { $eq: email } });
```
Mongoose: the types of the schema do not stop operators that are valid for that type. `mongoose.set('sanitizeFilter', true)` (6+) wraps objects with `$` in `$eq`. A key that is not in the schema is dropped with `strictQuery: true`, sent as it is with `false`: when it is dropped and nothing is left, the empty filter finds everything. Express: `app.set('query parser', 'simple')`, the default from version 5. A type of TypeScript on `req.body` checks nothing while the program runs.

### for: python
```python
class Login(BaseModel):
    email: StrictStr
user = db.users.find_one({"email": {"$eq": Login.model_validate(request.json).email}})
```
With Flask, `request.json["email"]` can be a dict: check `isinstance(v, str)`, or use a model. No `find(json.loads(text))` with a filter from the client. MongoEngine: no `__raw__` with values from outside.

### for: java, kotlin, scala, groovy
```java
var user = users.find(Filters.eq("email", email)).first();
```
`Filters`, `Criteria.where("email").is(email)` and derived methods are safe with a `String`. Not `new BasicQuery("{ email: '" + email + "' }")` nor `Document.parse` of a joined text. In `@Query("{ 'email': ?0 }")` the parameter is a value: keep it so, and join nothing into the text of the annotation.

### for: csharp, fsharp, vbnet
```csharp
var user = await users.Find(Builders<User>.Filter.Eq(u => u.Email, email)).FirstOrDefaultAsync();
```
Or LINQ. A `string` passed where a filter is expected is read as JSON: `Find($"{{ email: '{email}' }}")` is the hole.

### for: go
```go
err := users.FindOne(ctx, bson.D{{Key: "email", Value: email}}).Decode(&u)
```
Safe when `email` is a `string`. Not when the body was decoded into `map[string]any` or `bson.M` and passed on: decode it into a struct.

### for: php
```php
$email = $_POST['email'] ?? '';
if (!is_string($email)) { http_response_code(400); exit; }
$user = $users->findOne(['email' => ['$eq' => $email]]);
```
PHP turns `email[$ne]=1` into an array by itself. In Laravel validate with the rule `string`: `required` alone lets an array pass.

### for: ruby
`params[:email]` can be a hash: `params.expect(user: [:email])` (Rails 8+) or `params[:email].to_s`. Mongoid: `where(email: email.to_s)`; no `where(params[:filter])` and no text for `$where`.

### for: sql, plsql, tsql
The JSON functions of the relational databases have the same doors: a path of `jsonb_path_query` or `JSON_VALUE` made by joining. Pass the variables apart (`vars` in PostgreSQL).

## Other engines
kind: safe
when: redis, EVAL, EVALSHA, elasticsearch, opensearch, dynamodb, neo4j, cypher, session.run, FilterExpression, query_string, simple_query_string, couchdb, firestore
- Redis: the protocol sends every argument apart, so a value cannot become a command. A Lua script made by joining can: its text is a constant, the values go in `KEYS` and `ARGV`. Encode a value before it becomes part of a key, or use a separator that it cannot contain.
- Elasticsearch and OpenSearch: use `match` and `term` with the value in JSON made by the library. `query_string` gives the client a language, with other fields and expensive wildcards: `simple_query_string` with the fields listed, or none. Scripts with `params`, never joined.
- DynamoDB: `ExpressionAttributeValues` for the values and `ExpressionAttributeNames` for the names. With PartiQL: `?` and parameters.
- Neo4j: `session.run("MATCH (u:User {email: $email}) RETURN u", { email })`. Labels and types of relations are chosen from a list.
- Firestore and other databases that a browser reaches directly: there is no query of yours to inject, the rules are the only protection. Read them as code.

## How to prove it
kind: check
when: test, security, injection, mongo, login
- A test on the real engine for each entry that reaches a query: in JSON send an object with `$ne` where a text is expected, in the address `?email[$ne]=1`, and a list `["a","b"]`. The answer is 400, and the query does not start.
- For a text search send `.*`, `(` and a text of 10,000 characters: no error of the server, no result that the plain text would not give.
- For a filter: a client that sends its own `tenantId` or `$or` still sees only its data.
- For updates: a body with `$set`, or with a field that is not foreseen, changes nothing.
- Search the project for `req.body`, `req.query`, `params` or a parsed JSON given whole to a function of the database.

## What looks like it and is not
kind: not
- A value declared as text by a schema that really runs before the query (zod, pydantic, a DTO, a struct): an object cannot get there.
- Operators written in the code with a checked value: `{ createdAt: { $gte: date } }`.
- Pipelines and `$where` made of constants. For `$where` propose `$expr` all the same.
- Tools for the administrators of the database, where writing queries is the purpose: there the question is who can open them.
