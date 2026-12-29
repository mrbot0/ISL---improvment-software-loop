---
title: Python
about: Writing Python that is typed, closes what it opens and does not block its own event loop.
language: python
checked: 2026-12
versions: 3.15 is the newest (October 2026); 3.10 has just left support. Read requires-python before using anything marked with a later version.
---
Python is dynamically typed and runs one thread of bytecode at a time in its usual build. Most faults of a Python program are
therefore found late: a wrong type, a shared default, an exception swallowed. The rules below are aimed at those.

## How modern Python is written
kind: idiom
- One style in the whole project: if `pyproject.toml` configures ruff, black or isort, follow it to the letter and add no second tool.
- Paths with `pathlib.Path`, not string joins. Text files always with `encoding="utf-8"`: only from 3.15 is that the default everywhere, before it was the one of the machine.
- Keep data in a `@dataclass(slots=True, frozen=True)` (slots: 3.10+), or in a pydantic model where it comes from outside. A dict passed through five functions is a class nobody wrote.
- `enum.StrEnum` (3.11+) for closed lists of words. `match` (3.10+) to take apart shapes, not to replace a two-way `if`.
- Comprehensions for building, loops for doing. No comprehension only for its side effects, none with more than two `for`.
- `itertools.batched` (3.12+), `zip(a, b, strict=True)` (3.10+) when the two must have the same length: without it the longer one is cut in silence.
- Module level does nothing but define: no connections, no reading of files, no work. What runs goes under `if __name__ == "__main__":` or in an entry point.
- Leave public names listed in `__all__` as they are; a leading underscore means that others may not count on it.

## Types that help
kind: types
when: typing, Optional, Any, Protocol, TypedDict, TypeVar, Generic, mypy, pyright, cast, overload
- Annotate every function others call, the return included. `list[int]`, `dict[str, X]`, `X | None` (3.10+), not `List`, `Optional` in new code.
- `X | None` says that the caller must check. Do it once, at the edge, and pass on the plain type.
- `Any` switches the checker off for all it touches. For “some object” use `object` and narrow it with `isinstance`.
- Accept wide, return narrow: parameters `Iterable`, `Mapping`, `Sequence`; results `list`, `dict`.
- `Protocol` for “anything with this method”; an abstract class only when code is shared.
- Generics: `def first[T](xs: Sequence[T]) -> T` from 3.12; with an older minimum version, `TypeVar`.
- `Self` (3.11+), `@override` (3.12+), `TypedDict` with `NotRequired` (3.11+) for JSON you do not own, `Literal` for a few fixed words, `assert_never` in the last branch of a `match` so that a new case is noticed by the checker.
- Annotations are evaluated lazily from 3.14. Before, a name defined further down needs `from __future__ import annotations`; careful with libraries that read annotations while the program runs.
- `cast()` and `# type: ignore` are promises to be explained: write the code of the error, `# type: ignore[arg-type]`, and why.

## Exceptions
kind: errors
when: try, except, raise, finally, Exception, traceback, logging.exception, suppress, ExceptionGroup
- Catch the narrowest class, around the fewest lines. `except Exception` belongs in one place: the outer edge of a request, a job or a thread, where it logs and answers.
- Never a bare `except:`: it also catches `KeyboardInterrupt`, `SystemExit` and `asyncio.CancelledError`.
- Translate at the border of a layer and keep the cause: `raise OrderNotFound(id) from err`. `from None` only when the cause would mislead.
- `logger.exception("…")` inside the `except` keeps the traceback. `logger.error(str(e))` loses it: a `KeyError('id')` becomes the word `'id'`.
- Log it or raise it, not both: twice in the log looks like two faults.
- Do not `return`, `break` or `continue` in a `finally`: it swallows the exception under way (3.14 warns about it).
- `assert` disappears with `python -O`: it is for what cannot happen, never to check input or permissions.
- Your own exceptions derive from one base class of the package, so that a caller can catch “anything of this library”.
- `except*` and `ExceptionGroup` (3.11+) are for groups of tasks: a plain `except ValueError` does not catch a group that has one inside.

## asyncio
kind: concurrency
when: async, await, asyncio, aiohttp, create_task, gather, TaskGroup, run_in_executor, to_thread, Semaphore
- One blocking call stops every request of the process: `time.sleep`, `requests`, a synchronous database driver, a large `json.loads`, reading a big file. Use an async library, or `await asyncio.to_thread(fn, …)` (3.9+).
- Prefer `async with asyncio.TaskGroup() as tg:` (3.11+) to `gather`: if one fails the others are cancelled and waited for. With `gather`, those left go on running unseen.
- Keep a reference to what `create_task` returns: the loop holds only a weak one, and a task can disappear half way. An exception in a task nobody awaits is only a line in the log.
- Always a time limit: `async with asyncio.timeout(5):` (3.11+), or the one of the client.
- `CancelledError` is not an `Exception`. After cleaning up in a `finally`, let it go on; swallowing it makes a shutdown hang.
- Limit how many run at once with a `Semaphore`: ten thousand requests started together exhaust sockets and the patience of the other side.
- One HTTP session and one connection pool for the life of the application, not one for each call.
- Between two `await` another task may have changed the shared state: read, check and write without an `await` in the middle, or under an `asyncio.Lock`.

