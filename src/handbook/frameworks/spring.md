---
title: Spring Boot
about: Spring Boot 3 and 4: transactions that really start, JPA without surprises, closed endpoints, limits on calls, tests that say the truth.
language: java, kotlin, groovy
uses: org.springframework, spring-boot, @SpringBootApplication, org.springframework.boot:spring-boot-starter, org.springframework.boot:spring-boot-starter-web, org.springframework.boot:spring-boot-starter-webmvc, org.springframework.boot:spring-boot-starter-webflux, org.springframework.boot:spring-boot-starter-data-jpa, org.springframework.boot:spring-boot-starter-security, org.springframework.boot:spring-boot-starter-test
checked: 2026-12
versions: 4.2 is the newest (November 2026, Spring Framework 7.1); 4.1 is of June 2026; 4.0 leaves support with December 2026, 3.5 left it in June 2026. Java 17 at least.
---
Spring does its work through proxies and through what it finds on the class path. When something seems to be ignored (a transaction, a cache, a rule of
access), either the call did not pass through the proxy, or the automatic configuration withdrew because a bean of yours took its place.

## Beans and settings
kind: idiom
when: @Autowired, @Component, @Service, @Configuration, @Bean, @Value, @ConfigurationProperties, application.yml, application.properties, @Profile, @PostConstruct, @ConditionalOnMissingBean
- Dependencies in the constructor, with `final` fields and no `@Autowired`. A cycle is a fault of design: do not repair it with `@Lazy` or `allow-circular-references`.
- A bean is one for all the requests: no field that keeps the data of one of them.
- Settings: `@ConfigurationProperties("mail") @Validated record MailProperties(@NotBlank String host, Duration timeout)`, not twenty `@Value`. A missing setting must stop the start.
- Declaring your own `ObjectMapper`, `DataSource` or `RestClient.Builder` switches off the ready one with all its properties. First look for a property or a `…Customizer`. In Boot 4 the bean is a `JsonMapper`.
- `java -jar app.jar --debug`, or `/actuator/conditions`, says why a configuration was applied or not.
- Secrets from the environment or `spring.config.import=configtree:/run/secrets/`, not in `application.yml`.
- With `spring.threads.virtual.enabled=true` (3.2+, Java 21) every request has a virtual thread: limits are then those of the pool of connections, not of Tomcat.

## Transactions and other annotations that need the proxy
kind: errors
when: @Transactional, @Async, @Cacheable, @Retryable, propagation, REQUIRES_NEW, rollbackFor, readOnly, TransactionTemplate, @TransactionalEventListener, UnexpectedRollbackException, @Scheduled
- `this.save()` inside the same class does not pass through the proxy: `@Transactional`, `@Async`, `@Cacheable` do nothing. Move the method to another bean, or use a `TransactionTemplate`. On `private` methods they never work.
- A checked exception does not roll back: `rollbackFor = Exception.class`, or for the whole program `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)` (6.2+).
- An exception caught inside an outer transaction has already marked it: at the end comes `UnexpectedRollbackException`.
- The transaction is on the service, short, without HTTP calls or mail inside: they hold a connection. `REQUIRES_NEW` takes a second one, and with a small pool all the threads wait for each other.
- Mail and messages after the commit: `@TransactionalEventListener`. Writing to the database there needs `REQUIRES_NEW`. If the message must not be lost, an outbox table.
- `@Async` without a pool configured, and with a `void` method, loses the exceptions: return a `CompletableFuture`. The user of Spring Security does not pass to the other thread by itself.
- `@Scheduled` has one thread by default (`spring.task.scheduling.pool.size`) and runs on every instance: a lock in the database when it must run once.

## Data with JPA
kind: data
when: @Entity, JpaRepository, @OneToMany, @ManyToOne, FetchType, @Query, EntityManager, LazyInitializationException, ddl-auto, open-in-view, Hibernate, Pageable, @Modifying, flyway, liquibase, saveAll
- N+1: a list, and then a query for each element. Look at the statements in a test. `@EntityGraph(attributePaths = "lines")`, `join fetch`, a projection, or `hibernate.default_batch_fetch_size`.
- `@ManyToOne` and `@OneToOne` load at once by default: always `fetch = LAZY`. `spring.jpa.open-in-view=false` in new projects: in an old one it brings to light the queries made by the page.
- `join fetch` of a collection together with a page: Hibernate reads everything and cuts in memory (HHH90003004). First the page of identifiers, then the data.
- `ddl-auto` is `validate` or `none`: the schema changes with Flyway or Liquibase. In Boot 4 they need `spring-boot-starter-flyway` or `spring-boot-starter-liquibase`: the library alone is not enough, and nothing is said.
- `@Version` where two people change the same row, and `OptimisticLockingFailureException` answered with 409.
- `@Modifying` does not update the objects already loaded: `clearAutomatically = true`. `save` on a loaded entity is not needed.
- `saveAll` does not send one statement for all: `hibernate.jdbc.batch_size`, and no `IDENTITY` for the keys.

