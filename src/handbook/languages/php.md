---
title: PHP
about: Writing PHP with strict types, exceptions that are not swallowed, safe sessions and queries, and versions kept straight.
language: php
checked: 2026-12
versions: 8.6 is the newest (November 2026); 8.5, 8.4 and 8.3 get repairs, 8.2 ends on 31 December 2026. Look at `require.php` and `config.platform.php` in composer.json before using anything newer.
---
PHP converts types by itself and starts from nothing at each request. The first gives wrong values that travel far before being
noticed; the second hides leaks and shared state, until the same code runs in a worker that lives for days.

## How PHP is written now
kind: idiom
- `declare(strict_types=1);` as the first line of every new file. It rules the calls made in that file, not those received. Adding it to an old file changes behaviour: do it with tests.
- Style PER or PSR-12, with the tool that is configured (`.php-cs-fixer.dist.php`, `pint.json`, `phpcs.xml`). One class for each file, names following PSR-4.
- Properties promoted in the constructor, `readonly` (8.1+; whole classes 8.2+), `enum` (8.1+) for closed lists, `match` and not `switch`: it compares with `===` and throws if no case fits.
- `empty($v)` is true also for `"0"` and `0`: say what you mean, `$v === ''`, `$v === null`.
- `clone($order, ['state' => State::Paid])` and the pipe `|>` are 8.5+; property hooks and `public private(set)` 8.4+.

## Types and comparisons
kind: types
when: strict_types, ==, ===, in_array, array_search, mixed, ?string, readonly, enum, phpstan, psalm, @var, (int), instanceof, declare
- `===` always. `"1e3" == "1000"`, `"0" == false` and `null == []` are true; `0 == "abc"` was true until 7.4 and is false from 8.0.
- `in_array($v, $list, true)` and `array_search($v, $list, true)`: the third argument, always. `array_search` returns `0` for the first: compare with `!== false`. The same for `strpos`; or `str_contains`, `str_starts_with` (8.0+).
- Type every parameter, property and result; `void`, `never`, `static`. `?string $x = null`, not `string $x = null`: the implicit null is deprecated from 8.4.
- PHP does not know what an array contains: write it for the analyser, `/** @param list<Order> $orders */`, `array{id: int, name: string}`. If the shape passes through three functions, it is a class.
- PHPStan or Psalm at the level the project has; what was already wrong goes in the baseline and does not grow. `@phpstan-ignore` with the identifier of the error.
- `(int) "12abc"` is 12: for data from outside `filter_var($v, FILTER_VALIDATE_INT)`, which returns `false`, and compare with `=== false`.