## Threads and processes
kind: concurrency
when: threading, Thread, multiprocessing, ThreadPoolExecutor, ProcessPoolExecutor, concurrent.futures, Lock, Queue, GIL
- Threads for waiting (network, disk), processes for computing. In the usual build two threads never run bytecode together; the free-threaded build (supported from 3.14) does, and then every unprotected shared object is a race.
- The lock of the interpreter does not make your code safe: `counter += 1` and “if not in dict, then add” are several steps. Use `threading.Lock`, or pass work through `queue.Queue`.
- `ThreadPoolExecutor` in a `with`. Read `future.result()`, otherwise the exception of the job is lost.
- From 3.14 processes start with `forkserver` on Linux, and with `spawn` on macOS and Windows: what is sent must be picklable, and the main module must be protected by `if __name__ == "__main__":`.
- Never fork a process that has threads or open connections: the child inherits locks that nobody will release. Open connections after the start.
- `contextvars` for what belongs to one request; `threading.local` is shared among all the coroutines of the same thread.

## Speed and memory
kind: performance
when: for, sorted, append, join, pandas, numpy, lru_cache, cache, generator, profile
- Measure first: `cProfile` for functions, `py-spy` for a program in production, `timeit` for a line, `tracemalloc` for memory.
- `x in some_list` inside a loop is quadratic: make a `set` once. The same for `list.pop(0)`: `collections.deque`.
- Build strings with `"".join(parts)`. Read large files line by line, large results by pages: a generator keeps one element in memory, a list all of them.
- `functools.lru_cache` on a method keeps every instance alive, and without `maxsize` it never ends growing. Never on something that depends on the user or on time.
- In pandas and numpy work on whole columns: `apply(axis=1)` and `iterrows` are Python loops. Read only the columns that are needed, with their types.
- Start-up time is imports: `python -X importtime`. Move a heavy, rarely used import inside the function, or mark it `lazy import x` (3.15+).
- One query for a list and not one for each element: the commonest slowness of a web application is not Python.

