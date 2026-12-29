---
title: Shell
about: Scripts for sh and bash, and Makefiles, that stop when something fails and stand names with spaces, on Linux and on macOS.
language: shell
checked: 2026-12
versions: bash 5.3 is the newest; macOS still ships 3.2, Alpine and Debian have a small sh. Read the first line of the script before using anything marked bash.
---
The shell goes on after an error, splits every value at the spaces, and gives most mistakes no message. A script is right when it is
right also with an empty variable, a name with a space, and a command that fails in the middle.

## How a script starts
kind: idiom
when: #!/bin/bash, #!/bin/sh, #!/usr/bin/env bash, main, getopts, usage, source, readonly, local
```bash
#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
```
- The first line decides the language: with `#!/bin/sh` there are no arrays, `[[ ]]` or `<( )`. `sh script.sh` ignores that line, and a script for bash breaks.
- Functions, with `local` variables: without it every variable is of the whole script. At the end `main "$@"`: a file cut in half while it is downloaded then does nothing.
- `$(…)`, not backquotes; `printf '%s\n' "$x"`, not `echo "$x"`, which changes with `-n`, `-e` and backslashes.
- `[[ … ]]` in bash, `[ … ]` in sh. Numbers with `(( a > b ))` or `-gt`: `[[ 10 < 9 ]]` compares letters, and is true.
- Messages for people on stderr: `echo "missing file: $f" >&2`; stdout is for the result that others read.
- More than about two hundred lines, tables of data, JSON put together by hand: time for another language. Read and write JSON with `jq`.

