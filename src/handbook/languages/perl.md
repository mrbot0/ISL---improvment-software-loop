---
title: Perl
about: Writing and repairing Perl with strict, checked calls, safe opens and queries, on programs that are often twenty years old.
language: perl
checked: 2026-12
versions: 5.44 is the newest (2026); only 5.44 and 5.42 get repairs. Many servers have 5.16 to 5.36: look at `use v5…`, `requires 'perl'` in cpanfile and `perl -v` where it runs.
---
Perl forgives nearly everything unless told not to: names written wrong, calls that failed, numbers that are not numbers. Most Perl
met today is old and works; the aim is to repair it with few changes and a test beside, not to write it again.

## How Perl is written now
kind: idiom
- `use strict; use warnings;` in every file. `use v5.36;` gives both, `say` and signatures, but asks for that version: not in a file that runs on older servers.
- `my` in the smallest block. No `$a` or `$b` as names of your own: they belong to `sort`.
- Signatures `sub ship ($order, %opt) { … }` (5.36+ without a warning); before, `my ($order, %opt) = @_;` in the first line. No prototypes in their place.
- References with arrows, `$x->{items}[0]`, and `$ref->@*` (5.24+) for the whole list.
- Objects with what the project uses (Moo, Moose, `bless`). `use feature 'class'` (5.38+) is still experimental.
- `foreach my $x (@list)` and `map` when the result is used. `unless` never with `else`.
- `perltidy` and `perlcritic` with the files of the project; do not tidy lines you are not changing.

## Errors
kind: errors
when: or die, eval {, $@, $!, open(, close(, Try::Tiny, autodie, croak, confess, try {, $?
- `open(my $fh, '<:encoding(UTF-8)', $path) or die "open $path: $!";`, or `use autodie;`, which does it for all. Of a written file check `close` as well: a full disk shows there.
- `or` and not `||` after a call without brackets: `open my $fh, '<', $p || die` never dies.
- `eval { risky(); 1 } or do { my $e = $@ || 'unknown'; … };`: looking only at `$@` fails when a destructor has emptied it. Or `Try::Tiny`, where `return` leaves only the block; or `use feature 'try'` (5.34+, without a warning from 5.40).
- `croak` of `Carp` in a module: it names the line of who called. An object or a hash in `die` for errors to be told apart.
- After `system` look at `$? >> 8`; `$? == -1` means that it never started.

## Text, numbers and context
kind: data
when: scalar, wantarray, split, join, sprintf, decode, encode, utf8, regex, =~, sort, localtime, DateTime, JSON
- The place decides the value: `my ($n) = f()` takes the first, `my $n = @list` the count. In a list of arguments a function that returns an empty list moves all the others: `scalar f()`.
- `==` for numbers, `eq` for text: `"abc" == 0` is true, with a warning only. `sort` alone sorts as text: `sort { $a <=> $b }`.
- Decode on entering, encode on leaving (`Encode`, layers of `open`). `use utf8;` only says that the source is UTF-8. JSON: `decode_json` wants bytes, `from_json` characters.
- In regular expressions `$` also accepts a final new line: `\A … \z` to check a whole value; `\d` takes digits of other alphabets, `/a` or `[0-9]`. Look at `$1` only if the match succeeded: otherwise it holds the one before.
- `localtime` gives month from 0 and year from 1900: `Time::Piece`, or `DateTime` for zones. Money in whole cents.

## Security in Perl
kind: security
when: system, exec, open, eval, SELECT, DBI, prepare, do(, CGI, param, Storable, rand, unlink, backtick, qx, Digest::MD5, LWP, YAML
- `open` with three arguments, always: with two, a name such as `rm -rf x |` or `>file` is an order.
- `system('convert', $in, $out)` with a list uses no shell; one string, backticks and `qx` do. To read the output: `open(my $p, '-|', 'git', 'log', $ref)`.
- DBI: `$dbh->prepare('… WHERE id = ?')`, `execute($id)`, with `RaiseError => 1`. Names of columns from a hash written in the code.
- `eval "$text"`, `require $name`, `->$method()` and `(?{ })` with outside text let others choose. `Storable` and `YAML::Load` with objects on outside data: JSON.
- `param('x')` of CGI in a list gives as many values as the client wants, and slips keys into a hash: `scalar param('x')`.
- `Crypt::URandom` or `/dev/urandom` for tokens, never `rand`. Passwords with bcrypt or argon2. `-T` on scripts that run with the rights of others.
- `LWP` with `verify_hostname` left on and `timeout` given.

## Tests and tools
kind: testing
when: Test::More, prove, is_deeply, ok(, done_testing, cpanfile, Makefile.PL, cpanm, carton, dist.ini, Test2, perlcritic
- `perl -c file.pl` compiles without running (except the `BEGIN` and `use`). Then `prove -lr t/`, `perlcritic --gentle`.
- `Test::More` or `Test2::V0`: `is($got, $want, 'what it says')`, `is_deeply`, `done_testing;`. A test that dies half way without a plan is noticed only with `done_testing`.
- An old script without tests: move the body into `sub main { … } main() unless caller;`, so that a test can load it with `require`, and fix the present output before touching anything.
- Dependencies in `cpanfile`, installed apart with `carton` or `cpanm -L local`, never in the Perl of the system.
- Measure with `Devel::NYTProf`; coverage with `Devel::Cover`.

## Where people go wrong
kind: pitfalls
- `exists $h{a}{b}` creates `$h{a}`: test the outside first.
- `my $x if $cond;` keeps the old value between calls: `my $x; $x = … if $cond;`.
- `foreach` gives the element itself: changing `$_` changes the list. A `while (<$fh>)` inside a function that does not say `local $_` breaks who called it.
- `@list[0]` is a piece, `$list[0]` an element. `my ($x, @rest, $y)`: `@rest` takes everything.
- `if (@found = f())` and `if ($x = 1)`: an assignment. `return undef;` in a list is one element, that is, true: `return;`.
- Hashes come out in another order at each run: `sort keys %h`.
- `local $/;` to read a whole file goes in a block, otherwise it holds for all.
- 5.38 to 5.42: `given`, `when` and `~~` are discouraged but still there; with `use v5.42` they are off, and so is `'` between names of packages. 5.44: `goto` into a loop is an error.
