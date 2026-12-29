---
title: FastAPI, with Pydantic 2 and SQLAlchemy 2
about: async and def in the right place, models that let through only what they should, one database session per request.
language: python
uses: fastapi, pydantic, pydantic-settings, pydantic_settings, sqlalchemy, SQLAlchemy, sqlmodel, starlette, uvicorn, alembic, alembic.ini, asyncpg, aiosqlite, python-multipart
checked: 2026-12
versions: FastAPI 0.170 (Python 3.11+, only Pydantic 2), Pydantic 2.14, SQLAlchemy 2.1. FastAPI is still at 0.x: a middle number can break things, so pin it and read the notes between two versions.
---
The types written in the signature are what checks the input, documents the API and shapes the answer. Most faults are a wrong word
in that signature, a blocking call inside `async def`, or a database session that lives too long or is shared.

## async def or def
kind: concurrency
when: async def, await, requests, time.sleep, run_in_threadpool, to_thread, BackgroundTasks, httpx, asyncio.gather, asyncio.create_task
- `async def` runs on the event loop: one blocking call in it (`requests`, `time.sleep`, a synchronous driver, a large file) stops all the requests of the process.
- `def` runs in a pool of threads, 40 by default for the whole process. It is the right choice with synchronous libraries. Do not change `def` to `async def` “for speed” without changing the library as well.
- The same holds for dependencies: a small dependency that only reads a header is better `async def`, it saves a thread.
- Inside `async def`, one synchronous call goes through `await run_in_threadpool(fn, arg)`.
- `BackgroundTasks` run in the same process after the answer: they are lost at a restart and nobody tries again. Good for a line of log, not for a payment or a mail that must arrive: use a queue.
- Work for the processor goes to other processes: in a thread it still takes time from the event loop.
- Clients (`httpx.AsyncClient`) and pools are created once in `lifespan` and closed there, not in each request.

## Models: what comes in and what goes out
kind: types
when: BaseModel, response_model, Field, model_validate, model_dump, ConfigDict, field_validator, model_validator, Optional, exclude_unset, from_attributes, EmailStr, SecretStr
- Three models, not one: `UserCreate` (what the client may write), `UserUpdate` (all optional), `UserRead` (what the client may see). The class of the table is never the body of a request.
- Always declare what goes out: `-> UserRead` or `response_model=UserRead`. Fields outside of it are removed, so a password hash does not leave.
- `x: int | None` without a default is required in Pydantic 2: it only means that null is accepted. Optional is `x: int | None = None`.
- By default unknown fields are ignored in silence. `model_config = ConfigDict(extra="forbid")` makes a misspelled field a 422.
- By default values are converted: `"5"`, `5.0` and `True` all pass as `int`. Where it matters: `Field(strict=True)` or `StrictInt`.
- A default is not checked against its type, unless `validate_default=True`.
- PATCH: `changes = body.model_dump(exclude_unset=True)`. Without it the absent fields overwrite the data with `None`.
- Limits belong to the type: `Annotated[str, Field(min_length=1, max_length=200)]`, `Annotated[int, Query(ge=1, le=100)]`, and a maximum for lists too.
- `@field_validator` needs `@classmethod` and must return the value; `@model_validator(mode="after")` is a method that returns `self`. They raise `ValueError`, not `HTTPException`.
- Money in `Decimal`, dates as `AwareDatetime`, which refuses those without a time zone.

## Dependencies and routes
kind: web
when: Depends, APIRouter, HTTPException, yield, lifespan, @app.get, @router, dependency_overrides, on_event, StreamingResponse, exception_handler
- Write `Annotated[Session, Depends(get_session)]` and give it a name: `SessionDep = Annotated[...]`.
- A dependency with `yield` closes after the answer has been sent, and after the background tasks (0.118+; from 0.106 to 0.117 before the answer). To close before the answer: `Depends(get_session, scope="function")` (0.121+).
- So an error at `commit()` after the `yield` comes too late: the client already got 200. Commit in the route or in the service, not in the closing part.
- In a dependency with `yield`: `try/finally`, and if you catch an exception raise it again.
- Within one request the same dependency runs once and its value is reused. `use_cache=False` for the rare case where it must not.
- Fixed paths before those with parameters: `/items/me` after `/items/{id}` answers 422 or takes the wrong route.
- `lifespan` in place of `@app.on_event`. With more than one worker it runs once in each: migrations and scheduled jobs do not belong there.
- Errors: `raise HTTPException(404, ...)` near the edge; services raise errors of their own, translated by one `@app.exception_handler`.

