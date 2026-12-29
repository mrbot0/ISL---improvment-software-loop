---
title: Services on Windows and Linux
about: Programs that run with more rights than who uses the machine: permissions of files, accounts, paths, pipes, and how a small fault becomes root or SYSTEM.
group: platform
cwe: 250, 269, 276, 732, 426, 427, 428, 59, 377
owasp: A01:2025, A02:2025, A06:2025
checked: 2026-12
---
A service works with the rights of root or of SYSTEM, and touches files, folders and channels that ordinary users touch too. The fault is almost
always there: something that who has more rights believes, and who has fewer can change.

## What goes wrong
kind: danger
- A user, or a program entered with few rights, becomes master of the machine: it changes a file that the service runs, puts a library where the service looks for it, a link where the service writes.
- A fault of the application (one command, one path) is worth as much as the account it runs with. As root it is the whole machine, as an account of its own it is one folder.
- Configurations and logs that everybody can read: passwords of the database, keys.
- Severity: high as a rule (it takes an account on the machine); critical if the service also listens on the network, or on machines shared by many people. On a container with one process it counts less, not zero.

## How to recognise it in the code
kind: signs
when: chmod, 0777, 777, 0o777, umask, setuid, setcap, sudo, NOPASSWD, sudoers, User=root, ExecStart, systemd, crontab, /tmp/, mktemp, tempnam, LD_PRELOAD, os.chmod, CreateService, New-Service, sc.exe, ServiceBase, LocalSystem, LoadLibrary, CreateNamedPipe, NamedPipeServerStream, ProgramData, icacls, schtasks, Register-ScheduledTask, AlwaysInstallElevated, os.symlink
- A unit without `User=`: it runs as root. `ExecStart` of a script, or in a folder, that others may write. The same for lines of cron and for timers.
- `chmod 777`, `chmod -R a+w`, `Everyone:(F)`, `Users:(M)`; a `.env`, a key or a database created with `0644`.
- Fixed names in `/tmp` or in `C:\Windows\Temp`; a check followed by a use (`exists` and then `open`): in between somebody puts a link.
- `sudo` without a password for a program that can open an editor, a pager, or write files (`vim`, `less`, `tar`, `find`, `systemctl` with a pager), or with `*` in the arguments.
- Programs called by name and not by the complete path by who has more rights; `PATH`, `LD_PRELOAD`, `PYTHONPATH` that pass from the user to the service.
- Windows: the path of the service with spaces and without quotes; folders under `C:\` or `ProgramData` where users may create files, with a service that loads programs or DLLs from there; `LoadLibrary("name.dll")` without a path.
- A task or a service with SYSTEM that runs a file in the folder of a user, or in a share.
- A named pipe, a socket or a port on `localhost` that runs orders without asking who is calling.
- Passwords as arguments: everybody reads them in the list of the processes.

## The safe way on Linux
kind: safe
when: systemd, User=, DynamicUser, NoNewPrivileges, ProtectSystem, CapabilityBoundingSet, umask, install -m, chown, setcap, sudoers, tmpfiles, unix socket, SO_PEERCRED, LoadCredential, /etc/, /var/lib
- An account for each service, without a shell. A port below 1024 with `AmbientCapabilities=CAP_NET_BIND_SERVICE`, not with root.
- Programs and configuration belong to root and are not writable by the service; the service writes only in its own folder of `/var/lib`, `/var/log`, `/run`.
```ini
[Service]
User=shop
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
StateDirectory=shop
CapabilityBoundingSet=
SystemCallFilter=@system-service
LoadCredential=db:/etc/shop/db.cred
```
- `systemd-analyze security shop.service` gives a mark and says what is missing. Add the options a few at a time, with the tests.
- Secret files `0600` from the moment they are created (`install -m 0600`, `umask 077`), not created and then closed.
- Temporary files with `mkstemp` or the equivalent; a folder of its own. In folders that others write, open with `O_NOFOLLOW` and `O_EXCL`, and work on the descriptor (`fstat`, `fchmod`), not on the name.
- A daemon that takes orders on a Unix socket: folder `0750`, group, and `SO_PEERCRED` to know who is calling.
- `sudoers`: complete path and exact arguments, no `*`; better a unit started with a rule of polkit.
- Whoever is in the group `docker` is root: treat it that way.

## The safe way on Windows
kind: safe
when: LocalService, NetworkService, NT SERVICE, gMSA, icacls, FileSecurity, SetAccessControl, DefaultDllImportSearchPaths, LoadLibraryEx, SetDefaultDllDirectories, PipeSecurity, CurrentUserOnly, New-Service, ServiceBase, ProgramData, Program Files, DPAPI, UAC, installer, msi
- Account: `NT SERVICE\name` (virtual) or a gMSA for the network; `LocalSystem` only if a function asks for it, and then written why. `sc.exe privs` for the privileges that are needed.
- Programs in `Program Files`, which users cannot write. Data in a subfolder of `ProgramData` whose rights are set by the installer: by default there users can create files.
- Path of the service between quotes. DLLs with a complete path, `LoadLibraryEx` with `LOAD_LIBRARY_SEARCH_SYSTEM32` or `SetDefaultDllDirectories` at the start.
- A privileged service does not write, delete or move files in folders of the users: junctions and links take it elsewhere. If it has to, it does so impersonating the user.
- Named pipes with rights written (`PipeSecurity`), `FILE_FLAG_FIRST_PIPE_INSTANCE`, and a check of who is at the other end before running an order.
- Secrets with DPAPI, with the scope of the user of the service; not in the registry in the clear, nor in `appsettings.json` readable by all.
- UAC is not a wall between two programs of the same administrator. An installer copies to a protected folder first, and then runs.

### for: csharp, fsharp, vbnet
`[DefaultDllImportSearchPaths(DllImportSearchPath.System32)]` on the assembly. `NamedPipeServerStream` with `PipeOptions.CurrentUserOnly`, or `NamedPipeServerStreamAcl.Create` with a `PipeSecurity`. Temporary files in a subfolder of the data of the service, not through `Path.GetTempFileName()`, which uses the folder of the account or of Windows.

### for: powershell
`New-Service -BinaryPathName '"C:\Program Files\Shop\shop.exe"'` with the inner quotes. `icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' 'NT SERVICE\shop:(OI)(CI)M'`: the SIDs of SYSTEM and Administrators, because the names change with the language of Windows. Tasks that run a script: the script in a protected folder, `-File` with the complete path. The execution policy is not a protection.

