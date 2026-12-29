---
title: Local tools and environment
about: From the copy of a repository to a running program: versions, configuration, local services, scripts that last, and equal results on every machine.
checked: 2026-12
---
Who arrives should have the program running within a quarter of an hour, with one command. What prevents it is always the same: a
version not written, a variable known by heart, a service already running on the machine of who wrote the instructions.

## From the copy to running
kind: tooling
when: setup, install, bootstrap, onboarding, .nvmrc, .tool-versions, mise.toml, devcontainer, flake.nix, rust-toolchain, global.json, .python-version, packageManager
- One command does all (`make setup`, `./setup`, `npm run setup`), can be run again without harm, says what it is doing, and ends by saying how to start.
- Versions written where tools read them, in one place: `.nvmrc`, `.python-version`, `rust-toolchain.toml`, `global.json` (.NET), the `toolchain` line of `go.mod`, or one file for all with mise or asdf. The pipeline reads the same file.
- `packageManager` in `package.json` fixes npm, pnpm or Yarn. Corepack is no longer included in Node from version 25: install it, or say how else to have that version.
- Check before working: a script that looks at versions, free ports, Docker running, disk, and for each missing thing says the command that puts it right. “command not found” in the middle of an installation is not a message.
- Nothing global and nothing with `sudo`: tools in the project (`npx`, `uv run`, `go tool`, `dotnet tool` with its manifest).
- Installations from the lock file, never from the ranges.
- A development container or Nix pays when the project needs system libraries or several languages. For a single language with a lock file it is a weight.
- The proof: a clean container or a new account, copy, the command, tests green. Put it in the pipeline once a week, because it breaks without anybody noticing.

## Configuration and secrets
kind: security
when: .env, .env.example, dotenv, environment, process.env, os.environ, config, secret, credentials, direnv, API_KEY, DATABASE_URL
- `.env.example` in the repository with every variable, a comment, and values that work locally. `.env` in `.gitignore`. A test compares the names used in the code with those in the example.
- At the start read all, check type and presence, and stop with one message that lists all that is missing. Not the first `undefined` an hour later.
- Defaults only for what is harmless and local. For a secret never a default: `SECRET=changeme` ends in production.
- Local programs listen on `127.0.0.1`, not on `0.0.0.0`, which everybody on the same wireless network can reach.
- By default nothing points to production. A command that touches it wants the name of the environment written each time, shows where it is about to act, and asks.
- True secrets come from a store (the one of the cloud, a password manager with a command line), not by chat. If one got into git it is to be changed: removing it from the history is not enough.
- Several copies at the same time: ports, names of databases and of containers come from a variable.

## Databases and services on your own machine
kind: resources
when: docker-compose, compose.yaml, compose.yml, services:, healthcheck, volumes, seed, postgres, redis, ports, localstack, mailpit, fixtures
- Same major version as in production, written (`postgres:18`, not `latest`).
- `healthcheck` on the service and `depends_on: condition: service_healthy` on who uses it: “started” is not “ready”, and that is a frequent reason why the first start fails.
- Ports only for yourself: `127.0.0.1:5432:5432`. A plain `5432:5432` opens the database to the network, and Docker goes past many firewalls.
- One command to begin again from zero: delete the volume, create, migrate, fill. Without it everybody has another state.
- Data for trials: made up, always the same, few but complete (a user for each role, an order in each state, a long name, an old date). Never a copy of production.
- What cannot run locally gets a small fake: a server that catches mails (Mailpit), a store compatible with S3, the test mode of the payment service. A switch says clearly which one is in use.
- The services in containers and the program outside is often the quickest arrangement: reload and debugger work as usual.

## Scripts that last
kind: idiom
when: #!/bin/bash, #!/bin/sh, set -e, bash, script, .sh, .ps1, powershell, trap, mktemp, argparse, curl, rm -rf, xargs
- Over a hundred lines, or with data structures and JSON, use the language of the project and not the shell: it can be tested and works on every system.
- Each script says what it does with `--help`, has `--dry-run` if it changes or deletes something, gives 0 only if all went well, writes messages on the error output and results on the standard one.
- It works from any folder and with spaces in the names. It leaves nothing behind when interrupted.
- It can be run twice: “create if missing”, not “create”.
- Before deleting check that the variable is not empty and that the path is the expected one: `rm -rf "${DIR:?}/build"`.
- No `curl … | sh`: download a fixed version, check its hash, then run it.

