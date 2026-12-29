---
title: Django and Django REST framework
about: Queries that multiply, migrations that lock, permissions left open, and what changed up to Django 6.1.
language: python
uses: django, Django, djangorestframework, rest_framework, manage.py, django-environ, django-filter, drf-spectacular, django.db, django-ninja, pytest-django
checked: 2026-12
versions: 6.1 is the newest (August 2026, Python 3.12+), 5.2 is the LTS until April 2028, 4.2 has left support (April 2026). After 6.1 the versions take the year: the next is 2028. DRF is at 3.18.
---
Django does a lot without being asked: it runs a query when an attribute is read, skips validation when an object is saved, sends
signals in some calls and not in others. Its faults come from not knowing which of these is happening.

## Queries: one for the list, not one for each row
kind: performance
when: objects.filter, objects.all, select_related, prefetch_related, QuerySet, annotate, Prefetch, only(, defer(, iterator, exists(, count(, SerializerMethodField, fetch_mode, bulk_create
- Reading `book.author.name` in a loop, a template or a serializer runs one query for each book. `select_related("author")` for a foreign key (a join), `prefetch_related("tags")` for many-to-many and reverse relations (a second query).
- A prefetch is used only by `.all()`: `book.tags.filter(...)` inside the loop goes back to the database. Filter in the prefetch: `Prefetch("tags", queryset=Tag.objects.filter(active=True), to_attr="active_tags")`.
- Serializers with nested serializers or `SerializerMethodField` are the usual place of the fault. The cure is in `get_queryset()` of the view.
- 6.1: `Book.objects.fetch_mode(models.FETCH_PEERS)` loads a missing relation for all the rows together; `FETCH_RAISE` raises instead of running a hidden query, good in tests.
- `exists()` instead of `if queryset:`, `count()` instead of `len()`, unless the rows are needed right after: then evaluate once and reuse the list.
- `iterator(chunk_size=2000)` for millions of rows. With `prefetch_related` it needs `chunk_size`.
- `bulk_create`, `bulk_update`, `queryset.update()` and `queryset.delete()` for many rows. The first three do not call `save()` and send no signals; `auto_now` is not updated by `update()`.
- Two `Count` or `Sum` over two different relations in one `annotate` multiply each other: use `Count("x", distinct=True)` or a `Subquery`.

## Transactions and races
kind: concurrency
when: transaction.atomic, select_for_update, F(, get_or_create, update_or_create, on_commit, ATOMIC_REQUESTS, IntegrityError, .save(), delay(, enqueue, stock, balance
- `obj.stock -= 1; obj.save()` loses updates when two requests meet. Do it in the database: `Item.objects.filter(pk=pk, stock__gte=1).update(stock=F("stock") - 1)` and look at the number of rows returned.
- Read, decide, write: `select_for_update()` inside `transaction.atomic()`. Outside of a transaction it raises. Lock rows always in the same order.
- `save()` writes all the columns, so it puts back old values of columns changed by others. Use `save(update_fields=["state"])`.
- `get_or_create` is safe from duplicates only if a unique constraint exists on those fields. Declare `UniqueConstraint`: a check in `clean()` or in a serializer is not enough.
- After an `IntegrityError` the transaction is broken: every later query raises `TransactionManagementError`. Put the attempt in its own inner `atomic()` block and catch outside of it.
- Do not catch exceptions inside `atomic()` and go on: the block then commits half of the work.
- Mails, messages and Celery tasks go in `transaction.on_commit(lambda: task.delay(obj.pk))`. Started earlier, the worker looks for a row that is not there yet. Pass the id, not the object.

## Models and migrations
kind: data
when: makemigrations, migrations, RunPython, AddField, RemoveField, AlterField, AddIndex, null=True, on_delete, unique_together, Meta, GeneratedField, ForeignKey, db_default, atomic = False
- `save()` does not validate: `full_clean()` is called by forms and the admin only. Rules that must hold go in `Meta.constraints` (`CheckConstraint`, `UniqueConstraint`).
- `CharField` and `TextField` without `null=True`: there would be two ways to be empty. Dates and foreign keys with `null=True, blank=True`.
- Zero downtime: the old code runs while the new schema is there. Adding: first a column with `null=True` or `db_default` (5.0+), then the code, then the filling, then the constraint. Removing: first the code that no longer reads the column, in the next release the column.
- A default in Python is not kept in the database: old code that inserts without the new NOT NULL column fails. `db_default` avoids it.
- Indexes on large tables in PostgreSQL: `AddIndexConcurrently` from `django.contrib.postgres.operations`, in a migration with `atomic = False`.
- Data migrations: `apps.get_model("shop", "Order")`, never an import of the model; in blocks; with a reverse function, or `RunPython.noop`; apart from schema changes.
- A migration already applied elsewhere is not edited: write a new one. In CI: `makemigrations --check` fails when one is missing.
- `on_delete=CASCADE` is done in Python and loads the objects; `DB_CASCADE` (6.1) is done by the database and sends no signals. For money and history use `PROTECT`.
- `AUTH_USER_MODEL` is decided before the first migration. In code use `settings.AUTH_USER_MODEL` and `get_user_model()`.

## Django REST framework
kind: web
when: rest_framework, APIView, ViewSet, ModelViewSet, Serializer, ModelSerializer, permission_classes, get_queryset, perform_create, @api_view, DefaultRouter, pagination, throttle, SimpleJWT
- Out of the box everything is open: `DEFAULT_PERMISSION_CLASSES` is `AllowAny`. Set `IsAuthenticated` in the settings, and open single views on purpose.
- Start from the owner: `get_queryset()` returns `Order.objects.filter(customer=self.request.user)`. Then the order of somebody else is a 404. `has_object_permission` is called only by `get_object()`: not on lists, not on creation.
- `fields = "__all__"` publishes the column added next year. List the fields, and mark with `read_only_fields` owner, role, state, price.
- A field unknown to the serializer is dropped in silence; the owner is set in `perform_create`: `serializer.save(owner=self.request.user)`.
- A foreign key accepted from the client must be limited too: `PrimaryKeyRelatedField(queryset=...)` with the objects of that user, otherwise one links an object to the account of others.
- There is no pagination and no throttling until you set `DEFAULT_PAGINATION_CLASS` with `PAGE_SIZE`, and `DEFAULT_THROTTLE_CLASSES` with rates. The counters live in the cache: with the local memory cache each process counts for itself.
- With PATCH the validators get only the fields that were sent: in `validate()` read `attrs.get("start", getattr(self.instance, "start", None))`.

## Security and settings
kind: security
when: SECRET_KEY, DEBUG, ALLOWED_HOSTS, mark_safe, csrf_exempt, |safe, raw(, extra(, RawSQL, cursor.execute, CSRF_TRUSTED_ORIGINS, SECURE_SSL_REDIRECT, format_html, FileField, login_required, SECURE_PROXY_SSL_HEADER
- Run `python manage.py check --deploy` with the production settings: it finds `DEBUG` left on, and what is off by default: cookies with `secure`, HSTS, redirect to HTTPS.
- `SECRET_KEY` signs sessions, tokens for new passwords and signed cookies: from the environment, with no default in the code. To change it use `SECRET_KEY_FALLBACKS` (4.1+).
- `SECURE_PROXY_SSL_HEADER` only if the proxy removes that header from what the client sends.
- `mark_safe` and `|safe` on text of users is XSS. Build HTML with `format_html("<b>{}</b>", name)`. Data for a script: `{{ data|json_script:"id" }}`.
- `raw()`, `RawSQL`, `cursor.execute` with parameters. Keys coming from the client never go into `filter(**request.GET.dict())` or `order_by()`: they choose the relation to look into, passwords included.
- `@csrf_exempt` only for calls with a signature or token of their own.
- From 5.1 `LoginRequiredMiddleware` closes all views; `@login_not_required` opens one. Before, `login_required` has to be on each.
- Files of users: check type and size, a name made by you, served from another domain or as an attachment.
- CSP is built in from 6.0: `ContentSecurityPolicyMiddleware` with `SECURE_CSP`; start with `SECURE_CSP_REPORT_ONLY`.

## Tests
kind: testing
when: TestCase, APIClient, assertNumQueries, pytest.mark.django_db, setUpTestData, factory_boy, RequestFactory, captureOnCommitCallbacks, override_settings
- `with self.assertNumQueries(3):` on lists, with two rows and with ten: the number must not change.
- `TestCase` wraps each test in a transaction, so `on_commit` functions do not run: `with self.captureOnCommitCallbacks(execute=True):`. For real commits and locks use `TransactionTestCase`.
- `client.force_login(user)` or `APIClient().force_authenticate(user)`. For every view test also: no user, another user, a user without the right.
- Use in tests the same engine as in production: SQLite ignores the length of texts, `select_for_update` and many types.

## Between one version and the next
kind: versions
when: RemovedInDjango60Warning, RemovedInDjango61Warning, RemovedInDjango70Warning, RemovedInDjango2028Warning, EMAIL_BACKEND, MAILERS, USE_TZ, STATICFILES_STORAGE, DEFAULT_FILE_STORAGE, index_together, pytz, django.tasks, DEFAULT_AUTO_FIELD, upgrade
- 5.0: `USE_TZ` is true by default, `pytz` is gone (`zoneinfo`), `db_default`, `GeneratedField`. 5.1: `STATICFILES_STORAGE` and `DEFAULT_FILE_STORAGE` are gone (`STORAGES`), `index_together` too. 5.2: composite primary keys.
- 6.0: Python 3.12+; `DEFAULT_AUTO_FIELD` is `BigAutoField`, so a project that never set it gets new migrations; background tasks with `@task` from `django.tasks`: Django puts them in the queue, the worker is yours to provide.
- 6.1: fetch modes, `DB_CASCADE`, `MAILERS` in place of the `EMAIL_*` settings; `first()` after `order_by()` without arguments no longer orders by key; PostgreSQL 15+, MySQL 8.4+, MariaDB 10.11+.
- Go one version at a time: tests with `python -Wd manage.py test`, repair the warnings, then upgrade. From one LTS to the next is supported when no deprecation is left.
