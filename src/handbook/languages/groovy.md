---
title: Groovy
about: Groovy where it is met today: build files of Gradle, pipelines of Jenkins, tests in Spock, and what surprises people who come from Java.
language: groovy
checked: 2026-12
versions: 6.0 is the newest (September 2026, JDK 17); 5 runs from JDK 11, 4 from JDK 8. Gradle and Jenkins bring their own Groovy: the version is theirs, not the project's.
---
Almost everything is accepted by the compiler and decided while running: a wrong name shows only when that line is reached. That is worst where it is
used most, in build files and pipelines, which nobody tests. Write little, with types, and keep the logic elsewhere.

## Groovy that can be read
kind: idiom
- Types on parameters and results; `def` only for local variables. In a class with logic `@CompileStatic`: wrong names become errors of the compiler, and it is faster.
- `?.` and `?:` for what may be missing. `a ?: b` takes `b` also when `a` is `0`, `""` or an empty list: when only null is meant, `a != null ? a : b`.
- Text without variables in single quotes. In double quotes `$x` is replaced, and the result is a `GString`, not a `String`.
- `collect`, `find`, `findAll`, `any`, `groupBy`, `collectEntries` in place of loops that fill a list. `each` cannot be interrupted: `return` inside it goes to the next element. For that a `for`.

## Errors in scripts
kind: errors
when: try, catch, throw, MissingPropertyException, MissingMethodException, NullPointerException, GroovyCastException, assert, failFast, catchError
- `MissingPropertyException` in a script is often a typing mistake, or a `def x` at the top that a method of the script cannot see: `@Field`, or pass it.
- An assignment without `def` in a script makes a global variable of the script: two parallel branches then write in the same one.
- `catch (e)` takes `Exception` and hides mistakes in the names too: name the type, and keep the cause when throwing again.
- In Jenkins `catch (Exception e)` around a `sh` also catches the interruption when a person presses “stop”: throw `FlowInterruptedException` again. `catchError(buildResult: 'FAILURE')`, or `post { failure { } }`, are clearer.

## Gradle build files
kind: tooling
when: build.gradle, settings.gradle, dependencies, tasks.register, doLast, plugins, implementation, subprojects, allprojects, gradle, configurations, ext
- `tasks.register('x')` and `tasks.named('x')`, not `tasks.create` nor `task x`: the others build the task at every start, also when nobody asks for it.
- What is written outside `doLast` runs at each command, `gradlew tasks` included: no network, no `git`, no reading of files there. `providers.exec { }` and `providers.gradleProperty('x')`.
- Inside `doLast` do not use `project`: it breaks the configuration cache. Copy what is needed in a variable before.
- Common settings in a plugin under `buildSrc` or `build-logic`, not in `subprojects { }`. Versions in `gradle/libs.versions.toml`.
- Properties are set with `=`: the form without it (`group 'x'`) is deprecated.
- `exclusiveContent` ties the group of your company to the internal repository: otherwise a package published outside with the same name can be taken in its place.

## Pipelines of Jenkins
kind: security
when: Jenkinsfile, pipeline, stage, sh, withCredentials, credentials(, node, @NonCPS, params, env, agent, evaluate, Eval.me, GroovyShell
- `sh "deploy ${params.NAME}"` lets whoever starts the build run commands of their own, and prints the secrets in the log. Single quotes, and the shell reads the variable: `withEnv(["NAME=${params.NAME}"]) { sh 'deploy "$NAME"' }`. The same inside `withCredentials`.
- The name of a branch and the title of a pull request are text from outside as well.
- The pipeline is saved at each step: what cannot be serialised (`Matcher`, an iterator, a `JsonSlurper` map) must not live across a `sh`. `readJSON`, or a small `@NonCPS` method without steps inside.
- `script { }` of a few lines: the rest goes in a script of the repository, that can be run at home, or in a shared library fixed to a version.
- `evaluate`, `Eval.me`, `GroovyShell` on text from outside run anything. `SecureASTCustomizer` reduces the language, it is not a wall.

## Tests with Spock
kind: testing
when: Specification, given:, when:, then:, expect:, where:, thrown(, Mock(, Stub(, Spock, @Unroll, setup
- Each line of `then:` and `expect:` is a check by itself. Inside `each { }` or an `if` it is not: write `assert`, or `with(order) { total == 10 }`, `verifyAll`.
- `1 * mail.send(_) >> true` checks and answers in the same line. When it is written in two places, the answer is lost: the one in `then:` wins.
- `thrown(OrderNotFound)` in `then:`, with one single call in `when:`.
- `where:` with a table for the cases. Values made there are computed before `setup`.
- Spock is bound to the version of Groovy: `spock-core:2.4-groovy-5.0`. The wrong suffix gives errors that seem to be about something else.

## Where people go wrong
kind: pitfalls
- `==` calls `equals`, or `compareTo` when there is one. Identity is `a.is(b)`, or `===`.
- A `GString` as a key of a map is not found by a `String`: `"$id".toString()`.
- `[id: 1]` has the key `'id'`: for the value of a variable `[(id): 1]`.
- SQL with `groovy.sql.Sql`: `sql.rows("… where id = $id")` sends parameters. With quotes around `'$id'`, or after `toString()` or `+`, it is plain text and open to injection.
- `XmlSlurper` refuses `DOCTYPE` by itself: do not pass `true` as third argument to accept it.
