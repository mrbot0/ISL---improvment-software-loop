---
title: Symfony, with Doctrine and Messenger
about: Autowiring, input mapped to objects, Doctrine queries and entity manager, Messenger workers, voters, Symfony 8.
language: php
uses: symfony/framework-bundle, symfony, doctrine/orm, doctrine/doctrine-bundle, symfony/messenger, symfony/security-bundle, symfony/console, twig/twig, bin/console, config/services.yaml, config/bundles.php, symfony.lock, api-platform/core
checked: 2026-12
versions: 8.2 is the newest (November 2026, PHP 8.4+), 7.4 is the LTS (PHP 8.2+, fixes until November 2028, security until November 2029). 6.4 gets only security fixes, until November 2027. Doctrine ORM 3.
---
Symfony checks its wiring when the container is compiled, so many faults can be found before running anything. Those that remain
are in Doctrine (lazy queries, a closed manager), in workers that live for hours, and in access rules that depend on order.

## Services and configuration
kind: idiom
when: services.yaml, autowire, autoconfigure, #[Autowire, #[AsCommand, #[AsEventListener, #[AsMessageHandler, ContainerInterface, #[Route, AbstractController, %env(, #[Target, #[AutowireIterator
- Dependencies through the constructor, as interfaces, `private readonly`. No `$container->get()` in the code: it hides what a class needs.
- Attributes on the class (`#[AsCommand]`, `#[AsEventListener]`, `#[AsMessageHandler]`, `#[Route]`) instead of tags in YAML. Follow the way of the project.
- Scalar values: `#[Autowire(env: 'API_KEY')] string $key` or `#[Autowire(param: 'x')]`. Never `$_ENV` or `getenv()` in a service.
- Several implementations of one interface: `#[Target]`, `#[AutowireIterator('app.exporter')]`, not a `switch` with `new`.
- Services are shared: a property that keeps the user or the last result passes it on to the next message in a worker, or to the next request with FrankenPHP in worker mode. Keep no state, or implement `ResetInterface`.
- Before saying it works: `bin/console lint:container`, `lint:yaml config`, `lint:twig templates`, `debug:router`, `doctrine:schema:validate`.
- Controllers do three things: take the input, call a service, answer.

## Input, forms and answers
kind: web
when: #[MapRequestPayload, #[MapQueryParameter, #[MapQueryString, #[MapEntity, Request, getContent, FormType, isValid(), Assert\, ValidatorInterface, SerializerInterface, JsonResponse, #[Groups
- `#[MapRequestPayload] CreateOrder $dto` (6.3+) reads, converts and validates: 422 when the rules fail. `#[MapQueryString]` and `#[MapQueryParameter]` answer 404 when validation fails, unless `validationFailedStatusCode` says otherwise.
- `json_decode($request->getContent(), true)['x']` checks nothing. Where the project uses it, at least validate the result.
- Bind a form or a payload to a DTO, not to the entity: with the entity, `flush()` elsewhere in the request writes also values that did not pass validation.
- `$form->isSubmitted() && $form->isValid()`, always both, in this order.
- Nested objects are validated only with `#[Assert\Valid]`. `NotBlank` alone accepts any type: add `Type` or typed properties.
- Entities given to the serializer: `#[Groups]` with a list of what goes out. Without it relations are followed, with loops, and new columns are published.
- 8.0: `Request::get()` is gone, use `->query`, `->request`, `->attributes`; entities as arguments need an explicit mapping, `{id:order}` in the path (7.1+) or `#[MapEntity]`.

