---
title: Laravel
about: Eloquent queries, what a request may write, jobs that run twice or too early, configuration, and Laravel 13.
language: php
uses: laravel/framework, laravel, illuminate, Illuminate, artisan, laravel/sanctum, laravel/passport, laravel/horizon, laravel/octane, livewire/livewire, inertiajs/inertia-laravel, pestphp/pest, bootstrap/app.php, blade.php
checked: 2026-12
versions: 13 is the newest (March 2026, PHP 8.3+), 12 has security fixes until February 2027, 11 and older are out of support. From 11 the middleware are configured in bootstrap/app.php and not in Http/Kernel.php.
---
Eloquent, facades and the container make short code whose cost is not visible: a property is a query, an array is a write of any
column, an exception in a job is a second run. Laravel can refuse most of these by itself, if it is told to.

## Eloquent: queries
kind: performance
when: Eloquent, Model, with(, load(, whereHas, ->get(), ->all(), chunk, cursor, lazy(, withCount, paginate, hasMany, belongsTo, foreach, preventLazyLoading, DB::table
- `$order->customer->name` in a loop, in Blade or in a resource is one query for each row: `Order::with('customer')`. Only the columns needed: `with('customer:id,name')`, with the key among them.
- In `AppServiceProvider::boot`: `Model::shouldBeStrict(! app()->isProduction())`. It raises for lazy loading, for attributes that were not selected and for fields discarded in silence.
- `Model::automaticallyEagerLoadRelationships()` (12.8+) loads a relation for the whole collection at its first use. It repairs old code, it does not take the place of `with`.
- `$user->posts` is the loaded collection, `$user->posts()` is a new query. `$user->posts()->count()` in a loop: `withCount('posts')`.
- `Model::all()` and `->get()` followed by `->filter()` load everything and filter in PHP: put the condition in the query.
- Many rows: `chunkById(1000, ...)` or `lazyById()`. With plain `chunk` rows are skipped when the loop changes the column it filters on.
- `whereHas` on large tables becomes a slow `EXISTS`: look at the plan, add the index on the foreign key. `foreignId()->constrained()` makes it on MySQL, not on PostgreSQL.
- `insert`, `upsert`, and `update` on a query do not fire events of the model; `insert` does not write the timestamps either.

## Writing: what gets in, and races
kind: data
when: create(, fill(, update(, $fillable, $guarded, #[Fillable, FormRequest, validated(, $request->all(), DB::transaction, lockForUpdate, firstOrCreate, updateOrCreate, increment, Rule::unique, casts
- `Order::create($request->all())` with `$guarded = []` lets the client write `user_id`, `role`, `price`. Use a `FormRequest` and `$request->validated()`; or `$request->safe()->only([...])`.
- Validate the inside of arrays too: `'items' => ['array', 'max:100']`, `'items.*.id' => ['integer']`. A rule only on `items` lets any key through in `validated()`.
- `authorize()` of a `FormRequest` that returns `true` is a decision to be justified, not a formality.
- `Rule::unique` and `firstOrCreate` do not replace the unique index of the table: two requests together pass both. Catch `UniqueConstraintViolationException` (10+).
- Read, decide, write: `DB::transaction(function () { $a = Account::lockForUpdate()->find($id); ... }, attempts: 3);`. For a counter `->where('stock', '>', 0)->decrement('stock')` and look at the number of rows changed.
- An exception caught inside `DB::transaction` commits the half that was done.
- Money: `decimal:2` as a cast gives a string. Compute in cents or with `bcmath`, not with floats.
- Dates: `immutable_datetime` as a cast; Carbon objects otherwise change when one calls `->addDay()` on them.

## Queues
kind: resources
when: ShouldQueue, dispatch, handle(), failed(, $tries, retry_after, timeout, backoff, afterCommit, ShouldBeUnique, WithoutOverlapping, Horizon, queue:work, Bus::batch, schedule, onOneServer
- A job may run more than once: the second run must change nothing. Keep the state in the database, and send a key of idempotence to payment services.
- `retry_after` of the connection must be longer than the `$timeout` of the job, otherwise a second worker takes it while the first is still at work.
- A job sent inside a transaction can start before the commit: `->afterCommit()`, or `'after_commit' => true` on the connection. It is `false` by default.
- Set `$tries`, `$backoff` and `failed()`. The worker tries once by default and then puts the job in `failed_jobs`, that nobody reads; with `--tries=0` it goes on for ever.
- A model in the constructor is read again when the job runs: it has the values of then, not of now. Pass the values that must stay fixed.
- `ShouldBeUnique` avoids two in the queue, `WithoutOverlapping` two at work; both need a cache with locks shared by all the servers, and an expiry.
- `queue:work` keeps the code in memory: `queue:restart` at each release. Static properties and singletons survive from one job to the next, and with Octane from one request to the next: nothing of the user there.
- Scheduled tasks: `->withoutOverlapping()->onOneServer()`.

## Security
kind: security
when: DB::raw, whereRaw, orderByRaw, orderBy($request, {!!, Gate, Policy, authorize(, can:, csrf, VerifyCsrfToken, PreventRequestForgery, env(, APP_DEBUG, Storage, getClientOriginalName, unserialize, redirect()->to, signed, throttle
- Every route with an id needs a check on the object: `$this->authorize('update', $order)`, a policy, or `$request->user()->orders()->findOrFail($id)`. Route model binding finds any row; `scopeBindings()` ties a child to its parent.
- `whereRaw("a = ?", [$v])`. `orderBy($request->sort)` lets the client choose the column: a fixed list.
- `{!! $x !!}` does not escape. Data for a script: `@js($data)`, not `{{ json_encode() }}`.
- `APP_DEBUG=true` in production shows environment and queries. `APP_KEY` signs and encrypts: whoever has it forges cookies. To change it: `APP_PREVIOUS_KEYS` (11+).
- Files: `$request->file('f')->store('docs')` makes a name of its own; `getClientOriginalName()` is chosen by the client. Private files stay out of `public` and leave through a controller or a temporary address.
- `throttle:5,1` or `RateLimiter::for` on sign-in, codes and new passwords, by account and by address.
- `trustProxies(at: '*')` only if nobody reaches the server without the proxy.
- Laravel 13: the middleware against forged requests is `PreventRequestForgery`, which also reads `Sec-Fetch-Site`. Exceptions only for webhooks, and those check a signature.
- `$hidden` on the model, or better an API resource with the listed fields: `return $user` publishes every column added later.

## Configuration and errors
kind: errors
when: env(, config(, config:cache, report(, rescue(, abort(, Http::, withExceptions, throw_if, try, Log::
- `env()` only in the files of `config/`: after `config:cache` it returns `null` elsewhere. In the code `config('services.x.key')`.
- `Http::get()` raises only when there is no connection: a 500 is a normal answer. `Http::timeout(5)->connectTimeout(2)->retry(2, 200)->get($url)->throw()`. The default time limit is 30 seconds.
- `report($e)` and going on, or letting it pass: not an empty `catch`. Rendering for an API is configured in `withExceptions` of `bootstrap/app.php`.
- Services by the constructor, not `app()` in the middle of the code. Facades are fine at the edges and have fakes for the tests.
- At release: `composer install --no-dev -o`, `php artisan optimize`, `php artisan migrate --force` once only, then `queue:restart`.

## Tests
kind: testing
when: RefreshDatabase, Http::fake, Queue::fake, Bus::fake, Mail::fake, actingAs, assertDatabaseHas, factory(, Pest, PHPUnit, assertJson
- `RefreshDatabase` works inside a transaction. Use the engine of production: SQLite accepts what PostgreSQL and MySQL refuse.
- `Http::preventStrayRequests()` together with `Http::fake([...])`: a forgotten call fails instead of going out.
- `Queue::fake()` proves that the job was sent, not that it works: test `handle()` apart.
- For each route: without a user, with another user (403 or 404), with a field that must not be written.
- `$this->expectsDatabaseQueryCount(3);` before the request keeps N+1 from coming back.

## From 12 to 13, and before
kind: versions
when: Kernel.php, VerifyCsrfToken, serializable_classes, laravel/framework, upgrade, $casts, CACHE_PREFIX, phpunit.xml
- 13: `serializable_classes` is `false` in the new `config/cache.php`: PHP objects kept in the cache are not read back unless their class is listed.
- 13: the prefixes that the framework makes from the name of the application now have dashes. If the project does not set its own `CACHE_PREFIX`, `REDIS_PREFIX` and `SESSION_COOKIE`, the cache is empty and everybody is signed out.
- 13: models accept attributes such as `#[Fillable(['name'])]`; properties go on working. Do not mix the two in one project.
- 13: PHPUnit 12, Pest 4. 12: `Carbon` 3, where `diffIn...` returns decimals and can be negative.
- 11: no `Kernel.php`, middleware and exceptions in `bootstrap/app.php`; an application that was upgraded can keep the old structure.