## Requests and answers
kind: web
when: @RestController, @RequestBody, @Valid, @PathVariable, ResponseEntity, @ControllerAdvice, @ExceptionHandler, ProblemDetail, MultipartFile, Pageable, RestClient, RestTemplate, WebClient, @GetMapping
- Never an entity as `@RequestBody` or as an answer: the sender decides the fields (`role`, `ownerId`), and the receiver sees them all. A `record` for each, with `@Valid`, also on the inner objects.
- One `@RestControllerAdvice` that gives `ProblemDetail`; `spring.mvc.problemdetails.enabled=true` for the errors of the framework. No text of the exception in the answer.
- `Pageable` from outside: `spring.data.web.pageable.max-page-size`, and only the columns foreseen in `sort`.
- Calls to others: `RestClient` (3.2+), built from the injected `RestClient.Builder`. `RestTemplate` is on its way out, deprecated in Boot 4.2. Always limits: in Boot 4 `spring.http.clients.connect-timeout` and `read-timeout`.
- Repeat a call only if it can be done twice: Spring 7 has `@Retryable` and `@ConcurrencyLimit` of its own, with `@EnableResilientMethods`.
- In WebFlux nothing may block: no `block()`, no JDBC. If the project uses JPA, MVC with virtual threads is simpler.

## Who may do what
kind: security
when: SecurityFilterChain, HttpSecurity, permitAll, csrf, requestMatchers, @PreAuthorize, @EnableMethodSecurity, actuator, cors, PasswordEncoder, oauth2ResourceServer, JwtDecoder, WebSecurityConfigurerAdapter, SpelExpressionParser
- Close by default: the last rule is `anyRequest().authenticated()`, or `denyAll()`. The rules are read in order: a wide `permitAll` above opens what follows.
- `csrf(csrf -> csrf.disable())` only if the browser sends no cookie and no Basic: an API with a token in the header.
- To be signed in is not to be the owner: `repository.findByIdAndOwner(id, user)`, or `@PostAuthorize("returnObject.owner == authentication.name")`, with `@EnableMethodSecurity`. Without that annotation `@PreAuthorize` is ignored.
- Actuator: `management.endpoints.web.exposure.include` with the two or three needed. `env`, `heapdump`, `loggers` in public give away secrets.
- Tokens: `issuer-uri`, and the check of the audience, which must be asked for (`spring.security.oauth2.resourceserver.jwt.audiences`).
- `PasswordEncoderFactories.createDelegatingPasswordEncoder()`. `NoOpPasswordEncoder` nowhere.
- Text from outside never in a SpEL expression, in `@Query` joined with `+`, or in the name of a view.
- An address chosen by a user: from Boot 4.1 the HTTP clients take an `InetAddressFilter` that refuses internal networks.

## Tests
kind: testing
when: @SpringBootTest, @WebMvcTest, @DataJpaTest, @MockBean, @MockitoBean, MockMvc, TestRestTemplate, RestTestClient, @ServiceConnection, @DirtiesContext, @WithMockUser, @AutoConfigureMockMvc, Testcontainers
- The smallest one that serves: plain JUnit for the logic, `@WebMvcTest(OrderController.class)`, `@DataJpaTest`, and few `@SpringBootTest`.
- The context is kept between tests with the same configuration: every different set of `@MockitoBean`, and `@DirtiesContext`, starts another one. A base class for all.
- `@MockitoBean` (3.4+) in place of `@MockBean`, which is gone in 4.
- In Boot 4 `@SpringBootTest` no longer brings `MockMvc` nor `TestRestTemplate`: `@AutoConfigureMockMvc`, `@AutoConfigureRestTestClient`.
- `@Transactional` on a test hides lazy loading and constraints checked at the commit: `flush()` and `clear()` before the check, or no transaction.
- The database is the real one: `@Container @ServiceConnection static PostgreSQLContainer db` (3.1+). Before 3.4 `@DataJpaTest` also needs `@AutoConfigureTestDatabase(replace = NONE)`, or it puts H2 in its place.
- For each closed endpoint, a test without a user (401) and one with the wrong user (403 or 404).

## From 3 to 4
kind: versions
when: javax.persistence, jakarta, com.fasterxml.jackson, tools.jackson, spring-boot-starter-web, spring-boot-starter-aop, Undertow, properties-migrator, spring-boot-starter-parent, spring.factories, upgrade
- One step at a time: the last 2.7, 3.0 (`javax` becomes `jakarta`, Java 17), the last 3.5 without warnings, then 4.
- 4.0: Jackson 3, with the packages in `tools.jackson` (the annotations stay in `com.fasterxml.jackson.annotation`); `spring-boot-jackson2` as a bridge.
- Starters with new names: `spring-boot-starter-webmvc`, `-aspectj`, `-security-oauth2-client`; each has one for tests. Undertow is no longer there.
- `spring-boot-properties-migrator` during the change says which properties have a new name; then it is removed.
- Spring Security 7 has only the form with lambdas: `authorizeHttpRequests(a -> …)`; `and()` and `authorizeRequests` are gone.
- 4.2: `server.forward-headers-strategy` gives way to `server.request.header.forwarded`; the module for RabbitMQ is `spring-boot-rabbitmq`.
