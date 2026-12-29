---
title: MATLAB
about: MATLAB functions that check their inputs, do not depend on the workspace of who wrote them and can be tested without the desktop.
language: matlab
checked: 2026-12
versions: Two a year, a in spring and b in autumn; R2026b is the newest. arguments blocks need R2019b, buildtool R2022b, implicit expansion R2016b. Ask with isMATLABReleaseOlderThan or version.
---
MATLAB works on whole matrices and forgives a lot: two vectors of the wrong shape make a matrix, integers stop at their limit, a script
uses what another left in the workspace. The faults are results of the wrong size or the wrong type, found much later.

## How it is written
kind: idiom
when: function, arguments, script, clear, clc, close all, string, cell, table, struct, nargin
```matlab
function y = scale(x, opts)
    arguments
        x (:,1) double {mustBeFinite}
        opts.Factor (1,1) double = 1
    end
    y = x .* opts.Factor;
end
```
- Functions, not scripts: a script reads and writes the variables of who calls it. No `clear all`, which also throws away compiled code and breakpoints.
- `arguments` in place of `nargin` and `inputParser`. A size `(:,1)` turns a row into a column by itself.
- `"text"` (string) for new code, `'text'` is a row of letters. `table` with names in place of matrices with numbered columns; `datetime` in place of `datenum`.
- `numel(x)` or `size(x, 1)`, not `length(x)`, which is the longest side. `isfile`, `isfolder`, not `exist`.
- Paths with `fullfile`; no `cd` and no `addpath` in functions: a Project (`.prj`) sets the path.

## Shapes and types
kind: types
when: .*, int32, uint8, single, logical, strcmp, isempty, isequal, squeeze, sum(, any(, all(
- A row plus a column gives a full matrix, without an error (R2016b+). Fix the shape at the entrance: `x = x(:)`.
- `*` is of matrices, `.*` of elements. `'` turns and also conjugates complex numbers: `.'`.
- `sum`, `mean`, `max`, `any` go along the first side that is not 1: with one row alone the result changes meaning. Say it: `sum(A, 1)`.
- Integers do not wrap, they stop: `uint8(200) + 100` is 255, `uint8(3) - 5` is 0. Pictures: `double(img)` or `im2double` before the arithmetic.
- An integer with a double gives an integer, rounded: `int32(5) / 2` is 3.
- Text with `strcmp` or `isequal`; `==` on two `char` of different length raises. `if x` with an array is true only when all its elements are, and `[]` is false.
- Doubles: `abs(a - b) <= tol`, not `==`.

## Errors and things to close
kind: errors
when: try, catch, error(, MException, rethrow, fopen, fclose, onCleanup, warning(, lasterr, assert
- `error("shop:badPrice", "Price %g is negative", p)`: with an identifier, so that it can be recognised by `ME.identifier`.
- `catch ME`, then `rethrow(ME)` for what you did not expect. An empty `catch` hides also a wrong name.
- `fopen` does not raise: it returns -1. `[fid, msg] = fopen(f, "r", "n", "UTF-8"); assert(fid ~= -1, msg)`.
- `c = onCleanup(@() fclose(fid));` closes on an error and at Ctrl-C too. Give it a name: in `ans` it is overwritten, and runs too early.
- `matlab -batch "main"` ends with a code different from 0 on an error; `-r` does not, and waits.

## Speed
kind: performance
when: zeros(, end+1, parfor, profile, timeit, inv(, cellfun, arrayfun, sparse, repmat, gpuArray
- `x(end+1) = v` in a loop copies each time: `x = zeros(n, 1)` before it.
- `A \ b`, never `inv(A) * b`: quicker and more exact. If it warns that the matrix is close to singular, the result is not to be used.
- Columns first: in the inner loop the first index changes.
- `cellfun` and `arrayfun` are loops, not vector operations. Loops are compiled: write the clear one and measure with `timeit`.
- `parfor` only with independent turns. A variable assigned whole inside it is lost, `s = s + x` is accepted as a sum. The first start costs seconds.
- A function that changes `x` and returns it as `x` avoids a copy: `x = f(x)`.

## Tests and tools
kind: testing
when: matlab.unittest, runtests, verifyEqual, buildtool, codeIssues, checkcode, mlx, TestCase
- Tests in classes `< matlab.unittest.TestCase`, with `testCase.verifyEqual(a, b, "AbsTol", 1e-9)`: without a tolerance doubles must be equal to the last bit, and the type must be the same.
- `results = runtests("tests"); assertSuccess(results)` in CI, or `buildtool test` with `buildfile.m`.
- `codeIssues` (R2022b+) or `checkcode` on the whole folder. `%#ok<CODE>` only with the code.
- `.mlx`, `.slx` and `.mat` are binary: git does not show what changed. The code that counts goes in `.m`.
- Every toolbox used is one more licence: `matlab.codetools.requiredFilesAndProducts("main.m")` lists them.

## Security
kind: security
when: eval, evalin, assignin, str2num, feval, load, system(, fetch, exec, webread, str2func, weboptions
- `eval`, `evalin`, `str2func`, and `str2num` as well, run the text they get: `str2double` for numbers, `s.(name)` for names, after `isvarname`.
- `load(f)` puts in the workspace whatever the file has, over your variables too: `S = load(f, "x")`. A `.mat` with objects runs the code of their classes: from strangers, only text or HDF5.
- `system("cmd " + file)` goes through the shell: refuse names with characters outside a list.
- SQL with `databasePreparedStatement` and `bindParamValues`, not with `sprintf`.
- No passwords in the code: `getSecret` (R2024a+), or variables of the environment.

## Where people go wrong
kind: pitfalls
- `i` and `j` are the imaginary unit until somebody uses them in a loop: write `1i`.
- A variable called `sum`, `max` or `table` hides the function: “Index exceeds the number of array elements”.
- `[a b]` with texts joins letters, `["a" "b"]` makes two elements.
- `1:0.1:2` may lack its last point: `linspace`.
- `NaN == NaN` is false: `isnan`; `mean(x, "omitnan")`.
- Copies of a class that derives from `handle` are the same object.
- Two files with the same name in the path: `which -all name` says who wins.
