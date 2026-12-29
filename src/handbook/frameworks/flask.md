---
title: Flask
about: The factory, the contexts, sessions that are signed and not secret, and all that Flask leaves to you.
language: python
uses: flask, Flask, werkzeug, jinja2, flask-sqlalchemy, flask_sqlalchemy, flask-login, flask_login, flask-wtf, flask_wtf, flask-migrate, flask_migrate, flask-cors, flask_cors, flask-limiter, flask_limiter, gunicorn
checked: 2026-12
versions: Flask 3.1 and Werkzeug 3.1 are the newest (Python 3.9+). Extensions follow versions of their own: Flask-SQLAlchemy 3.1 works with SQLAlchemy 2.
---
Flask gives routes, templates and a signed cookie. Validation, protection from CSRF, limits, identity and the closing of the
database are choices of the project: what nobody chose is simply not there. Look for what is missing, not only for what is wrong.

## Shape of the application
kind: idiom
when: Flask(__name__), create_app, Blueprint, register_blueprint, init_app, app.config, from_object, from_prefixed_env, app.run, @app.cli
- A function `create_app(config=None)` builds the application, reads the configuration, connects the extensions with `init_app(app)` and registers the blueprints. Extensions live in a module of their own (`db = SQLAlchemy()`), without the application.
- An `app` made at the top of a module, imported by the models that it imports, is the usual circular import. The factory removes it.
- Routes, `before_request` and error handlers are registered before the first request: later Flask raises an `AssertionError`.
- `app.run()` and `flask run` are for development only. In production a WSGI server: `gunicorn "shop:create_app()" --workers 4 --timeout 30`.
- `debug=True` opens a console that runs Python from the browser: never where others can reach it. It is chosen with `flask run --debug`, not in the code.
- Configuration from the environment: `app.config.from_prefixed_env()` reads `FLASK_...`. A secret that is missing must stop the start: no default such as `"dev"` in the production path.
- A view reads the input, calls a function that knows nothing about Flask, and builds the answer. A service that reads `request` cannot be used by a job or tested alone.

## Contexts: request, g, current_app
kind: pitfalls
when: current_app, request, session, app_context, Working outside of application context, threading, Thread, celery, stream_with_context, copy_current_request_context, teardown_appcontext
- `request`, `session`, `g` and `current_app` exist only while a request (or `with app.app_context():`) is under way. “Working outside of application context” means that the code runs at import time, in a thread or in a job.
- A thread or a job does not get the context. Pass it values, not `request`; for the application, `current_app._get_current_object()` and `with app.app_context():` inside.
- `g` lasts one request: it is not a cache and not a place for data between requests. Module variables are shared among threads and are different in each process.
- Each request opened with `get_db()` stored in `g` is closed in `@app.teardown_appcontext`, which also runs after an exception. Not in `after_request`.
- A generator given as an answer runs after the view has ended: wrap it in `stream_with_context(...)`.
- `async def` views need `flask[async]`. Each one gets an event loop of its own and still occupies a worker: tasks started with `asyncio.create_task` are cancelled when the view ends. For an application that is all async use Quart or an ASGI framework.

## Input and errors
kind: web
when: request.json, get_json, request.args, request.form, request.files, abort, errorhandler, jsonify, HTTPException, marshmallow, pydantic, webargs
- `request.json` answers 415 if the `Content-Type` is not JSON and 400 if the text is broken. It may be a list, a number or `None`: check that it is an object before `data["x"]`.
- `request.args.get("page", 1, type=int)` gives the default also when the value is wrong. Then put limits: `min(max(page, 1), 1000)`.
- `request.form["name"]` with the field missing answers 400 by itself; with `request.args["name"]` it is the same. `.get()` returns `None` and moves the fault further on.
- Validate with a schema (pydantic, marshmallow) and use only its result. Do not do `User(**request.json)`: the client would choose the role.
- One `@app.errorhandler(HTTPException)` that gives JSON for an API, and one for `Exception` that logs and answers 500 without details. If the one for `Exception` is alone it also receives the HTTP errors, and every 404 becomes 500: let them through.
- A dict or a list returned by a view becomes JSON; for the status, `return {"error": "..."}, 409`.
- `MAX_CONTENT_LENGTH` is not set by default: any size is accepted. Set it for the application, and since 3.1 also for one request with `request.max_content_length`.

## Database with Flask-SQLAlchemy
kind: data
when: db.session, SQLAlchemy(app, db.Model, flask_sqlalchemy, .query.filter, paginate, db.create_all, flask db, migrate, commit()
- `db.session` belongs to the application context and is closed by itself at the end. Outside of a request (command, job) open a context for each unit of work.
- `db.session.scalars(db.select(User).where(User.active)).all()`. `User.query` still works and is the old style: follow the one the project uses.
- After an error the session must be rolled back: `except IntegrityError: db.session.rollback()`. Without it the following queries of the same request fail too.
- `commit()` once, in the view or in the service that owns the operation, not in every small function: half an operation would remain.
- Lists: `selectinload` for the relations that the template reads, and `db.paginate(stmt, per_page=50, max_per_page=100)`.
- `db.create_all()` does not change tables that exist. Changes go through Flask-Migrate: `flask db migrate`, read the file, `flask db upgrade`, run once at release and not at the start of each worker.

## Security
kind: security
when: SECRET_KEY, session, render_template_string, Markup, |safe, CSRFProtect, CORS(, send_file, send_from_directory, secure_filename, login_required, ProxyFix, set_cookie, redirect(, url_for, SESSION_COOKIE_SECURE
- The session is a signed cookie, not an encrypted one: the client reads all of it. Keep an id there, not data. Who has the `SECRET_KEY` writes any session. `SECRET_KEY_FALLBACKS` (3.1+) lets you change it.
- Sessions in the cookie cannot be withdrawn: to sign out everywhere keep a version of the user in it and compare, or use sessions on the server.
- Off by default: `SESSION_COOKIE_SECURE=True`, `SESSION_COOKIE_SAMESITE="Lax"`. Set both.
- There is no protection from CSRF: `CSRFProtect(app)` of Flask-WTF, for every form and every call authenticated by a cookie.
- `render_template_string(text_of_user)` runs code on the server. Give the text as a variable: `render_template("x.html", name=name)`.
- Jinja escapes only in templates that end in `.html`, `.htm`, `.xml`, `.xhtml`, `.svg`. Attributes always in quotes; `|safe` and `Markup(...)` never on text of users, `Markup("<b>{}</b>").format(name)` escapes the value.
- `send_from_directory(folder, name)` for files chosen by the client; `send_file` with a joined path lets them out of the folder.
- `ProxyFix(app.wsgi_app, x_for=1, x_proto=1)` only behind a proxy, with the right number: otherwise the client chooses its address.
- `redirect(request.args["next"])`: accept only paths of the site.
- `@login_required` stands below `@app.route`. Above it, Flask registers the function without the check.

## Tests
kind: testing
when: test_client, app.testing, TESTING, test_request_context, pytest, session_transaction, test_cli_runner
- `app = create_app({"TESTING": True, ...})` in a fixture, `client = app.test_client()`. With `TESTING` exceptions of the views reach the test; to check the 500, `PROPAGATE_EXCEPTIONS=False`.
- `with client.session_transaction() as s: s["user_id"] = 1` to prepare a session.
- `with app.test_request_context("/x?y=1"):` for functions that read `request`.
- If CSRF is switched off in the tests (`WTF_CSRF_ENABLED=False`), have at least one test with it on.
- Go through `app.url_map.iter_rules()` and check that every route, except a short list, answers 401 or 302 without a user: it finds the forgotten `@login_required`.