## Files, connections and other things to give back
kind: resources
when: open(, connect, cursor, Session, tempfile, with, close, subprocess, yield, contextmanager
- Whatever has a `close()` goes in a `with`, also when an exception passes: files, sockets, database sessions, `ZipFile`, `Popen`.
- For your own: `@contextlib.contextmanager` with the `yield` inside a `try/finally`. Without the `finally`, an error in the body skips the cleaning.
- Write a file that others read through a temporary one in the same folder and `os.replace`: nobody ever sees half of it.
- `tempfile.TemporaryDirectory()` and `NamedTemporaryFile`, never a fixed name under `/tmp` and never `mktemp`.
- `subprocess.run([...], check=True, timeout=30, capture_output=True, text=True)`: without `check` a failure passes unnoticed, without `timeout` it can wait forever.
- A session of a database lives as long as a request or a job, and is rolled back on errors. A global session is shared by everybody, transactions included.

## Dates, money and text
kind: data
when: datetime, now(), utcnow, timezone, zoneinfo, Decimal, float, round, encode, decode, json, csv, strptime
- Dates with a time zone, always: `datetime.now(timezone.utc)`. `utcnow()` gives one without a zone and is deprecated since 3.12. Comparing one with and one without raises.
- Store UTC, show with `zoneinfo.ZoneInfo("Europe/Rome")` (3.9+). “Tomorrow at the same time” is done in the local zone: adding 24 hours is wrong twice a year.
- Money in `Decimal` made from a string, or in whole cents. `Decimal(0.1)` carries the error of the float with it; `round()` rounds halves to the even number.
- `time.monotonic()` to measure how long something took; `time.time()` can go back.
- `bytes` and `str` are converted at the edge, with a declared encoding. `errors="ignore"` loses data in silence.
- `json.dumps` accepts `NaN`, which is not JSON: `allow_nan=False` for what others will read. `Decimal` and `datetime` need an explicit conversion.
- Files for `csv` are opened with `newline=""`.

## Tests
kind: testing
when: pytest, unittest, mock, patch, fixture, assert, parametrize, conftest, hypothesis
- `pytest`, with plain `assert`. The name says the behaviour: `test_refund_of_a_cancelled_order_is_refused`.
- `@pytest.mark.parametrize` for the table of cases: empty, one, many, at the limit, wrong. `hypothesis` for what must hold for any input.
- `with pytest.raises(OrderNotFound, match="42"):` with only the line that must raise inside.
- `patch` replaces the name where it is used, not where it is defined: `patch("shop.orders.send_mail")`. Use `autospec=True`, otherwise the fake accepts calls the real one would refuse.
- Mock the edges (network, clock, randomness), not your own functions: a test that repeats the implementation breaks at every change and finds nothing.
- `tmp_path`, `monkeypatch`, `capsys` instead of files, variables and output handled by hand.
- Time: pass a clock, or `freezegun`/`time-machine`. A `sleep` in a test is a test that will fail one day.
- Coroutines need `pytest-asyncio` or `anyio`: without it the test may pass without ever having run.

## Security in Python
kind: security
when: pickle, yaml, eval(, exec(, subprocess, shell=True, os.system, jinja2, requests, verify=False, md5, random, tarfile, xml, lxml, secrets, hashlib, f"SELECT
- `pickle`, `shelve`, `joblib`, `torch.load` without `weights_only=True`, `yaml.load` without a safe loader run code found in the file. For data from outside: JSON, `yaml.safe_load`.
- `eval` and `exec` on anything that comes from outside cannot be made safe by filtering. `ast.literal_eval` reads literals only.
- `subprocess` with a list and without `shell=True`. If a value could start with `-`, put `--` before it.
- SQL with parameters of the driver (`%s`, `?`, `:name`), never f-strings. The name of a column cannot be a parameter: choose it from a fixed list.
- `secrets.token_urlsafe()` for tokens; `random` can be predicted. `hmac.compare_digest` to compare them. Passwords with argon2 or bcrypt, never a plain hash.
- `tarfile.extractall(filter="data")` (3.12+, and the default from 3.14): without it a file can be written outside the folder. The same check by hand on names from a zip.
- XML from outside through `defusedxml`. Jinja2 with `autoescape=True`, and never `render_template_string` on a text of the user.
- `requests` has no time limit unless you give it one, and `verify=False` accepts anybody. An address given by a user has to be checked against internal networks, after every redirect too.

## Packages and checks
kind: tooling
when: pyproject, requirements, pip, poetry, uv, setup.py, venv, tox, nox, ruff, pre-commit
- One file says what is needed: `pyproject.toml`, with `requires-python`. The exact versions are in the lock file (`uv.lock`, `poetry.lock`, `pylock.toml`): commit it, and install from it in CI.
- Use the tool the project already uses, found from its lock file. Two lock files are two truths.
- A library declares ranges, an application pins. No upper limit on `requires-python` in a library.
- Do not name a module like one of the standard library (`email.py`, `random.py`, `types.py`): it takes its place.
- Order of the checks: `ruff check`, `ruff format --check`, `mypy` or `pyright`, `pytest`. Run those the project configures, with its configuration.
- The `src/` layout makes the tests use the installed package and not the folder where they happen to run.

## Where people go wrong
kind: pitfalls
- A default that can change is made once: `def f(items=[])` shares the list among all calls. Use `None` and build it inside.
- Functions made in a loop see the last value of the variable: `lambda i=i: …`.
- `is` compares identity: only for `None`, `True`, `False` and sentinels. `if x:` is false also for `0`, `""` and an empty list: when absence is meant, `if x is None`.
- Changing a list or a dict while going through it skips elements or raises. Go through a copy.
- `[[0] * 3] * 3` is three times the same row. `copy.copy` copies the outside only.
- An object used as a key needs `__hash__` that agrees with `__eq__`; a dataclass with `eq` and without `frozen` cannot be a key.
- `except (A, B):` with the parentheses: without them, before 3.14, it is a syntax error, and in very old code it meant something else.
- Two modules that import each other: move what is shared to a third one, not the import inside a function.
- `datetime.fromisoformat` accepts `Z` only from 3.11. `str.removeprefix` (3.9+) instead of `lstrip("abc")`, which removes any of those letters.
- A generator can be read once: the second loop finds nothing and says nothing.

## What changed between versions
kind: versions
when: requires-python, python_requires, deprecated, DeprecationWarning, distutils, imp, pkg_resources, asyncio.get_event_loop, upgrade
- 3.12: `distutils` and `imp` are gone, `utcnow` is deprecated, a wrong escape such as `"\d"` warns: use `r"\d"`.
- 3.13: the old modules `cgi`, `crypt`, `telnetlib`, `pipes`, `imghdr` and others are gone; the docstrings lose their indentation; `copy.replace()`.
- 3.14: annotations are evaluated lazily; `t"…"` makes a template that is not yet a string; `asyncio.get_event_loop()` raises when no loop is running: `asyncio.run()` is the entry; compression with zstd; `finally` with a `return` warns.
- 3.15: UTF-8 is the default for text files; `lazy import`; `frozendict` and `sentinel` built in; the profilers move to `profiling`, and the old `profile` is on its way out.
- To upgrade: run the tests with `-W error::DeprecationWarning` on the version of today, repair, then change version. Check first that the libraries with compiled parts have a package for the new one.
