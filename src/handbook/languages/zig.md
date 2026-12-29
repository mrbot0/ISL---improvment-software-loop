---
title: Zig
about: Writing Zig for the exact version of the project, with every allocation given back and every check that ReleaseFast removes.
language: zig
checked: 2026-12
versions: 0.17.1 is the newest (November 2026); there is no 1.0, and each version breaks code. Read `minimum_zig_version` in build.zig.zon and `zig version` before writing a line.
---
Zig hides nothing: allocations, errors and conversions are written out. Most wrong code comes from examples of another version,
and most faults from memory given back twice, never, or while a pointer to it is still in use.

## How Zig is written
kind: idiom
- Write for the version found in the project. If a name of the library is not there, open the source of that library (`zig env` gives `std_dir`): do not guess from memory.
- Whoever allocates receives an `allocator: std.mem.Allocator` as a parameter, and says in the comment who gives the memory back.
- `if (opt) |v|`, `orelse return`, `switch` on a `union(enum)` with all the cases and without `else`: a new case is then noticed.
- `zig fmt --check .`; it also rewrites some old forms.

## Errors
kind: errors
when: try, catch, errdefer, error., anyerror, unreachable, @panic, orelse, !void
- `try` passes the error on, `catch |err| switch (err) { … }` decides. `catch {}` hides it; `catch unreachable` is a promise, and undefined behaviour in ReleaseFast if it is broken.
- `errdefer` right after each allocation whose owner is the result: it runs only when the function returns an error.
- Give public functions an exact set (`error{NotFound, OutOfMemory}!T`), not `anyerror`.
- `@panic` only for what is a mistake of the program. From 0.17 `errdefer |err|` is gone.

## Memory
kind: resources
when: allocator, alloc(, create(, free(, destroy(, deinit, ArenaAllocator, DebugAllocator, defer, ArrayList, HashMap, undefined
- `const buf = try gpa.alloc(u8, n); defer gpa.free(buf);`: `free` for `alloc`, `destroy` for `create`, with the same allocator.
- An `ArenaAllocator` for what ends together (a request, a file read): one `deinit`, no single `free`.
- `std.ArrayList` from 0.15 does not keep the allocator: `var l: std.ArrayList(u8) = .empty; defer l.deinit(gpa); try l.append(gpa, 1);`.
- Pointers into a list or a map (`&l.items[0]`, `getPtr`) are dead after the next insertion: keep the index or the key.
- Do not return a slice of a local array. `undefined` is not zero: write before reading, also in a struct.
- While developing, the allocator that finds leaks and double frees: `DebugAllocator`, from 0.17 `SafeAllocator`.

## Input, output and threads
kind: concurrency
when: std.Io, std.fs, Reader, Writer, flush, std.Thread, Mutex, atomic, std.http, async, sleep, std.process.Init
- From 0.16 files, network, time, locks and random numbers want a `std.Io` received as a parameter: `pub fn main(init: std.process.Init) !void`, then `init.io` and `init.gpa`. In tests `std.testing.io`.
- `std.fs.cwd()` has become `std.Io.Dir.cwd()`, `std.Thread.Mutex` `std.Io.Mutex`, `file.close()` `file.close(io)`. Arguments and environment arrive only through `init`.
- Writers have a buffer given by you (0.15+): without `try w.flush()` the end of the output is missing.

## Security and checks at run time
kind: security
when: ReleaseFast, ReleaseSmall, ReleaseSafe, @ptrCast, @intCast, @setRuntimeSafety, extern, c_allocator, +%, @memcpy, optimize, crypto
- In Debug and ReleaseSafe an index out of range, an overflow or a wrong `@intCast` stops the program; in ReleaseFast and ReleaseSmall it is undefined. For what reads data from outside: ReleaseSafe.
- Lengths from outside: `std.math.cast(u16, n) orelse return error.TooLong`, `std.math.add`, and a limit before allocating. `+%` wraps, `+|` stops at the limit: only on purpose.
- `@ptrCast` of a buffer to a struct needs the alignment and an `extern` or `packed` layout: read the fields with `std.mem.readInt(u32, buf[0..4], .big)`.
- Programs are started with a list of arguments and without a shell. Compare secrets with `std.crypto.timing_safe.eql`.

## Tests and where people go wrong
kind: pitfalls
- `test "name" { … }` beside the code, with `std.testing.allocator`, which makes the test fail on a leak. A test in a file that nobody imports does not run: `_ = @import("x.zig");` in the root.
- `std.testing.checkAllAllocationFailures` makes each allocation fail in turn: it finds the missing `errdefer`.
- Code not used is hardly checked: a function with errors compiles until somebody calls it.
- 0.17: `@cImport`, `**` on arrays and `void{}` are gone (`@splat`, `{}`); `@intFromEnum` becomes `@backingInt`; `Debug`, `ReleaseSafe`, `ReleaseFast` become `debug`, `safe`, `fast` in `std.lang.Optimize`.
