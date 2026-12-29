---
title: Command and argument injection
about: Values from outside inside a command line or a list of arguments: how to see it, how to start programs safely, how to prove it.
group: injection
cwe: 78, 77, 88
owasp: A05:2025
checked: 2026-12
---
A shell reads a line and decides by itself where a command ends and another begins. A value joined into that line takes part in the
decision. Without a shell there is a second fault, seen less: the value is one argument, but the program reads it as an option.

## What goes wrong
kind: danger
- With a shell: whoever controls the value runs any command with the rights of the process, reads its environment (keys and passwords of other services) and moves on from there.
- Without a shell: a value that starts with `-` becomes an option. Many common programs have options that write a file, load a configuration or start another program: `git`, `ssh`, `tar`, `rsync`, `find`, `curl`, `ffmpeg`, `zip`, ImageMagick.
- The name of the program, its working folder, or the name of an environment variable (`PATH`, `LD_PRELOAD`, `NODE_OPTIONS`, `GIT_SSH_COMMAND`) chosen from outside is as bad as the whole line.
- An answer that shows nothing does not help: a delay or a request towards the outside tells the attacker that it worked.
- Severity: critical when the value comes from a request, a webhook, the name of an uploaded file, a branch or a tag. High when it needs an account. Low in a tool that a person runs on their own machine with their own values.