## Errors and exceptions
kind: errors
when: try, catch, throw, Throwable, finally, set_error_handler, error_reporting, trigger_error, @file, json_decode, die(, exit
- `TypeError` and the other `Error` are not `Exception`: at the outer edge catch `Throwable`, inside only the class you can handle.
- `throw new OrderNotFound($id, previous: $e)`: without `previous` the cause is lost.
- An empty `catch` hides the fault. Log with the object (`$logger->error('…', ['exception' => $e])`), not only `getMessage()`.
- Old functions return `false` and a warning: `file_get_contents`, `fopen`, `mkdir`, `preg_match`, `unserialize`. Check with `=== false`; a handler that turns warnings into `ErrorException` finds them all.
- `json_decode($s, true, flags: JSON_THROW_ON_ERROR)` and the same for `json_encode`: without it an error is a `null` or a `false`.
- In production `display_errors=0`, `log_errors=1`, `error_reporting=E_ALL`. The message of an exception does not go to the user.
- A `return` in a `finally` throws away the exception under way (deprecated from 8.6).

## PDO and databases
kind: data
when: PDO, mysqli, prepare(, execute(, query(, fetch, beginTransaction, commit, lastInsertId, rollBack, fetchAll, SELECT, bindValue, Doctrine
```php
$pdo = new PDO('mysql:host=db;dbname=shop;charset=utf8mb4', $user, $pass, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,   // the default only from 8.0
    PDO::ATTR_EMULATE_PREPARES => false,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$st = $pdo->prepare('SELECT id, total FROM orders WHERE customer_id = ? AND state = ?');
$st->execute([$customerId, $state]);
```
- Values only as parameters. A list needs one `?` for each element: `implode(',', array_fill(0, count($ids), '?'))`, and an empty list is handled before.
- Names of columns and `ASC`/`DESC` from a map written in the code.
- `execute([...])` sends everything as text: for `LIMIT` with emulated queries use `bindValue(1, $n, PDO::PARAM_INT)`.
- `beginTransaction`, work, `commit`; in the `catch` `if ($pdo->inTransaction()) $pdo->rollBack();` and then `throw`. In MySQL a `CREATE TABLE` closes the transaction by itself.
- One query for the list and not one for each element. Large results one row at a time with `foreach ($st as $row)`; `fetchAll` keeps all in memory.
- Constants of one database are in classes of their own (`Pdo\Mysql::ATTR_…`, 8.4+); those on `PDO` are deprecated from 8.5.

## Requests, sessions and answers
kind: web
when: $_GET, $_POST, $_SESSION, session_start, header(, setcookie, $_SERVER, $_REQUEST, curl_init, curl_exec, http_response_code, file_get_contents
- `session_regenerate_id(true)` after the sign-in and at each change of rights. At the sign-out: empty `$_SESSION`, delete the cookie, `session_destroy()`.
- Cookies: `['secure' => true, 'httponly' => true, 'samesite' => 'Lax', 'path' => '/']`. `session.use_strict_mode`, `cookie_httponly` and `cookie_samesite=Lax` are the default only from 8.6: set them, with `cookie_secure`.
- The session file is locked for the whole request: slow requests of the same user wait in line. `session_write_close()` as soon as it has been read, or `session_start(['read_and_close' => true])`.
- After `header('Location: …')` there must be an `exit`: the script goes on, and prints what the redirect should have hidden.
- `$_GET['id']` may be an array (`?id[]=1`) or be missing: check the type before using it.
- `HTTP_X_FORWARDED_FOR` and `HTTP_HOST` are written by the client: only behind a known proxy, and never to build links of a password reset.
- curl: `CURLOPT_CONNECTTIMEOUT`, `CURLOPT_TIMEOUT`, `CURLOPT_PROTOCOLS_STR` with `https` (8.3+); compare the result with `=== false` and read `CURLINFO_RESPONSE_CODE`. `file_get_contents($url)` waits for `default_socket_timeout`, 60 seconds.

## Dates, money and text
kind: data
when: DateTime, DateTimeImmutable, strtotime, date(, strlen, substr, mb_substr, mb_strlen, floatval, number_format, round, bcadd, setlocale, iconv
- `DateTimeImmutable` and not `DateTime`: `modify` on the second changes the object that others hold; on the first it returns a new one, which must be kept.
- Always the zone: `new DateTimeImmutable('now', new DateTimeZone('UTC'))`. `strtotime('+1 month')` on 31 January lands in March.
- `createFromFormat('Y-m-d', $s)` takes the present time for the missing parts: add `!` (`'!Y-m-d'`). `2026-02-31` is accepted and becomes March: compare what comes out with what went in.
- `strlen`, `substr`, `strtoupper` work on bytes: `mb_strlen`, `mb_substr`, or the `grapheme_` functions for what a person sees. `mb_trim` (8.4+). Regular expressions with `/u`.
- Money in whole cents, or `bcmath` with strings, `BcMath\Number` (8.4+). `(int) (0.29 * 100)` is 28: `round` first.

## Speed and long-running workers
kind: performance
when: opcache, memory_limit, yield, array_merge, preload, FrankenPHP, Swoole, RoadRunner, Octane, static, queue, worker, fpm
- Most of the time is in the queries: count them first. Then a profiler (`xhprof`, SPX, Blackfire), not Xdebug, which changes the proportions.
- OPcache on, `opcache.validate_timestamps=0` in production with a reload at each release. `composer install --no-dev --classmap-authoritative`. The JIT helps computation, not pages.
- `array_merge` inside a loop copies all each time: collect the parts and `array_merge(...$parts)` once.
- A generator (`yield`) for large files and exports. `foreach ($a as &$v)` does not save memory.
- In a worker (queue, Octane, FrankenPHP, Swoole, RoadRunner) the process is not born again: `static` properties, singletons, the user signed in, the locale and an open transaction pass to the next request. Clean at the end of each, connect again when the database has closed, stop after a number of jobs.

## Tests
kind: testing
when: PHPUnit, Pest, TestCase, assertSame, dataProvider, createMock, expectException, Mockery, it(, test(, setUp, phpunit.xml
- `assertSame`, not `assertEquals`: the second compares with `==`, and `"1"` equals `1`.
- `#[DataProvider('cases')]` on a `public static` method that returns named cases. PHPUnit 12 reads only attributes: methods marked `@test` in a comment are no longer run, and `@dataProvider` gives no data.
- `expectException(OrderNotFound::class)` right before the line that must throw; what comes after that line is not executed.
- Tests of the database on the same engine as production, each inside a transaction that is taken back. SQLite in place of MySQL hides differences of types and locks.
- PHPUnit 13 and Pest 5 want PHP 8.4, PHPUnit 12 wants 8.3, PHPUnit 11 wants 8.2. `infection` changes the code to see whether a test notices.

## Security in PHP
kind: security
when: unserialize, eval(, exec(, shell_exec, system(, include, require, $_GET, $_REQUEST, md5, rand(, extract(, htmlspecialchars, move_uploaded_file, simplexml_load_string, password_hash, $_FILES, $$
- Text into HTML: `htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')`, or a template that escapes (Twig, Blade `{{ }}`; `{!! !!}` and `|raw` do not). Into JavaScript: `json_encode($v, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT)`.
- `unserialize` on data from outside runs code of your classes: JSON. If it has to stay, `['allowed_classes' => false]`. A `phar://` in the name of a file did the same before 8.0.
- `password_hash($p, PASSWORD_DEFAULT)`, `password_verify`, `password_needs_rehash`. Tokens with `bin2hex(random_bytes(32))`, compared with `hash_equals`: with `==` two different hashes starting with `0e` and digits are equal.
- `include $_GET['page']` and every name of a file from outside: a map of allowed names. `basename()` alone is not enough for folders.
- Programs: `new Process([...])` of Symfony or `proc_open` with an array. With one string, `escapeshellarg` on each value.
- Uploads: check `['error']`, `move_uploaded_file`, a name and an extension chosen by you, the type read from the content (`finfo`), a folder outside the public one.
- Do not switch on `LIBXML_NOENT` or `LIBXML_DTDLOAD` for XML from outside: they open its external entities.

## Composer and checks
kind: tooling
when: composer.json, composer.lock, autoload, require-dev, vendor, phpstan, php-cs-fixer, rector, psr-4, artisan, audit
- An application commits `composer.lock`, and production runs `composer install --no-dev`, never `update`. To raise one package: `composer update vendor/name --with-dependencies`.
- `config.platform.php` with the version of the server: otherwise packages are chosen for the PHP of who runs Composer.
- Checks, in order: `composer validate --strict`, `php -l`, style, `phpstan analyse`, tests, `composer audit`.

## Where people go wrong
kind: pitfalls
- After `foreach ($a as &$v)` the reference stays: the next `foreach` with `$v` overwrites the last element. `unset($v)`, or do not use it.
- Arrays are copied when passed, objects are not. `clone` copies only the outside: `__clone` for the inner ones.
- `array_filter` without a function also removes `0` and `"0"`, and leaves holes in the keys: `array_values` before `json_encode`, otherwise the list becomes an object.
- `sort` changes the array and returns `true`. The function for `usort` returns a number (`<=>`), not a boolean.
- `isset($a['k'])` is false when the value is null: `array_key_exists`.

## What changed between versions
kind: versions
when: "php":, deprecated, E_DEPRECATED, utf8_encode, dynamic property, #[, rector, upgrade, strftime, each(, create_function
- 8.1: `null` to a parameter of an internal function that does not expect it (`strlen(null)`) is deprecated. 8.2: properties that are not declared are deprecated: declare them, or `#[\AllowDynamicProperties]`; `utf8_encode` and `utf8_decode` too.
- 8.3: constants with a type, `#[\Override]`, `json_validate`. 8.4: property hooks, `Dom\HTMLDocument`, `new Foo()->bar()` without brackets, the bcrypt cost goes from 10 to 12; `$escape` of `fgetcsv` and `fputcsv` has to be given.
- 8.5: `|>`, `clone` with values, `#[\NoDiscard]`, the classes `Uri\…`; deprecated the backtick, `(boolean)`, `(integer)`, `(double)`, `null` as a key, `curl_close`; softly `__sleep` and `__wakeup`: `__serialize`, `__unserialize`.
- 8.6: `version_compare(?, '8.6', '>=')` makes a closure, `clamp()`, `Time\Duration`; deprecated `is_integer`, `is_double`, `doubleval`, `spl_object_hash`, `mb_ereg`. `fclose` and `file_put_contents` return `false` when the disk is full at the end; `trim` also removes the form feed.
