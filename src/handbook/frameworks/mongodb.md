---
title: MongoDB
about: Shape of the documents, indexes, atomic updates, what is really written, filters made from the request, drivers and Mongoose.
uses: mongodb, mongoose, pymongo, motor, beanie, mongoengine, odmantic, go.mongodb.org/mongo-driver, MongoDB.Driver, mongodb-driver-sync, spring-boot-starter-data-mongodb, mongoid, mongodb/laravel-mongodb, doctrine/mongodb-odm, mongo, mongosh, typegoose, @typegoose/typegoose, documentdb
checked: 2026-12
versions: 9.0 is the newest (September 2026), 8.0 and 7.0 have support. Node driver 8, Mongoose 9, PyMongo 4. Services “compatible with MongoDB” (Amazon DocumentDB, Cosmos DB) lack some operators and some guarantees: check there.
---
The database does not know the shape of the data: the program decides it, and each document may carry the shape of the year in
which it was written. A misspelled field is not an error, it is a filter that finds nothing or a new field.

## Shape of the documents
kind: data
when: Schema, embed, ref, ObjectId, collection, $push, validator, collMod, populate, $lookup, schemaVersion, Decimal128
- Together in one document what is read together and has a limit; in a collection of its own what grows without end (comments, events, messages). A document cannot exceed 16 MB, and becomes slow long before.
- An array that grows with `$push` needs a limit: `{ $push: { last: { $each: [x], $slice: -50 } } }`.
- Copying a name into orders is right if it must stay as it was; otherwise decide who renews the copies.
- Rules in the database too: `db.runCommand({ collMod: 'users', validator: { $jsonSchema: {...} } })`. The program is not the only one that writes.
- A missing field and `null` are different, but `{ x: null }` finds both. For the first `{ x: { $exists: false } }`.
- Old documents do not have the new field: read with a default, or fill them in blocks. A `schemaVersion` field helps.
- Ids of the same type everywhere: `ObjectId` in one collection and text in another never match, and `$lookup` finds nothing without an error.
- Money in `Decimal128` or whole cents; dates as `Date`, not as text.
- Many small collections, one for each customer, are a problem: a field `tenantId` at the start of the indexes instead.

