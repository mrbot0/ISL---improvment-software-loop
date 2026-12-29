---
title: Memory safety
about: Writing or reading outside an object, using it after it was given back, and the doors to unsafe memory in languages that are otherwise safe.
group: memory
cwe: 787, 125, 416, 415, 476, 120, 121, 122, 119, 908, 134
checked: 2026-12
---
In C and C++ nothing checks where a pointer points. In the other languages the same faults come back through a few named doors: `unsafe`,
`ctypes`, JNI, cgo, P/Invoke. There the compiler believes what the programmer says, so it has to be proved.

## What goes wrong
kind: danger
- Writing past the end changes data that decide something else: a length, a pointer to a function, the return address. With input from outside it can become the execution of code.
- Reading past the end sends out what was nearby: keys, sessions, data of other requests. Nothing crashes, and no log says it.
- Use after free: the memory now belongs to another object. It often works in the tests and fails under load.
- The compiler supposes that undefined behaviour does not happen, and removes the checks that would only matter in that case: `if (p + n < p)` can disappear.
- Severity: critical for a write reachable from the network or from a file sent by somebody; high for a read. A null pointer is usually only a stop of the service, which on a server is still worth a repair.

## How to recognise it in the code
kind: signs
when: strcpy, strcat, sprintf, vsprintf, gets(, strncpy, scanf, memcpy, memmove, malloc, realloc, free(, alloca, printf(, reinterpret_cast, string_view, unsafe, transmute, from_raw_parts, get_unchecked, set_len, static mut, unsafe.Pointer, C.CString, stackalloc, Marshal, DllImport, LibraryImport, Unsafe.As, ctypes, cffi, sun.misc.Unsafe, UnsafeMutablePointer, allocUnsafe
- A copy whose length comes from the message, the header of a file, or `strlen` of the source, and not from the room at the destination.
- `strcpy`, `strcat`, `sprintf`, `gets`, `scanf("%s")`; `strncpy`, which does not write the final zero when the source is as long as the limit; `snprintf` whose return value is used as an index: it is the length that was wanted, not the one written.
- `malloc(n * size)` with `n` from outside, without a check of the product; `len - 1` or `len - header` when `len` can be smaller.
- `<=` in a loop over an array; a fixed `char buf[256]` filled from a socket, a file or an environment variable.
- `free` on an error path and again at the end; a pointer kept in a list or in a callback after the object is gone; `p = realloc(p, n)`, which loses the block when it fails.
- C++: a `string_view`, `span`, reference or iterator that outlives its container; `push_back` while holding an iterator; a lambda with `[&]` or `[this]` handed to another thread.
- `printf(message)` where the message comes from outside: the format has to be a constant.
- In safe languages: every block that names one of the words above. It should be small, commented, and take its length from the object, not from who calls.

## The safe way
kind: safe
when: buffer, size_t, unique_ptr, shared_ptr, span, std::string, snprintf, bounds, unsafe, ctypes, FFI, extern, pointer, SafeHandle, Arena, sanitizer
- A length always travels with its pointer, and is compared with the destination before the copy, in the form that cannot overflow: `if (n > cap - used)`, not `if (used + n > cap)`.
- A message that declares a length wrong for what arrived is refused, not shortened.
- One owner for every object. Who frees it is written in the name or in the type.
- Parsers of formats from outside (images, archives, fonts, protocols): a known library in a memory-safe language, or in a separate process with few rights.
- New code that reads data from outside should not be written in C if there is a choice.
- Switches of the compiler as a second wall, not as the repair.

### for: c
`snprintf` with the check `ret < 0 || (size_t)ret >= sizeof buf`. `calloc(n, size)` checks the product. After `free(p)` set `p = NULL` where `p` stays visible. One exit with `goto cleanup`, each resource freed once. `realloc` into a second variable. Flags: `-Wall -Wextra -Werror=format-security -D_FORTIFY_SOURCE=3 -O2 -fstack-protector-strong -fPIE`, linker `-Wl,-z,relro,-z,now`.

### for: cpp
`std::string`, `std::vector`, `std::array`, `std::unique_ptr`; no `new` and `delete` in ordinary code. `std::span` (C++20) for parameters, never kept beyond the call. Index with `.at()` when it comes from outside. Checks of the library: `-D_GLIBCXX_ASSERTIONS` (libstdc++), `-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST` (libc++). `shared_from_this()` or `weak_ptr` in callbacks.

### for: rust, zig
Rust: each `unsafe` with a `// SAFETY:` comment that says why it holds, inside a safe function that checks its conditions; `#![forbid(unsafe_code)]` where none is needed. `slice::from_raw_parts` needs a pointer that is not null and is aligned, also for zero elements. `transmute` almost always has a safe form: `from_ne_bytes`, `bytemuck`. A panic must not cross `extern "C"`. Zig: `ReleaseFast` removes the checks; services use `ReleaseSafe`.

### for: go
`unsafe.Pointer` only in the forms the documentation of the package allows; `unsafe.Slice` with a length already checked. cgo: `C.CString` is freed with `C.free`, `C.GoBytes` copies, and C must not keep a Go pointer after the call unless it was pinned with `runtime.Pinner`. A data race on a slice, a map or an interface breaks memory safety too: `go test -race`.

### for: csharp, java, kotlin, scala
C#: `Span<T>` instead of pointers; `stackalloc` only with a small constant limit; handles in a `SafeHandle`; a delegate passed to native code kept in a field while it is in use; look for `AllowUnsafeBlocks` in the project. Java: `java.lang.foreign` with an `Arena` (final since 22) instead of `Unsafe` or JNI; in JNI check the length with `GetArrayLength`.

### for: python, ruby, php, javascript, typescript
Declare `argtypes` and `restype` in `ctypes`: without them a 64-bit pointer is cut to an `int`. Keep a reference to the buffer and to the callback while C uses them. In Node `Buffer.allocUnsafe` contains old memory of the process: `Buffer.alloc`, unless it is written completely before anybody reads it. Native modules parse with C: update them first.

## How to prove it
kind: check
- Compile the tests with `-fsanitize=address,undefined -fno-omit-frame-pointer` and run them with input that is empty, exactly as long as the limit, one longer, and with a length field that lies. Without the sanitizer a green test proves nothing.
- A fuzz target for every function that reads a format: libFuzzer or AFL++, `cargo fuzz`, `go test -fuzz`. Keep in the repository every input that broke something.
- Rust with `unsafe`: `cargo +nightly miri test`. Threads: `-fsanitize=thread`, in a build separate from the one for addresses.
- When you repair, look for the same pattern in the whole file: the same hand wrote the same length elsewhere.

## What looks like it and is not
kind: not
- `memcpy` with a constant size equal to the `sizeof` of the destination.
- `strcpy` of a literal into an array that is larger, in old code: ugly, not a hole.
- `unsafe` in Rust that wraps a system call and checks what comes back: read the comment, then leave it.
- An index out of range in Java, C#, Go, Python or safe Rust: an exception or a stop, not corruption. It is a fault of availability.
