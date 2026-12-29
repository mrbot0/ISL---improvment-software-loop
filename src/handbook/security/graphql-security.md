---
title: GraphQL
about: One address for everything: permissions on every field, limits on how much a query may ask, and what the server says about itself.
group: access
cwe: 862, 639, 770, 200, 352
owasp: API1:2023, API3:2023, API4:2023, A01:2025, A02:2025
checked: 2026-12
---
In a REST service each address has its check. In GraphQL there is one address, and the client chooses the road through the graph: the same object is
reached by five roads, and the check has to be in the object, not on one of the roads. The client also chooses how much work the server does.

## What goes wrong
kind: danger
- The object read by another road: `order(id)` checks the owner, `invoice(id) { order { … } }` and `node(id)` do not. It is the most frequent fault, and gives data of others.
- Fields for the inside (`passwordHash`, `internalNotes`, `role`) exposed because the type was generated from the table.
- One request that costs like a million: levels nested in a circle (`author { posts { author { … } } }`), the same field repeated under a hundred aliases, `first: 100000`, an array of operations in one body.
- Limits of attempts counted for requests do not hold: a hundred sign-ins under a hundred aliases are one request.
- Severity: high for objects or fields of others; medium for the consumption of resources behind a sign-in, high if anybody can do it.

## How to recognise it in the code
kind: signs
when: ApolloServer, graphqlHTTP, graphql-yoga, createSchema, typeDefs, resolvers, type Query, type Mutation, @Resolver, @Mutation, @ObjectType, @SchemaMapping, @DgsQuery, gql`, buildSchema, makeExecutableSchema, introspection, graphiql, playground, DataLoader, graphene, strawberry, ariadne, gqlgen, async_graphql, juniper, GraphQL::Schema, AddGraphQLServer, HotChocolate, lighthouse, webonyx, hasura, postgraphile
- Resolvers that read by `args.id` without the user of the context: `(_, { id }) => db.order.findUnique({ where: { id } })`.
- The check done only in the resolver of `Query`, and not in those of the types nor in `node`, `nodes`, `_entities` (federation).
- A check in a middleware that reads the name of the operation: the name is written by the client, who can also use aliases and fragments.
- A schema generated from the database, with filters and sorting on every column: `where: { user: { passwordHash: { startsWith: "a" } } }` reads a hidden field one letter at a time.
- No `depthLimit`, cost or rule in `validationRules`; lists without a maximum.
- `introspection: true`, GraphiQL, or errors with the stack in production.
- A `DataLoader` created once for the whole process: it gives to one user what it had loaded for another.
- Mutations accepted with `GET`, or bodies in `application/x-www-form-urlencoded` and `multipart/form-data` without protection from requests of other sites.
- Subscriptions that check the user at the connection and not for each event.

## The safe way
kind: safe
when: graphql, resolver, viewer, depth limit, query cost, complexity, persisted, trusted documents, introspection, dataloader, federation, @key
- The permission is where the object is loaded: one function `loadOrder(viewer, id)` in the layer of the business, used by every resolver, which returns nothing if the person may not see it.
- Types written by hand, or generated with a list of the fields allowed. The input too: filters and sorting on declared fields only.
- For fields that only some may see, a directive or a rule on the field, with refusal as the default when the rule is missing.
- Limits before the execution: size of the body, tokens of the parser, depth (10 to 15 is enough for most), aliases, cost calculated from the number of elements asked for, one operation for each request unless batching is needed.
- Every list has a maximum, applied by the server also when `first` is missing.
- Limits of attempts on the operation: sign-in and codes count the attempts for account inside the resolver.
- If the clients are only yours, accept only queries registered at build time (trusted documents, called by hash). It closes most of the rest.
- In production introspection is off, and so are the suggestions of names (“Did you mean…”). It is discretion, not a permission: the schema has to be sound also when it is known.
- To the client the fixed message of an unforeseen error, with a code.
- `DataLoader` created in the context of each request.
- Subscriptions: the filter on what the person may see at every event, and the connection closed when the session ends.

### for: javascript, typescript
```js
import { parse, validate, specifiedRules, NoSchemaIntrospectionCustomRule } from 'graphql';
parse(source, { maxTokens: 1000 }); // graphql-js 16.6+
validate(schema, document, [...specifiedRules, NoSchemaIntrospectionCustomRule, depthLimit(12)]);
```
Apollo Server 4+: `introspection` follows `NODE_ENV`, `csrfPrevention` is on, `allowBatchedHttpRequests` is off: check that nobody changed them. GraphQL Armor adds limits on cost, depth, aliases and tokens to Apollo and Yoga. NestJS: guards run on resolvers of root operations; for those of the fields `fieldResolverEnhancers` is needed.

### for: python
Strawberry: extensions `QueryDepthLimiter`, `MaxAliasesLimiter`, `MaxTokensLimiter`, and `permission_classes` on the field. Graphene: `depth_limit_validator` and `DisableIntrospection` among the `validation_rules`; in graphene-django, `fields` with the names written, never `"__all__"`, and `get_queryset` on the type, so that it also covers `node`.

### for: java, kotlin, scala, groovy
graphql-java: `MaxQueryDepthInstrumentation`, `MaxQueryComplexityInstrumentation`. Spring for GraphQL: `@PreAuthorize` on the service, not only on the controller; `spring.graphql.schema.introspection.enabled=false`.

### for: csharp, fsharp, vbnet
Hot Chocolate: `AddMaxExecutionDepthRule`, cost analysis with `ModifyCostOptions` (14+), `[Authorize]` on the type and not only on the query. `[UseFiltering]` on an entity opens all its columns: define the type of the filter.

### for: go, rust
gqlgen: `extension.FixedComplexityLimit(n)`, a cost for the lists in `ComplexityRoot`; introspection is an extension: `NewDefaultServer` puts it in, so build the server with `handler.New`. async-graphql: `.limit_depth(n)`, `.limit_complexity(n)`, `.disable_introspection()`, `#[graphql(guard = …)]` on the field.

### for: ruby, php
graphql-ruby: `max_depth`, `max_complexity`, `default_max_page_size`, `authorized?` on the type, `scope_items` for the lists. webonyx and Lighthouse: rules `QueryDepth`, `QueryComplexity`, `DisableIntrospection`; in Lighthouse `@can…` directives and `@paginate(maxCount: …)`.

## How to prove it
kind: check
- List, from the schema, all the roads that lead to a sensitive type, and write a test for each with a user who is not the owner. A program can make the list: it goes through the fields and finds who returns that type.
- `node(id:)` with the identifier of others; `_entities` from outside the gateway: the parts of a federation must not be reachable directly.
- A query of 50 levels, one with 200 aliases, one with `first: 1000000`, an array of 50 operations: all refused before any resolver runs (a counter in the database stays at zero).
- Ten wrong passwords in one request with ten aliases: the block of the attempts starts all the same.
- Each field of the schema that has a name such as `hash`, `token`, `secret`, `internal`, `notes`: who can read it?
- A mutation sent as a simple form from another origin: refused.

## What looks like it and is not
kind: not
- Introspection open on a public service with published documentation: a choice. The point is only the schema of the inside.
- A resolver without a check that returns public data, or that receives the parent object already filtered and shows a field of it that everybody may see.
- Deep queries registered in advance by your own client.
- `null` in place of an object that may not be seen, without an explanation: right, it does not even say that it exists.
