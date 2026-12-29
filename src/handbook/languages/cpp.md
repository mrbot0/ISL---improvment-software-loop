---
title: C++
about: Writing C++ where every resource has an owner, no view outlives its data, and the tools find what the compiler accepts.
language: cpp
checked: 2026-12
versions: C++23 is the current standard, C++26 was completed in 2026. GCC 16 compiles gnu++20 by default, 11 to 15 gnu++17. Look for `CMAKE_CXX_STANDARD`, `cxx_std_` or `-std=` before using anything newer.
---
C++ has all the undefined behaviour of C and adds hidden copies, destructors that run at precise moments, and views that point to
data of others. Nearly every serious fault is a lifetime misjudged. The cure is ownership written in the types, and the sanitizers.

## How C++ is written now
kind: idiom
- Follow the standard that the build asks for and the guide of the project (`.clang-format`, `.clang-tidy`): exceptions or not, names, containers.
- No `new` and `delete` in the code of an application, no C array, no `(int)x`: `make_unique`, `std::array`, `std::vector`, `static_cast`.
- Parameters: `std::string_view` and `std::span<const T>` (C++20) to read during the call; by value and then `std::move` to keep; `const T&` for the other large types; `T&` only to change it. A pointer when it may be missing.
- Results by value: the copy is not made. `return std::move(x);` on a local prevents that and is slower.
- `const` and `constexpr` wherever possible, `enum class`, `override` on each method that replaces another, `[[nodiscard]]` on what is useless if ignored.
- `explicit` on constructors with one argument. Members get their value where they are declared (`int retries = 3;`).
- Algorithms and `std::ranges` when they say more than a loop. `for (const auto& x : xs)`: `auto x` copies each element.
- No `using namespace` in a header.

## Ownership and RAII
kind: resources
when: new, delete, unique_ptr, shared_ptr, weak_ptr, make_unique, malloc, destructor, fopen, Handle, get(), release(), std::move
- What has to be given back lives in an object whose destructor gives it back: also files, sockets, handles, transactions, locks. For a function of C: `std::unique_ptr<FILE, int (*)(FILE*)> f(std::fopen(p, "rb"), &std::fclose);`.
- `unique_ptr` for one owner, a reference or a plain pointer for who only looks. `shared_ptr` only when it is really unknown who will be last: it costs atomic operations and hides the order of destruction.
- Two `shared_ptr` that point to each other are never freed: `weak_ptr` in one direction. Two `shared_ptr` built from the same plain pointer free it twice: `make_shared`, `enable_shared_from_this`.
- Rule of zero: a class made of members that look after themselves declares no destructor, copy or move. If you write one of the five, think of all five: declaring only the destructor turns moves into copies.
- Moves `noexcept`: otherwise `std::vector` copies when it grows.
- A base class used through a pointer needs `virtual ~Base() = default;`. Without it the `delete` is undefined.
- After `std::move(x)` only give `x` a new value or destroy it. `std::move` on a `const` copies in silence.
- A destructor does not throw. Who needs to know whether closing went well calls an explicit `close()`.

## Views and references that outlive their data
kind: pitfalls
when: string_view, span, c_str(), auto&, lambda, [&], [this], iterator, begin(), erase, push_back, coroutine, co_await, reserve
- `std::string_view v = f() + "x";` points to a string already destroyed. A view as a member or as a result is right only if somebody else surely keeps the data: in doubt `std::string`. It has no final zero: do not give `v.data()` to C.
- `push_back`, `insert`, `reserve`, `resize` move the elements of a `vector`: iterators, references and pointers to them are dead. Keep an index.
- Removing while going through: `it = v.erase(it)`, or `std::erase_if(v, pred)` (C++20).
- A lambda that outlives the function (thread, timer, callback) captures by value what it needs, never `[&]`; `[this]` needs the object to stay alive: `[self = shared_from_this()]`.
- `for (auto& x : get().items())`: before C++23 the temporary `get()` dies before the loop begins. Put it in a variable.
- `const auto& m = std::max(a, 1);` may point to a temporary. The same for a function that returns a reference to its parameter.
- Coroutines: parameters by value, because a reference may be dead after the first `co_await`; and a coroutine that is a lambda with captures must not outlive the lambda.
- Members are built in the order in which they are declared, not in that of the list of the constructor.