## Quotes and expansions
kind: types
when: $1, $@, $*, "$@", ${, IFS, eval, *.txt, glob, nullglob, read
- Quote every expansion: `"$x"`, `"$(cmd)"`, `"${a[@]}"`. Without quotes the value is split at spaces and `*` becomes the names of the files.
- `"$@"` passes the arguments as they came. `$*` and `$@` without quotes break them.
- `${x:?message}` stops if it is empty or missing: put it where an empty value does damage, `rm -rf -- "${build_dir:?}/cache"`. `${x:-default}` for a value that may be missing.
- A pattern that finds nothing stays as it is written: `for f in *.log` runs once with `*.log`. In bash `shopt -s nullglob`; in sh `[ -e "$f" ] || continue`.
- Do not go through the output of `ls`: `for f in ./*`, with `./` so that a name that begins with `-` is not an option.
- Pieces of a value without calling `sed`: `${p##*/}` name of the file, `${p%/*}` its folder, `${f%.*}` without extension.
- Inside `[[ $x == $y ]]` the right side without quotes is a pattern. A regular expression goes in a variable: `[[ $x =~ $re ]]`.
- `$(( 08 ))` is an error, because a zero in front means octal: `$(( 10#$x ))`.

## Where set -e does not stop
kind: errors
when: set -e, set -euo pipefail, set -o errexit, pipefail, || true, $?, exit, if !, errexit, trap ERR
- `set -e` is off inside whatever is tested: `if f; then`, `f || …`, `f && …`, `! f`. All the commands of `f`, except the last, may fail unseen, even if `f` repeats `set -e`. Inside such functions write `cmd || return 1`.
- `local x=$(cmd)`, `export x=$(cmd)`, `readonly x=$(cmd)` lose the error. Two lines: `local x; x=$(cmd)`.
- In bash `$(…)` does not take over `-e`: `shopt -s inherit_errexit` (4.4+). A failure inside `<(cmd)` is never seen.
- `pipefail` sees the failure in the middle of a pipe, and also harmless ones: `yes | head -1` gives 141. Only bash and recent sh have it.
- `(( i++ ))` ends with 1 when the old value is 0, and stops the script: `i=$((i + 1))`. `grep` that finds nothing gives 1, `diff` too: `n=$(grep -c x f || true)` hides a missing file also; better `if grep -q x f; then`.
- Keep the code: `rc=0; cmd || rc=$?`. After an `if` or an `echo`, `$?` is of that one.
- `cd dir || exit 1` where `-e` is not on: otherwise the next `rm` runs in the wrong folder.
- `trap 'echo "line $LINENO: $BASH_COMMAND" >&2' ERR` with `set -E`, otherwise functions do not have it.
- GitHub Actions runs a step with `bash -e` only; `shell: bash` written out adds `pipefail`.

## Temporary files, traps, background jobs
kind: resources
when: trap, mktemp, /tmp, EXIT, SIGTERM, wait, $!, kill, flock, nohup, exec, timeout
- `tmp=$(mktemp -d)` and at once `trap 'rm -rf -- "$tmp"' EXIT`, in single quotes. A second `trap … EXIT` replaces the first: one cleaning function for everything.
- In bash EXIT runs also at Ctrl-C and TERM; in dash it does not: add `trap 'exit 130' INT; trap 'exit 143' TERM`.
- A file that others read is written beside its place and moved: `cmd > "$out.tmp" && mv -- "$out.tmp" "$out"`. `sort f > f` empties `f` before reading it.
- Jobs in the background: keep `$!` and do `wait "$pid"` for each. `wait` alone always gives 0, and the failures are lost.
- Many at once with a limit: `xargs -0 -n 1 -P 4`; it ends with 123 if one failed.
- One copy at a time: `exec 9>/run/lock/x.lock; flock -n 9 || exit 0`. macOS has no `flock`: `mkdir "$lock"` succeeds for one only.
- A limit for what waits on the network: `timeout 30 cmd`, `curl --max-time 30`.
- The script that starts a service in a container ends with `exec program "$@"`: otherwise the shell stays process 1 and the stop signal never arrives.

## Lists and arrays
kind: data
when: declare -a, declare -A, mapfile, readarray, +=(, ${#, while read, IFS=, find, -print0, xargs
- Options put together in a string break: `args=(--name "$n"); [[ -n $x ]] && args+=(--tag "$x"); cmd "${args[@]}"`. In sh, where arrays do not exist, `set -- "$@" --tag "$x"`.
- With `set -u`, an empty `"${args[@]}"` is an error before bash 4.4: `${args[@]+"${args[@]}"}`.
- Lines in an array: `mapfile -t lines < <(cmd)` (bash 4+); `lines=($(cmd))` splits at spaces and expands `*`.
- Read lines: `while IFS= read -r line; do … done < file`. Without `-r` backslashes vanish; the last line without a newline is lost, unless `|| [[ -n $line ]]`.
- `cmd | while read …` runs in another shell: variables set inside are gone at the end. Feed the loop from `< <(cmd)`.
- `ssh`, `ffmpeg` and others inside such a loop eat its input: give them `< /dev/null`.
- Names of files, which can hold spaces and newlines: `find . -name '*.log' -print0 | while IFS= read -r -d '' f; do … done`, or `find … -exec cmd {} +`.
- `$(cmd)` cuts all the newlines at the end, and bytes that are zero.

## Linux, macOS, Alpine
kind: versions
when: sed -i, date -d, date -v, stat, readlink -f, grep -P, base64, brew, alpine, busybox, dash, Darwin, uname
- Not in sh: `[[`, arrays, `<( )`, `<<<`, `${x//a/b}`, `{1..5}`, `source`, `&>`, `==` inside `[ ]`. `local` is not in the standard, but dash and busybox have it.
- bash 3.2 of macOS has no `declare -A`, `mapfile`, `${x,,}`, `wait -n`, `inherit_errexit`. State the minimum, and check `BASH_VERSINFO` if it matters.
- `sed -i` wants a suffix on BSD: `sed -i.bak … f && rm f.bak` works in both. `\+`, `\|`, `\n` in the replacement are GNU: use `sed -E`, or `perl -pi -e`.
- `date -d '1 day ago'` is GNU, `date -v-1d` BSD. `stat -c %s` GNU, `stat -f %z` BSD: `wc -c < f` works in both.
- Only GNU: `grep -P`, `find -printf`, `base64 -w0` (elsewhere `| tr -d '\n'`), `xargs -r`.
- Alpine has no bash unless it is installed, and its tools are of busybox, with fewer options.
- Files with CRLF give `$'\r': command not found`: `*.sh text eol=lf` in `.gitattributes`.
- `sort`, `[a-z]` and capital letters follow the locale: `LC_ALL=C` when the result is compared or parsed.

## Security in scripts
kind: security
when: eval, curl, wget, sudo, chmod 777, password, token, secret, ssh, bash -c, sh -c, set -x, /tmp, rm -rf
- `eval`, `bash -c "… $x"`, `ssh host "… $x"` run the value as code. Pass it apart: `bash -c 'cmd -- "$1"' _ "$x"`. Over ssh the text is always read again by the other shell: `ssh host "cmd -- $(printf '%q' "$x")"`.
- The same for `find -exec sh -c 'cmd {}' \;`: write `-exec sh -c 'for f; do cmd "$f"; done' _ {} +`.
- `--` before a value that could begin with `-`: `rm --`, `grep --`, `git checkout … --`.
- Arithmetic runs code too: `[[ $x -eq 1 ]]` and `$(( x ))` with `x='a[$(cmd)]'` execute it. Check first: `[[ $x =~ ^[0-9]+$ ]]`.
- A password among the arguments is seen by everybody with `ps`, and `set -x` writes it in the log. Give it by stdin or by a file: `curl --config -`, `--password-stdin`, `umask 077` before the file is made.
- `curl | sh` runs whatever arrives, half files too: download with `curl -fsSL --proto '=https'`, compare the `sha256sum`, then run. Without `-f` a page of error 404 is a success.
- A fixed name in `/tmp` can be prepared by others as a link: `mktemp`.
- In a script that runs as root, set `PATH` and call nothing that other users can write.

## Makefiles
kind: tooling
when: Makefile, make, .PHONY, $(MAKE), $@, $<, $^, .ONESHELL, .SHELLFLAGS, recipe
- Every line of a recipe is a shell of its own: `cd dir` does not last. Join with `&&` and `\`, or use `.ONESHELL:` (3.82+; macOS has 3.81).
- At the top: `SHELL := bash`, `.SHELLFLAGS := -eu -o pipefail -c`, `.DELETE_ON_ERROR:` (the second is 3.82+ too). Without the last one, a file written half way counts as made.
- `$` of the shell is `$$`: `for f in *.c; do echo "$$f"; done`. Recipes begin with a tab.
- Names that are not files go in `.PHONY`, otherwise a folder called `test` means “already done”. A real file never depends on a phony one, or it is made every time.
- `:=` computes once, `=` at every use: `X = $(shell slow)` runs again each time.
- `$(MAKE) -C sub`, never `make -C sub`: only so `-j` and `-n` pass on.
- With `-j` what is not declared as needed is not waited for. A folder is needed only for its existence: `out/x.o: x.c | out`.
- A `-` in front of a command hides its failure. No spaces in names of files: make cannot handle them.

## Checks and tests
kind: testing
when: shellcheck, shfmt, bats, CI, .shellcheckrc, lint
- `shellcheck -x script.sh` in CI, stopped at the first warning; `bash -n` finds only errors of syntax. The ones that count: SC2086 (missing quotes), SC2155 (error lost in `local x=$(…)`), SC2164 (`cd` not checked), SC2046, SC2068.
- Silence one line, with the reason: `# shellcheck disable=SC2086 # split on purpose`. Not a whole file.
- `shfmt -d .` for the form: it reads `.editorconfig`, but no longer if options such as `-i` are on the command line.
- Tests with `bats`: `run ./x.sh "a b"`, then `[ "$status" -eq 0 ]` and `[[ $output == *done* ]]`. Work in `$BATS_TEST_TMPDIR`.
- Replace commands with a folder of small fakes at the head of `PATH`, which write down the arguments they got.
- Cases to try: no argument, a value with space and `*`, a name that begins with `-`, a command in the middle that fails, a second run on what the first left.

## Where people go wrong
kind: pitfalls
- `x = 1` runs the command `x`; `[ $a = b ]` breaks when `a` is empty; `[ $a > 5 ]` writes a file named 5.
- `a && b || c` is not an if: `c` runs also when `b` fails.
- `sudo echo x > /etc/f`: the writing is done by you, not by root. `echo x | sudo tee /etc/f`.
- `cmd > log 2>&1`, in this order: `2>&1 > log` leaves the errors on the screen.
- `cat f | grep x` with `f` missing: without `pipefail` nobody notices.
- `<<EOF` expands `$` and backquotes; `<<'EOF'` leaves the text as it is.
- In cron there is another `PATH`, another folder and `/bin/sh`: full paths, and `%` is written `\%`.
- Scripts run twice: `mkdir -p`, `ln -sfn`, `rm -f`; add a line to a file only if `grep -qxF` does not find it.
