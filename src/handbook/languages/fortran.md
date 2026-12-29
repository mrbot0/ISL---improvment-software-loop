---
title: Fortran
about: Fortran in modules, with explicit kinds and interfaces, checked for bounds and the same with one thread or many.
language: fortran
checked: 2026-12
versions: Fortran 2023 is the standard, compilers have 2018 nearly whole. gfortran, LLVM flang, Intel ifx (ifort is gone since oneAPI 2025), nvfortran. .f and .for are usually fixed form, .f90 free form.
---
Fortran is fast because the compiler believes what you say: that arguments do not overlap, that shapes agree, that names are what they seem.
When it is not true there is no message, only other numbers. Most of the work is making the compiler check what it otherwise believes.

## How it is written
kind: idiom
when: program, module, subroutine, implicit none, contains, use, only, common, goto, intent, equivalence, end do
```fortran
module stats
  use, intrinsic :: iso_fortran_env, only: dp => real64
  implicit none
  private
  public :: mean
contains
  pure real(dp) function mean(x)
    real(dp), intent(in) :: x(:)
    mean = sum(x) / size(x)
  end function
end module
```
- `implicit none` in every module and program: without it a wrong letter is a new variable.
- Procedures in modules: the interface is known and wrong arguments do not compile. An old external one needs an `interface` block.
- `intent` on every argument; `use x, only: a, b`.
- `COMMON`, `EQUIVALENCE`, computed `GOTO`, `ENTRY` are left alone or replaced by modules, one at a time, with the results compared.
- In fixed form what passes column 72 is ignored, and spaces do not count: `DO 10 I = 1.5` assigns to a variable called `DO10I`.

## Kinds and numbers
kind: types
when: real, double precision, real*8, kind, integer, 1.0, dble, selected_real_kind, epsilon, int64
- `0.1` is single precision even when it goes into a double: `0.1_dp`. `real(dp) :: x = 1/3` is 0: `1.0_dp / 3`.
- `real(8)` and `real*8` are not in the standard: `real64` of `iso_fortran_env`. Options such as `-fdefault-real-8` change the libraries' interfaces too.
- Compare with a tolerance relative to the size: `abs(a - b) <= tol * max(abs(a), abs(b))`.
- The product of two default integers overflows before it goes into `int64`: `int(n, int64) * n`.
- `-Ofast` and `-ffast-math` change the order of the sums and make `ieee_is_nan` useless.

## Arrays and memory
kind: performance
when: allocate, allocatable, pointer, do concurrent, dimension, reshape, contiguous, matmul, stack, target, assumed shape
- The first index changes in the inner loop: `do j … do i … a(i, j)`.
- `allocatable`, not `pointer`: it frees itself at the end of the procedure and cannot be lost. `allocate(a(n), stat=ierr, errmsg=msg)`, and look at `ierr`.
- `a(:, 1:n:2)` given to an old routine is copied in and out. `contiguous` where it matters; `-Warray-temporaries` in gfortran shows them.
- Big automatic arrays go on the stack and the program dies at the entrance: `allocatable`, or `-heap-arrays` in Intel.
- `a = b + c` with an `allocatable` left side takes the new shape; `a(:) = …` keeps the old one and does not check.

## Errors and files
kind: errors
when: open(, read(, write(, iostat, iomsg, stat, stop, error stop, inquire, newunit, format, unformatted
- `open(newunit=u, file=f, status="old", action="read", iostat=ios, iomsg=msg)`: fixed unit numbers clash. Without `iostat` an error ends the program, with it and without an `if` nobody sees it.
- `ios < 0` is the end of the file (`is_iostat_end(ios)`), `> 0` an error.
- `error stop "…"` ends with a code that is not 0; plain `stop` with 0, and the script goes on.
- `****` in the output is a number too long for its format: `g0`, or `es16.8`.
- Unformatted files have marks between records and depend on compiler and machine: `access="stream"`, or HDF5 and NetCDF.

## Many threads
kind: concurrency
when: omp, parallel do, private, reduction, do concurrent, mpi, save, coarray, threadprivate, shared
- A variable with a value in its declaration, `integer :: n = 0`, is `save`: it keeps the value at the next call, and is shared among threads. Give the value in the body.
- `!$omp parallel do default(none) shared(…) private(…) reduction(+:s)`: with `default(none)` the compiler asks for each one.
- `do concurrent` is a promise that the turns are independent, not a request for threads.
- With MPI the count and the type must match on the two sides; use `mpi_f08`, which checks them. A non-blocking buffer is not touched until `MPI_Wait`.

## Checks and tests
kind: testing
when: gfortran, ifx, flang, fpm, -fcheck, -Wall, test-drive, pFUnit, f2py, bind(C), iso_c_binding
- In test: `gfortran -g -Wall -Wextra -fcheck=all -fbacktrace -ffpe-trap=invalid,zero,overflow -finit-real=snan`; `ifx -g -traceback -check all -fpe0`. Bounds are not checked otherwise.
- Results with a tolerance, against a case with a known solution, and with two compilers: they find different faults.
- `fpm test` with `test-drive`, or pFUnit. Tests with n = 0, n = 1 and a singular matrix.
- With C: `bind(C)`, kinds of `iso_c_binding`, `value` for arguments by value, and texts ended by `c_null_char`.

## Security
kind: security
when: execute_command_line, call system, get_command_argument, get_environment_variable, read(, character(len=, allocate
- `execute_command_line("cp " // trim(f) // …)` goes through the shell: only names checked letter by letter.
- A size read from a file is tested before `allocate` and before it is used as an index: without checks on, the program reads and writes beyond.
- Arguments longer than the variable are cut: ask the length first, `call get_command_argument(1, length=n)`.

## Where people go wrong
kind: pitfalls
- `.and.` may compute both sides: `if (present(x) .and. x > 0)` breaks. Two `if`, one inside the other. The same with `allocated(a)`.
- An argument passed twice, once to be changed (`call f(a, a)`), is forbidden, and nobody says so.
- `character` is filled with blanks: `trim`, `len_trim`; `character(len=:), allocatable` for a length not known.
- `x**(1/3)` is `x**0`.
