---
title: C
about: Writing C without undefined behaviour: sizes that travel with buffers, integers checked before use, one owner for each block.
language: c
checked: 2026-12
versions: C23 is the current standard, and the default of GCC since 15 (gnu23); C17, C11 and C99 are everywhere. Look for `-std=`, `C_STANDARD` or `c_std` in the build before using anything of C23.
---
C trusts who writes it. A mistake does not stop the program: it corrupts memory, and the optimiser is allowed to assume that it never
happens and to remove the check written after it. Rules, tools and compiler options do the work that other languages do by themselves.

## How C is written now
kind: idiom
- Follow the style of the project (`.clang-format`, prefix of the names, form of the errors): in C there is no common one.
- Declare variables where they get their value; never leave one without. `= {0}` empties a struct or an array (`= {}` from C23).
- `static` on every function and variable used in one file only. `const` on each pointer through which nothing is written.
- Pointer and length travel together: `int parse(const char *buf, size_t len, struct msg *out)`. A function that receives a buffer without its size cannot be written right.
- Designated initialisers (`.port = 80`) for structs, `bool` from `stdbool.h` (a keyword in C23), `uint32_t` and the others of `stdint.h` for formats and protocols.
- Hide a type with `struct conn;` in the header and `conn_new`, `conn_free` beside it.
- Macros only for what a function cannot do. If there is one: brackets around each parameter and the whole, `do { … } while (0)`, and no argument evaluated twice. A `static inline` function is better.
- Headers have guards, include what they use, and contain no definitions of variables.

## Undefined behaviour
kind: pitfalls
- It is not “what the machine does”: from a dereference the compiler concludes that the pointer is not NULL, and removes the later `if (p == NULL)`. Check first, use after.
- Signed overflow is undefined, so `if (a + b < a)` is removed. Check before: `if (a > INT_MAX - b)`.
- Shifting by the width of the type or more, or a one into the sign: `1u << 31`, not `1 << 31`.
- Reading a variable that has no value, also “just to copy it”.
- A pointer to a local variable returned or stored; a pointer used after `free` or after a `realloc` that moved the block, even only to compare it.
- Reading an object through a pointer to another type (`*(uint32_t *)buf`) breaks the aliasing rules and the alignment. `memcpy(&v, buf, sizeof v)` costs nothing.
- `i = i++`, `f(i, i++)`: the order of evaluation of arguments is not defined.
- `memcpy` on areas that overlap: `memmove`. `memcpy(d, NULL, 0)` was undefined too before the next standard: test the length.
- `isdigit(c)`, `toupper(c)` with a negative `char`: write `isdigit((unsigned char)c)`.
- A string literal is not to be changed, and a `const` thrown away with a cast is still constant.