## Types, templates and concepts
kind: types
when: template, typename, concept, requires, variant, optional, std::any, enum class, static_cast, reinterpret_cast, decltype, virtual, dynamic_cast
- `std::variant` with `std::visit` for “one of these”, `std::optional` for “perhaps”, not a struct with fields that are valid only in some cases. `*opt` when it is empty is undefined; `.value()` throws.
- Units and identifiers as types of their own: `std::chrono::seconds` and not `int timeout`.
- Constrain templates with concepts (C++20): `template <std::integral T>`. The error points at the call and not at the inside of the library.
- `reinterpret_cast` to read bytes as another type is undefined: `std::bit_cast` (C++20) or `memcpy`.
- An object of a derived class passed by value to a base loses its part: pass by reference, or delete the copy of the base.
- Calling a virtual method in a constructor or destructor calls the one of the class being built.
- `if constexpr` in place of specialisations made only to choose. `std::move_only_function` (C++23) for what cannot be copied.
- A template in a header is compiled again in each file: `extern template`, or a thin template on normal code.

## Errors
kind: errors
when: throw, catch, try, noexcept, std::exception, expected, error_code, what(), terminate, optional
- One way for the project: exceptions, or `std::expected<T, E>` (C++23; `tl::expected` before). Do not mix them inside one layer.
- Throw objects derived from `std::exception`, by value; catch with `const std::exception&`. `throw;` goes on with the same one, `throw e;` cuts it to the base type.
- `catch (...) {}` that says nothing hides also broken memory. At the outer edge: log and end, or answer with an error.
- With exceptions every line may be the last: what was taken before must already be in an object. Prepare the new state apart, then `swap`: either all or nothing.
- An exception that leaves a `noexcept`, a destructor or a function given to a `std::thread` ends the program with `std::terminate`. It must not cross code of C either.
- `new` throws `bad_alloc`, it does not return null. `vector::at` throws, `operator[]` does not check.
- `std::filesystem` has two forms of each call: with a `std::error_code&` for what fails normally.

## Threads and coroutines
kind: concurrency
when: std::thread, jthread, mutex, lock_guard, scoped_lock, atomic, async, future, condition_variable, memory_order, co_return, stop_token
- `std::jthread` (C++20) joins by itself and can be asked to stop; a `std::thread` destroyed without `join` ends the program.
- `std::scoped_lock lock(a, b);` takes several without blocking one another. `std::lock_guard(m);` without a name is a declaration or a lock that ends at once: give it a name.
- Which mutex guards which field is written beside it; with Clang `GUARDED_BY` and `-Wthread-safety` check it.
- `cv.wait(lock, [&]{ return ready; })`: always with the condition. Change the condition while holding the mutex, or the signal can be lost.
- The `future` of `std::async` waits in its destructor: `std::async(f);` without a variable waits on the spot.
- `std::atomic` with the default order; `memory_order_relaxed` only for counters. `volatile` is not for threads.
- Two threads on one `shared_ptr` variable are a race, even if its counter is atomic: `std::atomic<std::shared_ptr<T>>` (C++20).
- Do not call functions of others (callbacks, virtual) while holding a lock. No lock held across a `co_await`.

## Numbers, text and containers
kind: data
when: std::string, unordered_map, .size(), size_t, stoi, atoi, from_chars, std::format, printf, stringstream, vector<bool>, double, std::print, ssize
- `v.size() - 1` on an empty container is enormous; `i < v.size()` with an `int i` compares signed and unsigned: `std::ssize(v)` (C++20), `std::cmp_less`, or a loop on the elements.
- `m[key]` inserts when the key is missing: `find`, `contains` (C++20), `at`. `unordered_map` has no order, and it changes between libraries.
- `std::from_chars` for numbers from outside: no exceptions, no language settings, says where it stopped. `std::stoi("12abc")` gives 12.
- `std::format` (C++20) and `std::print` (C++23) check the format when they are compiled; `printf` does not, and `%s` with a `std::string` is undefined.
- Signed overflow is undefined. Braces refuse a conversion that loses: `int n{x};`. But `std::vector<int>{3, 0}` has two elements, and `(3, 0)` three.
- `std::vector<bool>` has no real elements: `auto x = v[0]` stays tied to the vector.
- Text is bytes: `size()` does not count letters. State that it is UTF-8; with MSVC `/utf-8`.

