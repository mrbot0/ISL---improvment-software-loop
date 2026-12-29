---
title: Ruby on Rails
about: Queries hidden in views, callbacks and jobs that run too early, migrations on a live table, parameters let through.
language: ruby
uses: rails, railties, activerecord, actionpack, activejob, turbo-rails, solid_queue, sidekiq, devise, pundit, rspec-rails, Gemfile, config/routes.rb, bin/rails, schema.rb, brakeman, strong_migrations
checked: 2026-12
versions: 8.1 is the newest (Ruby 3.2+), 8.0 loses its security fixes at the beginning of 2027, 7.2 and older are out of support. Look at config.load_defaults too: it says which behaviour is really on.
---
Rails decides a lot from names and from order: which columns exist, which callbacks run, when the job starts. What goes wrong is
usually not in the line one is reading but in the callback, the scope or the lazy query that it sets off.

## Queries
kind: performance
when: includes, preload, eager_load, joins, where, find_each, pluck, exists?, count, size, strict_loading, counter_cache, update_all, each do, N+1, load_async
- A relation read in a loop or in a partial is one query for each row. `includes(:author)` in the controller; `eager_load` when the condition is on the joined table; `preload` always makes separate queries.
- Calling a scope or `where`, `order`, `count` on a relation already loaded goes back to the database. On loaded data use `select { }`, `sort_by`, `size`.
- `size` uses what is loaded or a `counter_cache`; `count` always asks; `length` loads everything. `exists?` to know if there is one.
- `strict_loading` on a relation, a model or the whole application raises at a hidden query. In tests `assert_queries_count(2) { }` (7.2+).
- `find_each` for many rows: it goes by primary key, in blocks of 1000. `Model.all.each` loads the whole table.
- `update_all`, `delete_all`, `insert_all` make one statement and skip validations, callbacks and, for `update_all`, `updated_at`. Say so in a comment when it is on purpose.
- Columns used in `where`, `order` and foreign keys need an index; for `polymorphic` the pair type and id.
- `joins` on a `has_many` repeats the parent rows: `distinct`, or better `where(id: Comment.select(:post_id))`.

## Records, callbacks, races
kind: concurrency
when: after_save, after_create, after_commit, before_save, transaction, with_lock, lock!, find_or_create_by, uniqueness: true, save!, update!, RecordNotUnique, lock_version, perform_later, deliver_later
- `validates :email, uniqueness: true` does not stop two requests at the same moment. Add a unique index and rescue `ActiveRecord::RecordNotUnique`. The same for `find_or_create_by`; `create_or_find_by` relies on the index.
- `save` and `update` return `false` and go on. Inside a transaction and in jobs use `save!`, `update!`, `create!`: only an exception rolls back. `raise ActiveRecord::Rollback` is swallowed by the block, and does nothing in a nested one without `requires_new: true`.
- Jobs and mails start from `after_commit`, never from `after_save`: the worker would look for a row that is not there yet, or that was rolled back.
- `stock = stock - 1` loses updates: `Item.where(id: id).where("stock > 0").update_all("stock = stock - 1") == 1`, or `item.with_lock { }`.
- Callbacks that call other services, send mail or change other models make `save` unpredictable in tests and imports. Put the operation in an object with a name, called by the controller.
- `default_scope` acts also on creation and on associations, and one forgets it is there. Use named scopes.
- `dependent: :destroy` loads and destroys one by one, with callbacks; `:delete_all` does not. The foreign key in the database remains the real guard.

## Migrations on a database in use
kind: data
when: add_column, add_index, remove_column, change_column, change_column_null, add_foreign_key, disable_ddl_transaction!, algorithm: :concurrently, ignored_columns, ActiveRecord::Migration, null: false, add_reference, enum
- PostgreSQL: `add_index :orders, :user_id, algorithm: :concurrently` with `disable_ddl_transaction!` in the class. `add_reference` creates its index too: `index: { algorithm: :concurrently }`.
- Removing a column: first `self.ignored_columns += ["old"]` in one release, then `remove_column` in the next. Processes that are running keep the list of columns in memory.
- Renaming is adding, writing on both, copying, reading the new one, removing: `rename_column` breaks the code that is running.
- `add_foreign_key ..., validate: false`, and `validate_foreign_key` in a second migration. For NOT NULL on a large table a `CHECK` not validated first.
- Filling data goes in a task or a job in blocks, apart from the change of schema. In a migration never use the models of the application: they change later.
- `enum :status, { draft: 0, paid: 1 }`: with an explicit map. An array ties the numbers to the order, and a word put in the middle changes the old rows.
- Money in `decimal` with precision and scale, or in cents. The `strong_migrations` gem refuses dangerous migrations: do not wrap everything in `safety_assured`.