## Queries and indexes
kind: performance
when: createIndex, find(, aggregate, $match, $lookup, $regex, sort(, skip(, limit(, explain, countDocuments, distinct, $or, $in, text, hint(
- Order in an index: fields compared with equality, then those of the order, then those of the range. `{ tenantId: 1, createdAt: -1, total: 1 }` for `find({ tenantId, total: { $gt: 5 } }).sort({ createdAt: -1 })`.
- `explain('executionStats')`: `COLLSCAN` reads everything; `totalDocsExamined` should be near `nReturned`; a `SORT` stage in memory fails beyond 100 MB if it cannot use the disk.
- `$match` and `$limit` first in an aggregation: after `$unwind`, `$group` or a computed field the index is no longer used. `$lookup` needs an index on the field of the other collection.
- `$regex` uses the index only if it starts with `^` and distinguishes capitals. For words, a text or search index.
- `skip(100000)` reads and throws away: page with `{ _id: { $gt: last } }`, or the field of the order together with `_id`.
- Only the fields needed, with a projection. `countDocuments({})` reads the index; `estimatedDocumentCount()` is immediate.
- Unique with fields that may be missing: `{ unique: true, partialFilterExpression: { email: { $type: 'string' } } }`; otherwise the second document without it is refused.
- An index with an array has one entry for each element; two arrays in one index are not possible.
- `expireAfterSeconds` works only on a `Date` field, and removal comes about a minute late: check the expiry in the query too.

## Updates and races
kind: concurrency
when: updateOne, updateMany, findOneAndUpdate, replaceOne, save(, $set, $inc, upsert, bulkWrite, insertMany, arrayFilters, E11000, optimisticConcurrency
- Read, change, `save` or `replaceOne` loses what others wrote. Use operators: `updateOne({ _id, stock: { $gt: 0 } }, { $inc: { stock: -1 } })` and look at `matchedCount`.
- `updateOne(filter, doc)` without `$set`: an error in the drivers, but Mongoose adds the `$set` by itself. `$set: { address: { city } }` replaces the whole address: `'address.city'`.
- `$set` with a value `undefined` becomes `null` in the Node driver unless `ignoreUndefined: true`. In a filter `{ userId: undefined }` it becomes `null` as well and finds the documents without an owner.
- Versions: `{ _id, version }` in the filter and `$inc: { version: 1 }`; no match means that somebody came first.
- `upsert` from two requests together can make two documents without a unique index; with it, one gets E11000: repeat it.
- `matchedCount` 0 is not an error: the program must check it. `modifiedCount` is 0 also when the values were already the same.
- `insertMany` stops at the first error and leaves those before it written; `ordered: false` goes on with the others.

## Guarantees and transactions
kind: errors
when: startSession, withTransaction, writeConcern, readConcern, readPreference, retryWrites, session, w: 1, majority, changeStream, watch(, TransientTransactionError
- A change to one document is atomic, also on many fields: often the right shape makes a transaction unnecessary.
- Transactions need a replica set: on a single server they fail. In development start one with a single member.
- Use `session.withTransaction(async () => ...)`: it repeats the function when it has to, so nothing in there may call other services. Every operation must receive `{ session }`: the one without is outside, and remains if the rest is undone.
- One transaction lasts at most 60 seconds by default. Do not run operations in parallel (`Promise.all`) in the same session.
- `w: 'majority'` is the default and must stay for what matters: with `w: 1` a change of primary can lose a confirmed write.
- `secondaryPreferred` reads old data: not for what was just written.
- Change streams: keep the resume token after the work is done, and bear receiving an event twice. If the oplog no longer has that point, one starts again from the whole.

## Input and access
kind: security
when: req.body, req.query, findOne(, $where, $ne, $gt, $function, sanitizeFilter, mongo-sanitize, JSON.parse, connection string, bindIp, authSource, projection
- A value from JSON can be an object: `{ email, password: { "$ne": null } }` finds the first user. Check the type of each field with a schema, or write `{ email: { $eq: email } }` after `typeof email === 'string'`.
- Never the whole body or query of the request as a filter, an update or an aggregation. The same for `sort` and `projection`: a fixed list.
- Text of users in `$regex` must be escaped and have a limit: it changes the search and can cost very much.
- No `$where`, `$function`, `$accumulator`: they run JavaScript on the server.
- Every filter on data of customers contains the owner: `{ _id, tenantId }`, not `findById(id)` followed by nothing.
- The server is not open to the network: access with a user, TLS, a role only for that database. `projection: { passwordHash: 0 }` is forgotten easily: list the fields that go out.

## Drivers and Mongoose
kind: resources
when: MongoClient, mongoose.connect, mongoose.model, new Schema, lean(, populate(, toArray, maxPoolSize, serverSelectionTimeoutMS, autoIndex, pre(, runValidators, AsyncMongoClient, motor
- One client for each process, made at the start. A new one for each request uses up the connections; in cloud functions keep it outside the handler.
- Set `maxPoolSize`, `serverSelectionTimeoutMS` (30 seconds by default) and a time for the operation (`timeoutMS`, or `maxTimeMS`).
- `toArray()` on a large cursor loads it all: `for await (const doc of cursor)`.
### for: javascript, typescript
- `lean()` for reads: simple objects, much less memory. Without it `JSON.stringify(doc)` takes everything, `passwordHash` too, unless `select: false`.
- `populate` is one more query for each relation, not a join: it does not filter the parents. In a loop it is N+1.
- Validators do not run in `updateOne` and `findOneAndUpdate`: `{ runValidators: true }`. The `pre('save')` functions do not run there either: a password changed that way is stored in clear.
- `unique: true` in a schema is an index, not a validation. In production make indexes with a migration and `autoIndex: false`.
- Mongoose 9: `pre` functions have no `next`, use `async`; updates written as an array need `updatePipeline: true`; `returnDocument: 'after'` instead of `new: true`; the type `FilterQuery` is now `QueryFilter`.
### for: python
- `motor` is replaced by `AsyncMongoClient` of PyMongo (4.13+). Dates come back without a zone unless `tz_aware=True`. `if collection:` raises an error: `is not None`.