### for: shell
- `set -euo pipefail` at the top in bash; it does not see an error inside `if`, before `&&`, or in `local x=$(cmd)`: declare first, assign after.
- `"$var"` and `"$@"` always in quotes; `cd "$(dirname "$0")"`; `tmp=$(mktemp -d)` with `trap 'rm -rf "$tmp"' EXIT`.
- `#!/bin/sh` has no arrays, no `[[`, no `pipefail` everywhere. macOS has bash 3.2 and BSD tools: `sed -i` wants another argument, `date -d` and `grep -P` are missing.
- `shellcheck` in the pipeline finds most of this.

### for: powershell
- `$ErrorActionPreference = 'Stop'` holds for cmdlets, not for programs: look at `$LASTEXITCODE` after each, or `$PSNativeCommandUseErrorActionPreference = $true` (7.4+).
- `Set-StrictMode -Version Latest`; `$PSScriptRoot` for paths and `Join-Path`; say `-Encoding utf8`, because Windows PowerShell 5.1 writes something else by default.
- `Test-Path` before `Remove-Item`, and `-WhatIf` support with `[CmdletBinding(SupportsShouldProcess)]`.

## Tasks and checks
kind: tooling
when: Makefile, justfile, Taskfile, package.json, scripts, pre-commit, husky, lefthook, lint-staged, editorconfig, prettier, lint, format
- A few names equal in all the projects of the team: `setup`, `dev`, `test`, `lint`, `format`, `build`, `reset`. The tool matters less than the names; use the one that is already there.
- The pipeline calls the same commands. If it has its own, “green here and red there” is certain.
- Checks before a commit: only the files changed, under five seconds, and only what corrects itself or is certain. Long tests there make people pass over them with `--no-verify`.
- `.editorconfig` and the formatter with its configuration in the repository, with a fixed version: two versions of a formatter fight in every diff.
- In a `Makefile` lines begin with a tab, each line is another shell, and names that are not files go in `.PHONY`.
- The configuration for the editor in the repository: only what everybody needs (recommended extensions, how to start the debugger).

## Works here and not there
kind: pitfalls
when: windows, macos, linux, wsl, CRLF, .gitattributes, arm64, amd64, locale, case-sensitive, PATH, permission, chmod, platform
- Line ends: a script with CRLF gives “bad interpreter” or `\r: command not found`. `.gitattributes`: `* text=auto`, `*.sh text eol=lf`, `*.ps1 text eol=crlf`.
- Capital letters in names: `import './User'` with a file `user.ts` works on Windows and macOS and fails on Linux.
- Paths: build them with the library, no `/` or `\` by hand, no `/tmp`, no `~` that only the shell understands; on Windows over 260 characters can fail.
- Processor: images and native packages for arm64 and amd64. An image built on a new Mac does not start on an ordinary server: `--platform linux/amd64`.
- Locale and time zone of the machine: sorting, decimals, days. Try with `TZ=UTC` and with another one.
- State left behind: an old build, a cache, a global package, a variable set years ago, a container of another project on the same port. Reset, then look for the fault.
- In the pipeline there is no terminal, no colour, no home with your configuration, fewer cores, less memory.
- To find it: the same commands in a clean container of that system, then compare versions and variables side by side.

## Quick to try
kind: performance
when: watch, hot reload, hmr, nodemon, vite, incremental, cache, turborepo, nx, ccache, sccache, volume, bind mount, inotify
- Measure from saving to seeing: under a second for a screen, under five for a test. It is done two hundred times a day.
- Run only the tests touched by the change while writing, all of them before pushing.
- Files shared between Windows or macOS and a Linux container are slow: keep `node_modules` and the like in a volume, and with WSL keep the project in its own file system and not under `/mnt/c`.
- If changes are not seen inside a container or WSL, events of files do not cross that border: put the project inside, or ask the watcher to poll. “No space left” with a free disk is the limit of inotify: raise `fs.inotify.max_user_watches`.
- The key of a build cache has the tool version, the lock file, the configuration and the variables that count. One that forgets something gives old results without a word: always have the command that empties it.
- Exclude folders of build and packages from the antivirus and from the search of the editor.
