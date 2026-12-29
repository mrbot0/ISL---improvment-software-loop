---
title: Lua
about: Writing Lua without accidental globals, with tables that have no holes, and scripts from outside kept in their box.
language: lua
checked: 2026-12
versions: 5.5 is the newest (December 2025), 5.4 gets no more repairs after 5.4.9. LuaJIT and OpenResty speak 5.1 with a few additions, Roblox speaks Luau. The host program decides: find it out first.
---
Lua lives inside other programs: a game, a server, an editor, a device. Which version and which libraries there are is decided by
the host, and code right for 5.4 may not even compile in LuaJIT. The other source of faults is that a wrong name is simply nil.

## How Lua is written
kind: idiom
- `local` in front of every variable and function: without it the name is global, for all modules. A function that calls itself: `local function f()`.
- A module is a table that is returned: `local M = {} … return M`. No `module()`, no writing in `_G`.
- `require` runs a file once and keeps the result in `package.loaded`: state inside a module is shared by all.
- `obj:method(x)` passes `obj` as `self`, `obj.method(x)` does not. Pass a method as a function with `function(...) return obj:method(...) end`.
- 5.4+: `local MAX <const> = 10`, `local f <close> = assert(io.open(p))`, which closes also on an error.

## Errors
kind: errors
when: pcall, xpcall, error(, assert(, io.open, debug.traceback, coroutine.resume, coroutine.wrap
- Two ways: functions of the library return `nil, message`; mistakes of the caller raise `error("…", 2)`, where 2 points to who called.
- `local f, err = io.open(path)`, then `if not f then return nil, err end`; or `assert(io.open(path))`.
- `pcall(f, a, b)` and not `pcall(f(a, b))`, which calls it outside the protection. For the trace `xpcall(f, debug.traceback, …)`: after a `pcall` the stack is lost.
- `coroutine.resume` returns `false, err` and raises nothing: look at it, or use `coroutine.wrap`, which raises.

## Tables, numbers and text
kind: data
when: ipairs, pairs, table.insert, table.remove, string.format, string.find, gsub, gmatch, table.concat, unpack
- Lists begin at 1 and have no holes. With a nil inside, `#t` may give any border, and `ipairs` stops at the first. Remove with `table.remove(t, i)`, going backwards in the loop.
- `pairs` has no order. While going through a table it is allowed to change or empty fields, not to add new ones.
- `..` in a loop copies everything each time: collect in a table and `table.concat(t, ",")`.
- From 5.3 there are integers and floats: `10 / 2` is `5.0`, `10 // 2` is `5`. In LuaJIT and 5.1 all numbers are floats: exact up to 2^53, no `//`, bits with the library `bit`.
- Patterns are not regular expressions: `%` escapes, there is no `|`, and `-` is the short repetition. Plain text: `s:find(x, 1, true)`. `gsub` returns two values: brackets around it when passed on.

## Security and scripts from outside
kind: security
when: load(, loadstring, dofile, os.execute, io.popen, setfenv, _ENV, sandbox, ngx, redis.call, math.random, string.dump, ffi
- Text from outside given to `load` runs. If scripts of users are the purpose: `load(src, name, "t", env)`, with `"t"` because bytecode made on purpose breaks the interpreter, and an `env` made of the few functions allowed, without `os`, `io`, `debug`, `package`, `load`, `ffi`, `string.dump`.
- An `env` does not limit time and memory: `debug.sethook` with a count (it does not stop code compiled by LuaJIT), a limited allocator in the host.
- `os.execute` and `io.popen` use a shell: no joined values.
- Redis: values in `KEYS` and `ARGV`, never joined to the text of the script. SQL with parameters, or `ngx.quote_sql_str`.
- `math.random` is not for tokens: `resty.random` with `strong` in OpenResty, otherwise the generator of the host.

## Speed, coroutines and OpenResty
kind: performance
when: coroutine, yield, ngx, cosocket, collectgarbage, LuaJIT, ffi, table.new, love.update, FFI
- A `local` is faster than a global or a field: keep in a `local` what is used in the inner loop. Do not create tables and functions at each frame or request.
- LuaJIT compiles hot loops, except those that use what it does not know (`pairs`, `string.gsub` with patterns, `..` in some versions): look with `-jv`.
- In OpenResty nothing that blocks (`io`, `os.execute`, LuaSocket): `ngx.socket`, `lua-resty-*`, with `set_timeouts` and `set_keepalive`.
- A variable at the top of a module is shared by all requests of the worker: what belongs to one goes in `ngx.ctx`.

## Tests and tools
kind: testing
when: busted, luaunit, describe, luacheck, stylua, luarocks, rockspec, .luacheckrc, assert.are, selene
- `luacheck .` first: globals written by mistake, unused variables, names covered by others. In `.luacheckrc` the globals of the host (`love`, `ngx`, `vim`).
- `busted` with `assert.are.same` for tables (`equal` compares the identity). `stylua --check .` if there is a `stylua.toml`.
- Run the tests with the interpreter of the host, not with the newest Lua of the machine.

## Where people go wrong
kind: pitfalls
- Only `nil` and `false` are false: `0` and `""` are true. `a and b or c` gives `c` when `b` is false.
- “Different” is `~=`. There is no `continue`: `goto continue` from 5.2 and in LuaJIT. `t.x` is `t["x"]`, not `t[x]`.
- A line that begins with a bracket is joined to the one before: `;` in front.
- 5.5: `global` is a reserved word and can declare the allowed globals; the variable of a `for` cannot be assigned; the parameters of the collector are set with `collectgarbage("param", …)`.
