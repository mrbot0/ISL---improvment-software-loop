---
title: GraphQL
about: Schemas that can grow without breaking who uses them, resolvers that do not ask the database once per row, and limits on what a query may cost.
language: graphql
checked: 2026-12
versions: Specification of September 2025 (@oneOf, descriptions on operations). graphql-js 17 since June 2026, 16 still widely used; Apollo Server 6, 4 is out of support.
---
The client decides the shape of the question. That is the gain and the danger: a small text may ask for a million rows,
and a field that seems private can be reached by a path nobody thought of.

## Designing the schema
kind: idiom
when: type, input, enum, interface, union, scalar, extend type, schema, Query, Mutation, @oneOf, ID!
- Describe the domain, not the tables: `order.customer`, not `order.customerId` alone; no `_id`, no join tables.
- Names: fields in `camelCase`, types in `PascalCase`, values of enums in `CAPITALS`; mutations as verb and thing, `cancelOrder`.
- Each mutation takes one `input: CancelOrderInput!` and gives back its own payload type with what has changed: fields can be added later.
- `input` types only for what comes in. The input for creating and the one for changing are two: in the second everything is optional, and “absent” differs from `null`.
- Ways to look for one thing: `input OrderBy @oneOf { id: ID, number: String }`, not five optional arguments.
- Lists that grow are pages by cursor: `orders(first: Int!, after: String): OrderConnection!`, with a maximum on `first`. An `offset` skips and repeats rows while others are inserted.
- `Int` has 32 bits: amounts in cents, sizes and timestamps can exceed it. Dates and money are scalars of their own, whose parser refuses what is wrong.
- Write a description in `"""…"""` on every type and field whose meaning is not in its name: units, zone, what `null` means.

## Null and errors
kind: errors
when: null, errors, extensions, GraphQLError, formatError, union, __typename, throw, nullable
- `!` on a field is a promise for ever: if its resolver fails, the parent becomes null, and so on up, until the whole answer is lost. What depends on another service or on a permission stays nullable.
- Lists: `[Item!]!` is the usual form; a list that is empty is not a list that failed.
- Removing `!` from the type of an answer breaks clients; adding it to an argument breaks them too.
- Failures that the client must show (out of stock, name taken) are data: `union CancelResult = Order | AlreadyShipped`. `errors` is for faults and for permissions, with a fixed word in `extensions.code`.
- Do not send stacks and messages of the database: mask what is unexpected, and log it with an identifier.
- The answer may be 200 and hold `errors` beside a partial `data`: the client looks at both.

## Resolvers and the N+1 problem
kind: performance
when: resolver, resolve, DataLoader, dataloader, context, parent, findMany, findUnique, batch, info, @defer
- A resolver of a field runs once for each parent: fifty orders with `customer` are fifty queries. Use a `DataLoader` for each kind of key.
- A loader is made for each request, in the context. A global one keeps old data and shows to one user what was loaded for another.
- The batch function gives back a list as long as the keys and in the same order, with `null` or an `Error` where there is nothing: a query with `IN` returns another order and leaves holes.
- Resolvers call the same services as the rest of the application: no rules or queries written inside them.
- Fields of `Query` run together; those of `Mutation` at the first level one after the other, nested ones together: no changes in nested fields.
- `totalCount` and other expensive fields have their own resolver, so that they cost only when asked.
- Look at the queries made by one operation in the log or in the traces, not at the time of the single resolver.

## Security and limits
kind: security
when: introspection, depth, complexity, alias, auth, context.user, persisted, playground, CSRF, uploads, rate limit, batching
- Permission is checked where the thing is loaded, not at the door: the same `User` is reached by `me`, `order.customer`, `comment.author` and `node(id:)`. Check the owner of every object asked by its identifier.
- Limit depth, cost (fields multiplied by `first`), number of aliases, of directives and of operations in one request, length of the text, and time. A limit on requests is not enough: with aliases one request tries a thousand passwords.
- For a service used only by your own applications: persisted operations, and nothing else is accepted.
- Introspection switched off hides little: suggestions in errors (“did you mean”) and the code of the client tell the names. It does not replace permissions.
- Mutations never with `GET`; ask for `Content-Type: application/json` or a header of your own, so that a form of another site cannot send them.
- The value of a `String` or of a JSON scalar is not checked: before a query, a file or an address it needs the same care as in any API.
- Fields of an input go to the database one by one: spreading `...input` writes also what is added to the schema tomorrow.

## Operations written by clients
kind: web
when: query, mutation, subscription, fragment, useQuery, gql, variables, refetchQueries, cache, codegen, urql, apollo
- Values travel as variables, `query Order($id: ID!)`, never joined into the text: it is injection, and it defeats every cache.
- Every operation has a name: logs, persisted operations and tools need it.
- Ask only for what is shown; a fragment beside each component that uses it, not one large fragment for all.
- Always ask for `id` (and `__typename` in unions): the caches of Apollo and urql need them to update what is on the screen.
- After a mutation, take the changed fields from its payload. For lists, update the cache or ask again: they do not change by themselves.
- Types are generated (GraphQL Code Generator) from schema and operations, in CI too, with a failure when they differ from those in the repository.

## Where people go wrong
kind: pitfalls
- One endpoint for a page, `homePageData`: it is REST again, and cannot be reused.
- A new value in an enum, or a new type in a union, can break clients with no branch for the unknown: announce it, and write that branch.
- Removing a field: `@deprecated(reason: "use total")`, measure who still asks for it, then remove. No versions in the address.
- Subscriptions that send the whole object: send the identifier and what changed, and check the permission at every event, not only at the start.
- Two copies of the `graphql` package in `node_modules`: “from another module or realm”. One version only, with `overrides`.
- Tests: run real operations on the schema with a fake context, among them one for each forbidden path; compare the schema with the published one (`graphql-inspector`, `rover`) and stop on breaking changes.