## Buffers and strings
kind: data
when: strcpy, strcat, sprintf, gets, strncpy, strlen, snprintf, memcpy, scanf, buf[, char *, strtok, strdup, strlcpy, fgets, sizeof
- `gets` is gone from the language. `strcpy`, `strcat`, `sprintf`, `scanf("%s")` have no limit: `snprintf(dst, sizeof dst, "%s", src)`.
- `snprintf` returns the length it would have wanted. Cut or failed: `if (n < 0 || (size_t)n >= sizeof dst)`. To add at the end never `pos += snprintf(…)` without that check.
- `strncpy` does not put the final zero when the source fills the space, and fills the rest with zeros: it is for fields of fixed width, not for strings. `strlcpy` exists on BSD, macOS, musl and glibc from 2.38.
- `sizeof` of a parameter declared `char buf[64]` is the size of a pointer. Pass the length; for true arrays `sizeof a / sizeof a[0]`.
- A string of n letters needs n + 1 bytes: `malloc(strlen(s) + 1)`, or `strdup`.
- `strlen` in the condition of a loop goes through the string each time.
- `strtok` keeps hidden state and changes the text: `strtok_r`, or `strcspn` to find the pieces.
- Data from files and the network has no final zero and may have zeros inside: handle it as bytes with a length, and never print it with `%s` (`%.*s` with an `int`).
- `fgets` keeps the line end and cuts long lines: look whether the `\n` is there.

## Integers
kind: types
when: size_t, unsigned, uint32_t, uint8_t, long, atoi, strtol, INT_MAX, INT_MIN, <<, ssize_t, calloc, PRIu64
- Sizes are `size_t`, and it never goes below zero: `len - 1` with `len` 0 is enormous, `for (size_t i = n - 1; i >= 0; i--)` never ends. Write `for (size_t i = n; i-- > 0; )`.
- Comparing `int` with `unsigned` converts the negative into a huge number: `-1 < 1u` is false. `-Wsign-compare`, `-Wconversion`.
- A multiplication for a size can wrap and give a small block: `calloc(n, size)` checks it. For the others `__builtin_mul_overflow`, or `ckd_mul` of `stdckdint.h` (C23): both return true when it does not fit.
- `uint8_t` and `uint16_t` become `int` before the operation: `(uint32_t)b << 24`, otherwise the shift reaches the sign.
- `long` is 32 bits on Windows and 64 on Linux. `char` is signed on x86 and not on ARM Linux: `unsigned char` for bytes.
- `atoi` cannot report an error. `errno = 0; v = strtol(s, &end, 10);` then check `end == s`, `*end != '\0'`, `errno == ERANGE` and your own limits.
- Print with the right letter: `%zu` for `size_t`, `PRIu64` for `uint64_t`. Numbers in files and on the network: byte by byte with shifts, not a struct written as it is.

## Memory and who frees it
kind: resources
when: malloc, free(, realloc, calloc, goto, fopen, fclose, close(, alloca, mmap, munmap, strdup, leak
- One owner for each block, said in the comment of the function: “the caller frees it with `x_free`”. What a library allocates is freed with a function of that library.
- `p = realloc(p, n)` loses the block when it fails: `tmp = realloc(p, n); if (!tmp) …; p = tmp;`. `realloc(p, 0)` is undefined in C23.
- `malloc(sizeof *p)` and not of the name of the type, without a cast.
- One way out for errors, with the steps undone in reverse:
```c
	int rc = -1;
	char *buf = NULL;
	FILE *f = fopen(path, "rb");
	if (!f) goto out;
	buf = malloc(n);
	if (!buf || fread(buf, 1, n, f) != n) goto out;
	rc = use(buf, n);
out:
	free(buf);          /* free(NULL) is allowed */
	if (f) fclose(f);   /* fclose(NULL) is not */
	return rc;
```
- After `free(p)` in a struct that lives on, `p = NULL`. Other copies of the pointer stay dangling: find them.
- `alloca` and arrays of variable length on the stack with a size from outside overflow the stack with no warning: a limit, or `malloc`.

## Errors
kind: errors
when: errno, perror, strerror, return -1, assert, read(, write(, EINTR, fread, fwrite, ferror
- One convention for the project: 0 and a negative, or a pointer and NULL; the result through a parameter. Mark the functions `[[nodiscard]]` (C23) or `__attribute__((warn_unused_result))`.
- `errno` has a meaning only after a failure, and any call changes it: copy it at once, before `printf` or `free`.
- `read` and `write` may do less than asked and may stop with `EINTR`: a loop until the end. `fread` that gives less: `feof` or `ferror`. `while (!feof(f))` is always wrong: it reads once too many.
- Look at the result of `fclose` and `fflush` on files that were written: a full disk is noticed there.
- `assert` disappears with `-DNDEBUG`: never put in it something that has to be done, nor a check of data from outside.
- Leave the output parameters alone, or empty, when it fails: and say which of the two.

## Threads and signals
kind: concurrency
when: pthread, mutex, thrd_create, atomic_, volatile, signal(, sigaction, fork, _Atomic, stdatomic, SIGCHLD
- `volatile` does not protect between threads: it is for registers of the hardware and flags of a signal handler. For threads `_Atomic` with `stdatomic.h` (C11), or a mutex.
- Say beside each shared field which mutex guards it. Always the same order when two are taken. Every way out releases, those of the errors too.
- `pthread_cond_wait` inside a `while` on the condition, not an `if`: it can wake for nothing.
- In a signal handler only functions that POSIX declares safe: not `printf`, `malloc` or a mutex. Set a `volatile sig_atomic_t`, or write one byte in a pipe.
- After `fork` in a program with threads, the child may only call safe functions until `exec`.
- `localtime`, `strtok`, `gethostbyname` use shared memory: `localtime_r`, `strtok_r`, `getaddrinfo`. `setenv` while other threads call `getenv` is a race.
- `-fsanitize=thread` on a test that really works in parallel; it does not go together with the one for addresses.

## Security in C
kind: security
when: printf, system(, popen, strcpy, memcpy, recv, tmpnam, mktemp, access(, chmod, rand(, memcmp, getenv, setuid, format, execl
- `printf(msg)` with a text from outside reads and writes memory: `printf("%s", msg)`. `-Wformat=2 -Werror=format-security`.
- Each length read from a packet or a file is checked against the bytes that are really there, before the sum: `if (len > avail - off)`, with `off <= avail` known, and not `off + len > avail`, which can wrap.
- `system` and `popen` with joined text run what others choose: `posix_spawn` or `execv` with a list of arguments.
- `access` then `open` leaves time for a swap: open and look with `fstat`. Temporary files with `mkstemp`; new files with `O_CREAT | O_EXCL | O_NOFOLLOW` and explicit permissions.
- Secrets: compare in constant time and not with `memcmp`; empty with `explicit_bzero`, `SecureZeroMemory` or `memset_explicit` (C23), because a `memset` before `free` is removed. Random numbers from `getrandom`, `arc4random_buf` or `BCryptGenRandom`, never `rand`.
- Do not write cryptography or parsers of complex formats by hand if a tested library exists.
- Fault found in a copy of a function: the same lines are usually elsewhere in the project. Search.

## Speed
kind: performance
when: inline, restrict, cache, -O2, -O3, perf, simd, prefetch, unlikely, -march=native, arena, slow
- Measure an optimised build with symbols (`-O2 -g`): `perf record`, `valgrind --tool=cachegrind`, a profiler of the platform.
- The way through memory decides: arrays together instead of lists, the field used in the loop near the others, rows before columns. A `malloc` for each element costs more than the work on it: an arena freed at once.
- `restrict` only if the areas can never overlap: a false promise is undefined behaviour.
- `-ffast-math` changes results and removes the checks for NaN. `-march=native` makes a program that does not start on other machines.
- A line of assembler or a trick with bits needs a measure and a comment: the compiler often does it already.

## Tests
kind: testing
when: assert(, cmocka, unity, check.h, criterion, fuzz, LLVMFuzzerTestOneInput, ctest, gcov
- Tests run under `-fsanitize=address,undefined -fno-sanitize-recover=all -g -O1`: without it an overflow passes unseen.
- Use the framework that is there (Unity, cmocka, Check, Criterion); if there is none, a program that returns a number different from zero is enough for `ctest` or `make check`.
- Cases: length 0, 1, exactly full, one too many; NULL where allowed; the largest numbers; an input cut half way.
- Every function that reads data from outside has a target for the fuzzer: `int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size)` with `-fsanitize=fuzzer,address`. Copy the input in a block of the exact size.
- Make `malloc` fail on purpose (`--wrap=malloc`, or a function passed in): the ways out for errors are the ones never tried.

## Compiler, warnings and sanitizers
kind: tooling
when: CFLAGS, Makefile, CMakeLists, gcc, clang, meson, -Wall, cppcheck, clang-tidy, valgrind, autoconf, cl.exe
- At least `-Wall -Wextra -Wshadow -Wconversion -Wvla -Wimplicit-fallthrough`, repaired and not silenced with casts. `-Werror` in CI only: elsewhere a new compiler breaks the build of others.
- For what is released: `-O2 -D_FORTIFY_SOURCE=3 -fstack-protector-strong -fstack-clash-protection -fPIE -pie -Wl,-z,relro,-z,now`. `-fhardened` (GCC 14+) switches on the group. MSVC: `/W4 /sdl /guard:cf`.
- `clang-tidy` or `cppcheck` on the files changed, `gcc -fanalyzer`, `valgrind` where the sanitizers are not available.
- `-fno-strict-aliasing` or `-fwrapv` in a project: the code counts on them, do not take them away while passing by.
- Compile with two compilers and for 32 bits as well if the project supports them. `compile_commands.json` gives the tools the right options.

## What changed between versions
kind: versions
when: C23, -std=, nullptr, typeof, constexpr, stdckdint, K&R, implicit-function-declaration, bool, c11, c99
- C23 (default in GCC 15+): `bool`, `true`, `false`, `static_assert`, `nullptr` are keywords, and old code with `typedef int bool;` no longer compiles. `int f()` now means “no arguments”, as `int f(void)`. Definitions in the old form, with the types after the brackets, are gone.
- Also new: `= {}`, `typeof`, `constexpr` for objects, `[[nodiscard]]`, `[[fallthrough]]`, `#embed`, `0b1010`, `1'000`, `<stdckdint.h>`, `<stdbit.h>`, `strdup` in the standard.
- From GCC 14 a function called without a declaration, an `int` put in a pointer, and pointers of different types are errors: add the `#include` or the right type, not `-Wno-…`.
- Clang and GCC: `__attribute__((counted_by(n)))` ties a flexible array to its length for the checks (Clang 18+, GCC 15+).
