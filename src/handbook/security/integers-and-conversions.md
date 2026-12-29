---
title: Integers and conversions
about: Numbers that wrap, lose digits or change sign, NaN that passes every check, and what each language does without saying it.
group: memory
cwe: 190, 191, 195, 197, 681, 682, 369, 1284
checked: 2026-12
---
A check is done on one number and the work on another: between the two there was a sum, a conversion or a rounding. The faults are few and
always the same: it wraps around, it is cut, it changes sign, it is not a number at all.

## What goes wrong
kind: danger
- A size that wraps gives a small block and a long copy: in C and C++ it is the most common road to memory corruption.
- A negative quantity passes `if (quantity <= stock)` and the total becomes a credit. The same for a negative transfer, discount or page.
- A limit is checked on 64 bits and the value is stored on 32: `4294967297` becomes `1`. With identifiers, one user becomes another.
- `NaN` is false in every comparison: `if (amount <= 0) refuse` lets it through, and from there it poisons totals and sorting. `Infinity` passes every minimum.
- Identifiers above 2^53 read by JavaScript lose the last digits: two different rows become the same one.
- Severity: critical when it decides a size of memory; high when it decides money, permission or the owner of something; otherwise it is an ordinary bug.

## How to recognise it in the code
kind: signs
when: size_t, uint32_t, int32, (int), as u32, as usize, parseInt, parseFloat, >>> 0, BigInt, intValue, longValue, Integer.parseInt, Math.abs, Convert.ToInt32, unchecked, strconv.Atoi, strconv.ParseInt, atoi, strtol, intval, to_i, wrapping_, Atoi, isNaN, malloc(, uint8(
- Multiplication or sum of values from outside before an allocation, an index, a price: `count * size`, `offset + length`, `price * quantity`.
- Subtraction of unsigned values: `end - start`, `len - 4`. When the second is larger the result is enormous.
- A narrowing: `(int) longValue`, `as u32`, `int32(n)`, `(short)`, a column `INT` that receives a 64-bit identifier.
- Comparison between signed and unsigned in C and C++: `-1 < sizeof(x)` is false.
- Checks with only one limit: a maximum without a minimum, or the other way round. Percentages, quantities, pages, `limit`, years.
- `Math.abs(x)` used as an index or in a modulo: for the smallest integer it is still negative in Java, and so is the hand-written `if (x < 0) x = -x`; in C it is undefined.
- Text turned into a number by a function that never fails: `atoi`, `parseInt('12abc')` is 12, `(int)"12abc"` in PHP, `"12abc".to_i` in Ruby.
- Money in `float` or `double`; a rounding inside a loop; a division by a value that can be zero.

## The safe way
kind: safe
when: overflow, checked_add, saturating, try_from, amount, quantity, price, cents, discount, percentage, NaN, isFinite, isSafeInteger, addExact, Decimal, BigDecimal, calloc
- Convert once, at the entrance, with a function that refuses anything else; then check both limits, with the limits of the business (1 to 10,000 pieces), not those of the type.
- Refuse, do not correct: a value outside the limits is an error of who calls. Cutting to the maximum hides it.
- Check in the form that cannot overflow: `if (n > MAX / size)`, `if (len > cap - used)`.
- The type that was checked is the type that goes on: no second conversion further down.
- Money in the smallest unit as an integer, or in a decimal type. Say where it is rounded, and how: once, at the end.
- Identifiers of 64 bits travel in JSON as strings.

### for: c, cpp
`calloc(n, size)`. `__builtin_mul_overflow(a, b, &r)` in GCC and Clang, `ckd_mul` from `<stdckdint.h>` in C23. An overflow of a signed integer is undefined: a check made after the sum can be removed by the compiler. `strtol` with `errno` and the end pointer, or `std::from_chars`, not `atoi`. C++20: `std::cmp_less`, `std::in_range`, `std::ssize`. Flags: `-Wconversion -Wsign-compare`, tests with `-fsanitize=undefined`.

### for: rust, zig
In release, `+` wraps in silence unless `overflow-checks = true` is in the profile: put it there for programs that handle money or sizes. `checked_add`, `checked_mul`; `saturating_` only where the limit is a correct answer. `u32::try_from(n)?` instead of `n as u32`; `as` from float saturates and turns `NaN` into 0. In Zig `ReleaseFast` removes the check of overflow.

### for: go
Integers wrap without a word. `strconv.ParseInt(s, 10, 32)` checks the size that is needed; `Atoi` followed by `int32(n)` does not. Before a sum: `if a > math.MaxInt64 - b`. After `ParseFloat` refuse `math.IsNaN` and `math.IsInf`: “NaN” and “Inf” are valid text for it.

### for: java, kotlin, scala, groovy
`Math.addExact`, `Math.multiplyExact`, `Math.toIntExact` throw instead of wrapping. `(int) aLong` and `intValue()` cut. For a hash as an index `Math.floorMod(h, n)`, not `Math.abs(h) % n`. A comparator made with `a - b` overflows: `Integer.compare`. Money: `BigDecimal` made from a string, compared with `compareTo`.

### for: csharp, fsharp, vbnet
C# does not check unless asked: `checked { }` or `<CheckForOverflowUnderflow>true</…>` in the project. `int.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out n)`: the culture decides what a comma means. Money in `decimal`. `Convert.ToInt32(2.5)` is 2: it rounds to the even number.

### for: javascript, typescript
```js
const quantity = Number(input);
if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000) throw new RangeError('quantity');
```
`Number('')`, `Number(null)` and `Number([])` are 0, so check first that the field is there. `parseInt` stops at the first letter: `parseInt('1e3')` is 1. `| 0` and `>>` work on 32 bits. `JSON.parse` rounds large numbers: use strings, then `BigInt`.

### for: python
Integers do not overflow, but `float('nan')` and `json.loads('NaN')` are accepted: `math.isfinite(x)`. `int(' 1_000 ')` is 1000. numpy and pandas go back to fixed sizes and wrap, at most with a warning. `bool` is a kind of `int`: `isinstance(True, int)` is true.

### for: php, ruby
PHP: an integer that overflows becomes a float. `filter_var($v, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10000]])`, compared with `=== false`; `declare(strict_types=1)`. Ruby: `Integer(v, 10)` raises, `to_i` does not.

### for: solidity
Sums are checked since 0.8, except inside `unchecked`. Conversions are not: `uint8(x)` cuts in silence, so use `SafeCast`. Multiply before dividing, and round in favour of the contract.

### for: sql, plsql, tsql
`CHECK (quantity > 0)` in the table holds also for who does not pass through the application. `BIGINT` for keys that grow. Whole numbers divided give a whole number in PostgreSQL and SQL Server.

## How to prove it
kind: check
- The table of the edges, as one parametrised test: `-1`, `0`, the minimum, the maximum, the maximum plus one, 2^31, 2^32 + 1, 2^53 + 1, `1e3`, `1.5`, empty, spaces, `NaN`, `Infinity`, `12abc`. For each, accepted or refused, and by which message.
- The same through the real entrance, not only on the function: the reader of JSON may have changed the number before.
- For money: the sum of the parts equals the total, tried on many random values with a property test.
- In C, C++ and Rust run the tests with the checks of overflow on.

## What looks like it and is not
kind: not
- Hashes, checksums, random generators and counters of a protocol that wrap by design. In Rust they say so with `wrapping_add`, in C they use unsigned types.
- A narrowing right after a check of the limits.
- `float` for measures, graphs, percentages to show: rounding is not a fault there.
- An overflow that would need more memory or time than exists: say it in one line and go on.