## Doctrine
kind: data
when: EntityManager, flush(, persist(, createQueryBuilder, findBy, findAll, getRepository, #[ORM\, leftJoin, addSelect, toIterable, wrapInTransaction, LockMode, UniqueConstraintViolationException, migrations
- A relation read in a loop or in Twig is one query for each row. `->leftJoin('o.customer', 'c')->addSelect('c')`: without `addSelect` the join is made and the relation is still loaded later.
- `setMaxResults` with a joined collection cuts rows, not entities: use `Doctrine\ORM\Tools\Pagination\Paginator`.
- `flush()` once at the end of the operation, not in a loop. It writes every change that is pending, also those made by others in the same request.
- After an exception in `flush()` the manager is closed and refuses everything. In a worker: `ManagerRegistry::resetManager()`, and load the entities again.
- `#[UniqueEntity]` is a check and not a guard: the unique index is needed, with `UniqueConstraintViolationException` caught.
- Concurrency: `wrapInTransaction` with `find($class, $id, LockMode::PESSIMISTIC_WRITE)`, or `#[ORM\Version]`.
- Many rows: `toIterable()` with `clear()` every few hundred; after `clear()` entities loaded before are detached. For a mass change use DQL `UPDATE`, which skips the events.
- The owning side decides: changing only the inverse collection writes nothing. `addItem()` must set both.
- Migrations: `make:migration` writes a proposal; read it, a renamed column becomes DROP and ADD. Never `schema:update --force` on real data.
- `->setParameter('x', $v)`; names of fields for `orderBy` from a fixed list.

## Messenger and workers
kind: concurrency
when: MessageBusInterface, dispatch(, #[AsMessage, #[AsMessageHandler, messenger.yaml, messenger:consume, failure_transport, retry_strategy, DispatchAfterCurrentBusStamp, UnrecoverableMessageHandlingException, Scheduler
- Without a route to a transport the message is handled at once, in the same request. Check `routing` or `#[AsMessage('async')]` (7.2+).
- A message is delivered at least once: the handler must bear the second time. Put ids in it, not entities.
- If it is dispatched before the commit, the worker does not find the row. Dispatch after `flush()`, or `DispatchAfterCurrentBusStamp` with the `doctrine_transaction` middleware.
- Retries: 3 by default, then the `failure_transport`. If none is configured the message is lost. For an error that will never pass throw `UnrecoverableMessageHandlingException`.
- Workers: `messenger:consume async --time-limit=3600 --memory-limit=256M` under a supervisor, and `messenger:stop-workers` at each release, because they keep the old code in memory.

## Security
kind: security
when: security.yaml, access_control, #[IsGranted, Voter, denyAccessUnlessGranted, |raw, csrf_token, #[IsCsrfTokenValid, UserPasswordHasher, trusted_proxies, APP_SECRET, APP_ENV, profiler, UploadedFile, HttpClient, NoPrivateNetworkHttpClient
- In `access_control` only the first rule that matches counts: the specific ones above, and a closed one at the bottom.
- Roles say who may enter, voters who may touch this object: `#[IsGranted('EDIT', subject: 'order')]`. A controller that loads by id without a voter or an owner in the query is a finding.
- `|raw` in Twig on text of users is XSS; for HTML of users `|sanitize_html`.
- Forms carry a CSRF token by themselves; a button or link that deletes needs `#[IsCsrfTokenValid('delete', tokenKey: 'token')]` and POST.
- `APP_ENV=prod` and `APP_DEBUG=0`. The profiler in production shows requests, sessions and queries.
- `trusted_proxies` with the real addresses; otherwise the address of the client and `https` are either wrong or chosen by the client.
- Addresses given by users: wrap the client in `NoPrivateNetworkHttpClient`.
- The HTTP client is lazy: a 4xx raises only when the content is read, and in the destructor. Give `timeout` (silence) and `max_duration` (total).
- Files: `guessExtension()` looks at the content, `getClientOriginalName()` is chosen by the client.

## Tests and upgrades
kind: testing
when: WebTestCase, KernelTestCase, createClient, loginUser, assertResponseIsSuccessful, InMemoryTransport, DAMA, phpunit, SYMFONY_DEPRECATIONS_HELPER, deprecation, upgrade, UPGRADE
- `$client = static::createClient(); $client->loginUser($user);` and a request for each rule of access, also with the wrong user. `self::getContainer()` gives private services too.
- `in-memory://` as a transport in the tests: then `$transport->getSent()`. `MockHttpClient` for calls to others.
- `dama/doctrine-test-bundle` wraps each test in a transaction.
- To pass to a new major version: go to the last minor (7.4), bring deprecations to zero, then change. 8.0 removed the XML configuration, the `!tagged` tag, the fluent PHP configuration and what 7.4 announced; it wants PHP 8.4.
- A version that is not LTS is supported for about eight months: a project that cannot follow every six months stays on 7.4.