### for: go, rust, python, c, cpp
Go: `os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)`, `os.Root` (1.24+) to stay inside a folder; `0o600` has no effect on Windows, where the rights are inherited from the folder. Python: `tempfile.mkstemp`, `os.open` with the mode; `os.chmod` on Windows changes only the read-only attribute.

## How to prove it
kind: check
- With an ordinary user: `find / -writable -type f 2>/dev/null` crossed with the paths of the units and of cron; `accesschk` or `icacls` on the folder of each service. No program that is run by others must be writable.
- `ps -o user= -C name`, `Get-CimInstance Win32_Service | Select Name, StartName, PathName`: account and quotes.
- Put a link in the place of the temporary file and of the log, in a test, and see that the service refuses.
- Connect to the pipe or to the socket with another account: refused.
- After an installation from nothing look at the rights: those of the developer's machine say nothing.
- Start the service with the reduced account and run all the tests: what fails is the list of the rights that are really needed.

## What looks like it and is not
kind: not
- Folders of the user that the user can write, used by a program of the same user.
- A process that starts as root, opens a port and at once gives up the rights (nginx, postfix): check that it does it.
- `0755` on programs and folders: everybody can read and run, nobody writes. `0644` on a configuration without secrets.
- Attacks that begin with “an administrator does…”: administrators already have everything.