## How to recognise it in the code
kind: signs
when: child_process, execSync, exec(, spawn(, spawnSync, shell: true, shell=True, os.system, os.popen, subprocess, create_subprocess_shell, exec_command, Runtime.getRuntime, ProcessBuilder, Process.Start, ProcessStartInfo, exec.Command, shell_exec, passthru, proc_open, popen, escapeshellcmd, Open3, IO.popen, Invoke-Expression, Command::new, xp_cmdshell, System.shell, eval
- A line of command built with interpolation or `+`, then given to a function that takes one text.
- The shell called by hand: `sh -c`, `bash -c`, `cmd /c`, `powershell -Command`, with a variable after it. A list of arguments does not help there: the third element is again a program in the language of the shell.
- A list of arguments where one element comes from outside and nothing stops it from starting with `-`.
- Quotes put around the value by hand: `"${name}"` in double quotes still runs `$(…)` and backticks, and a quote in the value closes it.
- Commands on another machine: `ssh host cmd`, paramiko, fabric, `docker exec … sh -c`, `kubectl exec`. With ssh the other side always has a shell, also when this side used a list.
- On Windows, `.bat` and `.cmd` files are read by `cmd.exe`, which parses the arguments again by its own rules: a list is not enough.
- Values that nobody thinks of as input: names of files in a folder, branch names, tags of images, the subject of a mail, fields of a JSON written by another service.

## The safe way
kind: safe
when: execFile, spawn, subprocess.run, shlex, quote, escapeshellarg, ArgumentList, ProcessBuilder, exec.Command, Open3, arguments, command line
- First ask whether the program is needed: a library for git, archives, images, DNS or mail has no command line to break.
- Otherwise: a fixed program with its full path, a list of arguments, no shell.
- Stop options: put `--` before the values, if the program honours it (`git` has `--end-of-options` as well), and refuse values that start with `-`. For files, pass a path that starts with the folder: `./name` or an absolute one.
- Check the value against what it must be: a host name, a number, a word of a fixed list. A check comes in addition to the list of arguments, not in its place.
- Give time and size limits, a working folder of your own, and a small environment made on purpose: the child inherits every secret of the parent otherwise.
- Pipes and redirections: connect the processes in the code, or write the output to a file from the code, instead of asking a shell to do it.
- If a shell cannot be avoided, the script is a constant and the values arrive as positional arguments: `sh -c 'grep -- "$1" file' sh VALUE`, always with the double quotes.

### for: javascript, typescript
```js
import { execFile } from 'node:child_process';
execFile('/usr/bin/git', ['log', '--oneline', '--end-of-options', branch], { timeout: 10_000, maxBuffer: 1 << 20, env: { PATH: '/usr/bin' } }, done);
```
`exec` and `execSync` always start a shell; `spawn` and `execFile` do so with `shell: true`, which joins the arguments without quoting (deprecated with a list since Node 24). Current versions of Node refuse to start `.bat` and `.cmd` without a shell: call the program behind the script (`node path/to/cli.js`), do not switch the shell on. The `$` of zx and Bun quotes its values, but does not stop a leading `-`.

### for: python
```python
subprocess.run(["/usr/bin/git", "log", "--end-of-options", branch], check=True, timeout=30, env={"PATH": "/usr/bin"})
```
Never `shell=True` with a variable. `shlex.quote` is for POSIX shells only, not for `cmd.exe`; `shlex.split` on a line that already contains the value repairs nothing. `create_subprocess_exec`, not `create_subprocess_shell`. With paramiko, `exec_command` takes one text for a remote shell: `shlex.quote` on every value.

### for: java, kotlin, scala, groovy
```java
var p = new ProcessBuilder("/usr/bin/git", "log", "--end-of-options", branch).directory(work).redirectErrorStream(true).start();
```
`Runtime.exec(String)` uses no shell but cuts the text at spaces, so a value with a space becomes two arguments (deprecated since Java 18). Clear `environment()` of what the child does not need, read the output, use `waitFor(timeout, unit)`. In Groovy and Scala, `"cmd $v".execute()` and `s"cmd $v".!` cut the text in the same way: use a list.

### for: csharp, fsharp, vbnet
```csharp
var info = new ProcessStartInfo("/usr/bin/git") { UseShellExecute = false };
foreach (var a in new[] { "log", "--end-of-options", branch }) info.ArgumentList.Add(a);
```
`Arguments` is one text and has to be quoted by hand: use `ArgumentList` (.NET Core 2.1+). `UseShellExecute = true` with a value from outside opens whatever Windows associates to it, addresses and programs included.

### for: go
```go
cmd := exec.CommandContext(ctx, "/usr/bin/git", "log", "--end-of-options", branch)
```
There is no shell unless you name one: look for `"sh", "-c"` and `"cmd", "/C"`. Set `cmd.Env`; when it is nil the child gets the whole environment.

### for: php
```php
$p = proc_open(['/usr/bin/git', 'log', '--end-of-options', $branch], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
```
The list form exists since 7.4 and uses no shell. `exec`, `shell_exec`, `system`, `passthru` and backticks always have one: `escapeshellarg` on every value, one by one. `escapeshellcmd` lets new arguments in and is not a protection. The fifth parameter of `mail()` is a command line too.

### for: ruby
```ruby
out, status = Open3.capture2e("/usr/bin/git", "log", "--end-of-options", branch)
```
`system`, `exec`, `spawn` and `Open3` with one single string can use the shell, with several arguments they do not. Backticks and `%x` take one string. Before Ruby 4.0 `Kernel#open`, `URI.open` and `IO.read` start a program when the text begins with `|`: use `File.open` and `URI.parse(u).open`.

### for: shell, powershell
Quote every expansion, `"$var"`, and use `--`. No `eval`, no command kept in a variable: use an array, `"${args[@]}"`. Use `find … -print0 | xargs -0`, or `find … -exec … {} +`. In PowerShell, no `Invoke-Expression`; call `& $exe @arguments` with an array.

### for: rust, c, cpp
`Command::new(p).arg(v)` uses no shell; `sh -c` with `format!` does. In C replace `system` and `popen` with `posix_spawn` or `fork` and `execve`, with a fixed path and an environment made on purpose.

## How to prove it
kind: check
when: test, security, injection, subprocess, child_process
- Replace the program with a small one that prints its arguments one per line. Send `a b`, `a; echo INJECTED`, `$(echo INJECTED)`, `a & echo INJECTED`, a quote, a new line: each has to arrive as one argument, unchanged, and the word must never appear alone on a line.
- Send `--help` and `-x`: they have to be refused, or to arrive after `--` and be taken for a name.
- Run the test on the system of production and, if Windows is supported, there as well.
- Search the whole project for the functions that take one text and for `shell` options: scripts of deployment, tasks of the build and test helpers included.
- Look at the environment that the child receives: no keys of the database or of the cloud unless it needs them.
- Repair by going from a text to a list. Do not add a filter of forbidden characters: it breaks good names and leaves holes.

## What looks like it and is not
kind: not
- A command line made only of constants of the code, even with a shell.
- A list without a shell where the value comes after `--`, or is a number converted before, or is one of a fixed list.
- Scripts of the project run by developers with their own arguments: a remark for robustness, not a vulnerability. In a pipeline, where the value may come from the title or the branch of a contribution, it is one.
- Database methods called `exec` or `execute`, and `exec` of a regular expression: they start no program.