## Speed
kind: performance
when: reserve, emplace_back, std::list, std::map, inline, cache, allocator, benchmark, std::function, std::endl, perf, simd
- Measure an optimised build with symbols: `perf`, VTune, Tracy; Google Benchmark for a function, with `benchmark::DoNotOptimize`.
- `std::vector` first, also for small searches: one block of memory beats lists and trees. `std::flat_map` (C++23) for maps that are read more than written.
- `reserve` when the number is known, but not `reserve(size() + 1)` at each turn: it grows each time.
- `std::function` and `shared_ptr` passed by value in the hot path: a template or `const&`.
- `emplace_back(x)` is not faster than `push_back(x)` for an object that already exists, and it calls `explicit` constructors.
- `std::endl` empties the buffer at each line: `'\n'`. Slow builds: `-ftime-trace` of Clang, forward declarations, fewer templates in headers.

## Security in C++
kind: security
when: reinterpret_cast, memcpy, strcpy, system(, popen, rand(, mt19937, printf, recv, sprintf, char*, .data(), std::filesystem, OpenSSL, getenv
- Use the checked containers in the released build too: `-D_GLIBCXX_ASSERTIONS` for libstdc++, `-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST` for libc++. An index out of range stops the program in place of corrupting it.
- Lengths from outside: compare with what is left before adding (`if (len > buf.size() - off)`), and set a limit before `resize(n)`.
- Bytes received are read piece by piece through a `std::span`, not by casting the buffer to a struct.
- `std::mt19937` and `rand` can be predicted: tokens and keys from the system or from the cryptographic library.
- No `system` with joined text. No `printf(msg)` with a text from outside, and the format of `std::vformat` is chosen by you.
- `std::filesystem::path base; base / name` with an absolute `name` throws `base` away: `weakly_canonical`, then check that it is still inside.
- A pointer used after its object is gone is the commonest way in: each plain pointer kept as a member needs an answer to “who lives longer?”.

## Tests
kind: testing
when: gtest, TEST(, TEST_F, Catch2, doctest, EXPECT_, ASSERT_, gmock, REQUIRE, ctest, fuzz, benchmark
- GoogleTest, Catch2 or doctest: the one already there. `EXPECT_` goes on, `ASSERT_` leaves only the function in which it is written: in a helper it does not stop the test.
- Two builds in CI: one with `-fsanitize=address,undefined`, one with `-fsanitize=thread`. A test that passes only without them has found a fault.
- `EXPECT_THROW(f(), ParseError)` with the exact type. `EXPECT_DOUBLE_EQ` or `EXPECT_NEAR` for numbers with a point.
- Pass clock, network and randomness from outside through an interface or a template: no global that a test has to put back.
- Input from outside: a libFuzzer target, with the sanitizers on. Also try the empty object, the one already moved from, and the copy on itself (`a = a`).

## Build and checks
kind: tooling
when: CMakeLists, target_link_libraries, find_package, FetchContent, vcpkg, conan, clang-tidy, ninja, -Wall, module, Bazel, meson
- CMake by targets: `target_compile_features(app PRIVATE cxx_std_20)`, `target_include_directories`, `target_link_libraries` with `PRIVATE` or `PUBLIC` as needed. Not `include_directories`, nor changes to `CMAKE_CXX_FLAGS`.
- The sources are listed: with `file(GLOB)` a new file is not noticed. Dependencies fixed to a version or a commit, in the `vcpkg.json` or `conanfile` that is there.
- Warnings: `-Wall -Wextra -Wshadow -Wnon-virtual-dtor -Wold-style-cast -Wconversion`, on MSVC `/W4 /permissive-`. As errors in CI only.
- `clang-tidy` with `bugprone-*`, `performance-*`, `cppcoreguidelines-*` as the project configures them. `CMAKE_EXPORT_COMPILE_COMMANDS=ON` for the tools.
- Libraries built with a different standard library, `_GLIBCXX_USE_CXX11_ABI` or debug mode do not go together: strange crashes in `std::string` come from there.

## What changed between versions
kind: versions
when: -std=, c++17, c++20, c++23, c++26, CXX_STANDARD, modules, import std, auto_ptr, bind, upgrade, contract_assert
- C++20: concepts, ranges, coroutines, `span`, `format`, `jthread`, `<=>`. An `operator==` is now also tried the other way round, and an old one that is not `const` becomes ambiguous. `u8"…"` is `char8_t`.
- C++23: `expected`, `print`, `flat_map`, `mdspan`, explicit `this` parameter, `import std` where compiler and build support it, temporaries of the range `for` kept alive.
- C++26: reflection, contracts, `std::execution`; reading a variable without a value is an error with bounded effects and no longer undefined. GCC 16 has the first two, only with `-std=c++26`; reflection also wants `-freflection`.
- Gone: `auto_ptr`, `random_shuffle`, `bind1st` (C++17), `result_of` (C++20). A lambda is clearer than `std::bind`.