## SQLAlchemy 2: session and queries
kind: data
when: sqlalchemy, Session, AsyncSession, select(, sessionmaker, async_sessionmaker, selectinload, joinedload, mapped_column, Mapped, relationship, create_engine, expire_on_commit, MissingGreenlet, lazy
- One engine for the process, one session for each request or job. `with Session(engine) as s, s.begin():` commits at the end and rolls back on error.
- A session is not safe in two threads or two tasks: no `asyncio.gather` over the same `AsyncSession`.
- `select(User).where(...)` with `s.scalars(stmt).all()`. `Query` is the old style. `scalar_one()` raises if there is not exactly one, `scalar_one_or_none()` if there are more.
- With `AsyncSession` reading a relation that was not loaded fails (`MissingGreenlet`). Load it in the query: `selectinload(User.orders)` for collections, `joinedload(Order.user)` for a single object.
- `joinedload` on a collection needs `.unique()` on the result, and with `limit` prefer `selectinload`.
- `async_sessionmaker(engine, expire_on_commit=False)`: otherwise every attribute read after `commit()` asks the database again, and in async it fails.
- `lazy="raise"` on relations finds queries hidden in loops while testing.
- Typed models: `name: Mapped[str]` is NOT NULL, `Mapped[str | None]` is not.
- Pool: `pool_pre_ping=True` where connections can fall, and workers × (`pool_size` + `max_overflow`) below the limit of the database. The defaults are 5 and 10.
- Alembic: read what `--autogenerate` writes, it takes a renamed column for one removed and one added.

## Security
kind: security
when: OAuth2PasswordBearer, HTTPBearer, APIKeyHeader, CORSMiddleware, jwt, UploadFile, allow_origins, text(, f"SELECT, docs_url, BaseSettings, passlib, SECRET_KEY
- `OAuth2PasswordBearer` only takes the token out of the header: it verifies nothing. The dependency must check signature, algorithm (`algorithms=["HS256"]`), expiry and that the user still exists.
- Protect the router, `APIRouter(dependencies=[Depends(current_user)])`, not each route: one is always forgotten.
- Whose object it is goes in the query, `where(Order.id == id, Order.user_id == user.id)`, and the answer is 404.
- `text(f"... {name}")` is injectable; `text("... :name")` with parameters is not. In 2.1 with Python 3.14, `tstring(t"... {name}")` makes parameters by itself.
- `allow_origins=["*"]` together with `allow_credentials=True` lets every site use the session of the user: write the list.
- `UploadFile`: `await file.read()` without a limit fills the memory. Read in blocks and stop at a maximum. `filename` and `content_type` are chosen by the client.
- Secrets in `BaseSettings`, without a default, as `SecretStr`: then a missing one stops the start and it does not appear in the log.
- `/docs` and `/openapi.json` are public unless you pass `docs_url=None` and `openapi_url=None`.

## Tests
kind: testing
when: TestClient, AsyncClient, ASGITransport, dependency_overrides, pytest, anyio, pytest-asyncio
- `with TestClient(app) as client:`, with the `with`: without it `lifespan` does not run.
- For async tests: `httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://test")`. This does not run `lifespan`.
- Replace with `app.dependency_overrides[get_session] = ...`, and empty it at the end of the test.
- `TestClient` raises the exceptions of the server in the test. To see the 500 as a client: `TestClient(app, raise_server_exceptions=False)`.
- One test for each protected route without a token (401) and with the token of another user (404).

## Old forms and changes
kind: versions
when: .dict(), parse_obj, @validator, orm_mode, class Config, declarative_base, session.query, regex=, postgresql://, pydantic.v1, upgrade
- Pydantic 1 to 2: `.dict()` is `model_dump()`, `.json()` is `model_dump_json()`, `parse_obj` is `model_validate`, `@validator` is `@field_validator`, `class Config` is `model_config`, `orm_mode` is `from_attributes`, `regex=` is `pattern=`, `BaseSettings` is in `pydantic-settings`.
- FastAPI 0.132: JSON without the right `Content-Type` is refused (`strict_content_type=False` to accept it). 0.137: `router.routes` is a tree, code that goes through it breaks. 0.149: empty fields of a form count as missing.
- SQLAlchemy 2.1: `postgresql://` now means psycopg 3; write `postgresql+psycopg2://` to stay on the old driver. `greenlet` is installed only with `sqlalchemy[asyncio]`. The session flushes before every statement, `text()` included.