## Controllers and security
kind: security
when: params, permit, permit!, params.expect, html_safe, raw, redirect_to, find(params, constantize, send(, before_action, skip_before_action, protect_from_forgery, render inline, order(params, authenticate, Marshal.load
- `params.expect(user: [:name, :email])` (8.0+) answers 400 when the shape is wrong; `require(...).permit(...)` can raise a 500. `permit!` and permitting `:role`, `:user_id`, `:admin` let the client decide.
- Start from the owner: `current_user.orders.find(params[:id])`, not `Order.find(params[:id])`. With Pundit, `verify_authorized` in an `after_action` finds the forgotten ones.
- `find_by(token: params[:token])` with the parameter missing finds the first row that has no token. Check that it is present; for links use `generates_token_for` (7.1+).
- `User.authenticate_by(email:, password:)` (7.1+) takes the same time for a user that does not exist.
- Text from the client in `where("... #{x}")`, `order(x)`, `pluck(x)`, `find_by_sql` is SQL. Values as `where("a > ?", x)`, columns from a fixed list.
- `html_safe`, `raw` and `<%==` on text of users are XSS; `sanitize` for what may contain some tags. `link_to "x", user.url` accepts `javascript:`: check the scheme.
- `params[:type].constantize` and `send(params[:m])` choose any class and method: use a map.
- `redirect_to params[:next]` raises for other hosts since the defaults of 7.0: do not add `allow_other_host: true`; `url_from(params[:next])` gives nil for them.
- `rate_limit to: 10, within: 3.minutes, only: :create` (7.2+) on sign-in. Run `brakeman` in CI.

## Jobs
kind: resources
when: ActiveJob, ApplicationJob, perform, perform_later, retry_on, discard_on, Sidekiq, solid_queue, queue_as, perform_in, recurring.yml, Continuable
- A job can run twice: write it so that the second time changes nothing (a unique key, a state checked under lock, the key of idempotence of the payment service).
- Pass ids or records (GlobalID), not large objects. A record deleted meanwhile raises `ActiveJob::DeserializationError`: `discard_on` it. Sidekiq used directly takes only simple JSON values: symbols become strings.
- Active Job does not retry by itself: `retry_on SomeError, wait: :polynomially_longer, attempts: 5` (7.1+). Sidekiq used directly retries 25 times.
- Without `config.active_job.queue_adapter` jobs run in threads of the web process and are lost at a restart. New applications of Rails 8 use Solid Queue.
- Long jobs: `include ActiveJob::Continuable` with `step` (8.1+), so that a release does not start them again from zero.
- Always limits of time on calls to others: `Net::HTTP` waits 60 seconds by default.

## Views, forms, time
kind: pitfalls
when: turbo, turbo_stream, form_with, unprocessable_entity, unprocessable_content, see_other, Time.now, Date.today, cache, Rails.cache.fetch, ||=, Current
- With Turbo a form with errors must be rendered with status 422, and a redirect after `DELETE` or `PATCH` with `status: :see_other`: otherwise the page does not change or the method is repeated.
- `Time.current` and `Date.current` follow the zone of the application, `Time.now` and `Date.today` the one of the server: one day of difference near midnight.
- `Rails.cache.fetch(key, expires_in: 10.minutes)`: the key contains everything the result depends on: user, language, `updated_at`. A cached partial must not contain things of one user.
- `@x ||= compute` computes again when the result is `nil` or `false`: `return @x if defined?(@x)`.
- `present?` on a relation loads all of it: `exists?` or `any?`.
- `Current.user` is empty in jobs and in the console: pass the user as an argument.
- Tests: `travel_to`, `perform_enqueued_jobs`, `assert_enqueued_with`; a request test for every action, also with the wrong user.
