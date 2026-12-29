---
title: Julia
about: Julia code whose types the compiler can follow, that is safe with threads and whose packages keep working at the next version.
language: julia
checked: 2026-12
versions: 1.13 is the newest (September 2026), 1.10 the LTS. The keyword public needs 1.11. Read the line julia in [compat] of Project.toml.
---
Julia compiles a function for the types of its arguments: when it can tell the type of everything inside, it runs like C, otherwise like
an interpreted language. Most slow programs have types it cannot tell, and most wrong ones share an array without knowing it.

## How it is written
kind: idiom
when: function, struct, module, import, export, where, abstract type
- Work goes in functions, not at the top level of the file: globals without `const` have no fixed type, and every use of them is slow.
- Many small methods chosen by type, not `if x isa …`. Arguments as wide as they make sense, `AbstractVector{<:Real}`: writing types in a signature does not make it faster.
- Do not add methods to a function of others for types of others (`Base.:+(::String, ::String)`): it changes the behaviour of everybody's code.
- `eachindex(v)`, `axes(A, 1)`, not `1:length(v)`: arrays may begin at another number. Then `@inbounds` is rarely needed.
- `something(x, default)` for `nothing`, `coalesce(x, default)` for `missing`: `nothing` is no value, `missing` is a datum not known, and spreads in computations.

## Types the compiler can follow
kind: performance
when: @code_warntype, Any, Vector{Any}, @btime, BenchmarkTools, const, @views, @inbounds, @simd, similar, push!
- Fields of a struct with concrete types: `x::Real` or `v::Vector` make it slow. Use a parameter: `struct P{T<:Real}; x::T; end`.
- `Real[]` and `[]` hold boxes: `Float64[]`, or `T[]`.
- A function always returns the same type: not `0` in one branch and `0.5` in the other, but `zero(x)`.
- `@code_warntype f(x)` shows in red what is not known.
- A variable changed after a closure has captured it becomes a box: give the closure its own copy with `let x = x`.
- `A[:, 1]` copies: `@views` or `view`. Go down the columns: the first index changes in the inner loop.
- Dots on the whole line join in one loop without temporary arrays: `@. y = a * x + b`; `y .= …` writes in the array already there.
- Measure with `@btime f($x)`, with the `$`: without it the cost of the global is measured.

## Errors
kind: errors
when: try, catch, throw, error(, finally, @assert, rethrow, ArgumentError, open(, isa
- `throw(ArgumentError("n must be positive, got $n"))`, not `error("…")`, for what a caller may want to recognise.
- `catch e` takes everything, Ctrl-C too: `e isa KeyError || rethrow()`.
- `open(path) do io … end` closes also on an error; for the rest `try … finally close(x) end`.
- The error of a task appears only to who does `fetch` or `wait`: `@sync` around `@spawn`, or `errormonitor(t)`.

## Threads
kind: concurrency
when: Threads, @threads, @spawn, threadid, nthreads, ReentrantLock, Atomic, Channel, Distributed, @sync
- `buffers[Threads.threadid()]` is wrong: a task may move to another thread half way. One buffer for each piece of work: split with `Iterators.partition`, one `@spawn` for each, then join the results.
- `total += x` inside `@threads` loses sums, and `push!` and `Dict` break: `Threads.Atomic`, a lock with `@lock lk …`, or better the sum of the partial results.

## Numbers, text, arrays
kind: data
when: Int, Float64, isapprox, String, SubString, copy, fill, Rational, BigInt, hash, Random, DateTime
- Integers wrap around without a word: `typemax(Int) + 1 < 0`. `Base.checked_add`, `Int128`, `big(x)`.
- `1 / 2` is 0.5, `÷` the whole division, `//` a fraction. Compare with `≈`; near zero it needs `atol`: `isapprox(a, 0; atol = 1e-9)`.
- Strings are indexed by bytes: `s[2]` after an accent raises. `first(s, 3)`, `eachindex(s)`, `nextind`.
- `b = a` is the same array; `copy` copies the outside only. `fill([], 3)` is three times the same array: `[[] for _ in 1:3]`.
- Random numbers and `hash` change between versions (the hash of strings did in 1.13): `StableRNGs` in tests, and a hash is never saved.

## Packages and tests
kind: testing
when: Project.toml, Manifest.toml, Pkg, @test, @testset, @test_throws, compat, precompile, Aqua, JET, runtests.jl
- Each project has its own environment, `julia --project=.`; `Pkg.instantiate()` in CI. An application commits `Manifest.toml`, a library does not.
- `[compat]` has a line for every package and for `julia`: `"1.2"` means from 1.2 to before 2.0, and `"0.3"` to before 0.4.
- `@test a ≈ b`, `@test_throws ArgumentError f(-1)`, `@inferred f(x)` for the types. `Aqua.test_all(MyPkg)` finds ambiguous methods and missing limits.
- Slow at the first call: `@compile_workload` of PrecompileTools. No connections, pointers or open files in a global `const`: they are saved while precompiling and dead afterwards. Make them in `__init__`.

## Security
kind: security
when: eval, Meta.parse, include, deserialize, Serialization, run(, Cmd, ccall, @ccall, unsafe_, download, DBInterface
- `eval(Meta.parse(x))` and `include` run what they are given: never on text from outside.
- `Serialization.deserialize` can run code, and is not stable among versions: for exchange JSON, Arrow, HDF5.
- Commands in backquotes do not go through a shell: `` run(`grep -- $pattern $file`) `` keeps each value one argument.
- SQL with `DBInterface.execute(db, "… WHERE id = ?", (id,))`.
- `@ccall`: the types must be those of the C header, and `GC.@preserve x` as long as a `pointer(x)` is in use. A wrong one spoils memory in silence.

## Where people go wrong
kind: pitfalls
- In a script a `for` that assigns a variable of the top level creates a new local one: put the code in a function.
- `[1 2 3]` is a matrix of one row, `[1, 2, 3]` a vector.
- `if x` wants a `Bool`: with `missing` it raises: `coalesce(x, false)`. `missing == missing` is `missing`: `===`.
- An array of `Int` refuses `1.5`: begin with `[1.0, 2.0]`.
