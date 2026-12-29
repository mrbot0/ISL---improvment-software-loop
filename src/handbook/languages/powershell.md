---
title: PowerShell
about: Scripts and modules that stop on errors, return only what they mean to, and work in Windows PowerShell 5.1 and in PowerShell 7.
language: powershell
checked: 2026-12
versions: 7.7 is the newest, 7.6 the LTS (to November 2028); 7.4 and 7.5 left support in November 2026. 5.1 is the one inside Windows. Look for #Requires, PowerShellVersion in the .psd1, and powershell or pwsh in who calls the script.
---
PowerShell passes objects, not text, and most errors do not stop it. Its faults come from there: a script that goes on after a failure,
a function that returns more than it should, a list that becomes a single value. 5.1 and 7 are two different programs, with other defaults.

## How a function is written
kind: idiom
when: function, param(, CmdletBinding, Parameter, ValidateSet, Write-Host, Write-Output, pipeline, process, begin
```powershell
function Remove-OldLog {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory, ValueFromPipelineByPropertyName)] [Alias('FullName')] [string] $Path,
        [ValidateRange(1, 3650)] [int] $Days = 30
    )
    process {
        if ($PSCmdlet.ShouldProcess($Path, 'Delete')) { Remove-Item -LiteralPath $Path -ErrorAction Stop }
    }
}
```
- `[CmdletBinding()]` gives `-Verbose`, `-ErrorAction` and refuses parameters that do not exist.
- Names Verb-Noun with a verb of `Get-Verb`, noun in the singular. In a script the whole name of commands and parameters: `Where-Object`, not `?`; `curl` and `wget` are aliases of `Invoke-WebRequest` in 5.1 and the true programs in 7.
- Return objects, `[pscustomobject]@{ Name = $n; Size = $s }`, never text made with `Format-Table`: that is for the last step on the screen.

## Errors that do not stop
kind: errors
when: try, catch, throw, ErrorAction, ErrorActionPreference, $?, LASTEXITCODE, exit, trap, finally, Write-Error, SilentlyContinue, StrictMode
- `try/catch` catches only errors that stop. Most cmdlets write the error and go on: `-ErrorAction Stop` on the call, or `$ErrorActionPreference = 'Stop'` at the top of the script.
- That preference does not reach the functions of a module called from a script: there write `-ErrorAction Stop` on each call.
- Programs (`git`, `docker`, `robocopy`) never raise. After each one: `if ($LASTEXITCODE -ne 0) { throw "git failed: $LASTEXITCODE" }`. From 7.4 `$PSNativeCommandUseErrorActionPreference = $true` does it. `robocopy` ends well also with 1 to 7.
- Catch by type: `catch [System.Management.Automation.ItemNotFoundException]`. In a `catch`, `throw` alone passes the same error on. Log `$_.ScriptStackTrace` too, not only the message.
- What the caller sees: `powershell -File x.ps1` ends with 1 on a `throw`, and with 0 if errors were only written. With `-Command` the code of a program becomes 0 or 1: add `; exit $LASTEXITCODE`.
- `Set-StrictMode -Version Latest` makes a missing variable or property an error: put it in new scripts, with care in old ones.
- In 5.1, `2>&1` on a program with the preference `Stop` stops at the first line on stderr, also when all is well.

## What a function returns
kind: types
when: return, @(, ArrayList, .Count, Out-Null, [void], $null =, List[, ForEach-Object, .Add(
- Everything that is not taken is returned: `$list.Add($x)` on an `ArrayList`, `New-Item`, `mkdir`, a program that prints. Write `$null = New-Item …`. `return $x` does not cancel what came out before.
- One result is a value, more are an array, none is `$null`. Where a list is needed: `$files = @(Get-ChildItem …)`, and the count is always right.
- `$a += $x` builds a new array each time: slow from some thousands on. Take the result of the loop, `$r = foreach ($i in $x) { … }`, or `[System.Collections.Generic.List[object]]::new()`.
- `return` inside `ForEach-Object { }` goes on with the next element, as `continue` in a `foreach`. `break` there can end the whole script.
- `[bool]'False'` is true, as any text that is not empty. Parameters for yes and no are `[switch]`.

## Comparisons and conversions
kind: pitfalls
when: -eq, -ne, -match, -like, -contains, -in, $null, [int], [double], [datetime], switch, -replace, Get-Date, -f
- `$null -eq $x`, with `$null` on the left: if an array is there, the comparison filters it and gives a list.
- The type on the left decides: `10 -gt '9'` is true, `'10' -gt 9` is false, because it compares text. Convert what comes from files: `[int]$row.Qty`.
- `-match` and `-replace` take regular expressions: `[regex]::Escape($x)` for a value. On an array `-match` filters and does not fill `$Matches`.
- `[int]2.5` is 2 and `[int]3.5` is 4: `[math]::Floor`, or `Round` with `AwayFromZero`.
- `[double]'1,5'` is 15: conversions use the English form, and the comma is dropped. `[double]::Parse($s, [cultureinfo]'it-IT')`. `[datetime]'03/04/2026'` is 4 March everywhere: `[datetime]::ParseExact`.
- `"$h.Name"` prints the object and then `.Name`: `"$($h.Name)"`. `"$drive:"` needs `"${drive}:"`.
- `switch` tries all the branches: `break` after the one that is enough. On an array it runs for every element.

## Running other programs
kind: tooling
when: --%, Start-Process, cmd /c, .exe, ArgumentList, git, msbuild, -Wait, OutputEncoding
- Arguments in an array: `$a = @('-m', $message); & git commit @a`. No text joined and given to `Invoke-Expression`.
- 5.1 drops the double quotes inside an argument: JSON given to a program arrives broken. Pass it through a file or stdin, or write `\"`. From 7.3 the quotes arrive.
- `Start-Process` does not wait and gives no code: `$p = Start-Process x.exe -ArgumentList $a -Wait -PassThru; $p.ExitCode`. For console programs use `&`.
- The output of a program is a list of lines, decoded with `[Console]::OutputEncoding`: set it to UTF-8 when accents arrive wrong.
- .NET does not follow `Set-Location`: `[IO.File]::ReadAllText('x.txt')` looks in the folder where the process began. Give it full paths: `Join-Path $PSScriptRoot 'x.txt'`.

## Files, text and JSON
kind: data
when: Get-Content, Set-Content, Out-File, Add-Content, Encoding, ConvertTo-Json, ConvertFrom-Json, Import-Csv, Export-Csv, LiteralPath, Test-Path
- Always write `-Encoding`. In 5.1 `Set-Content` writes the code page of the machine and `Out-File` and `>` UTF-16; `-Encoding utf8` adds a BOM. In 7 all is UTF-8 without BOM.
- UTF-8 without BOM from 5.1: `[IO.File]::WriteAllText($full, $text, [Text.UTF8Encoding]::new($false))`.
- 5.1 reads a script without BOM with the code page of the machine: accents in the code need a file saved with a BOM, or only ASCII.
- `-LiteralPath` for real names: with `-Path`, `[` and `]` are a pattern, and the file is not found.
- `ConvertTo-Json` stops at 2 levels and writes the name of the type in place of the rest: `-Depth 20`. An array of one, through the pipe, loses its brackets: `ConvertTo-Json -InputObject @($x)`.

## Speed and many things at once
kind: concurrency
when: ForEach-Object -Parallel, $using:, Start-Job, Start-ThreadJob, ThrottleLimit, Where-Object, runspace, Invoke-Command, Get-ChildItem -Recurse, Get-ADUser
- Filter where the data is: `Get-ChildItem -Filter *.log`, `Get-ADUser -Filter`, `Get-CimInstance -Filter`, not all of it and then `Where-Object`.
- `foreach` is much faster than `ForEach-Object`. Search in a hashtable, not with `Where-Object` inside a loop.
- `ForEach-Object -Parallel { … } -ThrottleLimit 8` (7+; 5 if not said): each one has its own variables, outside values are read with `$using:x`, and functions of the script do not exist there.
- An array or a hashtable shared through `$using:` is not protected: let each branch return its result, or use a `ConcurrentDictionary`.

## Things to close
kind: resources
when: New-PSSession, Dispose, StreamReader, SqlConnection, finally, New-Object, Remove-PSSession, New-TemporaryFile, Lock
- `using` for objects does not exist: `$c = $null; try { $c = …; … } finally { if ($c) { $c.Dispose() } }`. Also for `StreamReader`, `SqlConnection`, `X509Certificate2`.
- `finally` runs at Ctrl-C too: put there what gives back sessions, locks and temporary folders.
- `Invoke-WebRequest` and `Invoke-RestMethod` with `-TimeoutSec`: left alone they may wait forever.

## Security in scripts
kind: security
when: Invoke-Expression, iex, ExecutionPolicy, Bypass, ConvertTo-SecureString, Password, PSCredential, DownloadString, EncodedCommand, ScriptBlock, SkipCertificateCheck, Add-Type
- No `Invoke-Expression`, no `[scriptblock]::Create("… $x")`: use `&` with an array. No `iwr … | iex`: download, compare `Get-FileHash`, then run.
- `powershell -Command "… $x"` built by another program is the same hole: `-File` with arguments.
- The execution policy is no defence: anybody can write `-ExecutionPolicy Bypass`.
- Passwords, never as text among the arguments (logs record them): they come as `[pscredential]`, from a vault (`Microsoft.PowerShell.SecretManagement`) or from the identity of the machine. `ConvertTo-SecureString 'text' -AsPlainText` in a script is a password in clear. On Linux and macOS a SecureString is not encrypted.
- 5.1 on old machines does not offer TLS 1.2: `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'`. Never switch off the check of certificates.
- In 5.1 `Invoke-WebRequest` needs `-UseBasicParsing`: since the updates of December 2025 it otherwise asks, and an unattended script stops there.

## Modules, Pester, analysis
kind: testing
when: Pester, Describe, Should, Mock, PSScriptAnalyzer, Import-Module, .psd1, Export-ModuleMember, RequiredModules, Install-Module, #Requires
- Tests with Pester 5 or 6: code that prepares goes in `BeforeAll` and `BeforeEach`; what stands loose in `Describe` runs while the tests are being found, and its variables are not there afterwards.
- `Mock Get-Item { … } -ModuleName MyModule` when the call is inside a module; check with `Should -Invoke`. `{ … } | Should -Throw` sees only errors that stop.
- Files in `$TestDrive`. Dot-source functions in `BeforeAll`: `. $PSScriptRoot/../Get-X.ps1`; a script that acts when loaded cannot be tested.
- `Invoke-ScriptAnalyzer -Path . -Recurse -Settings PSScriptAnalyzerSettings.psd1` in CI. `PSUseCompatibleSyntax` finds what 5.1 cannot read.
- `#Requires -Version 7.4` or `-RunAsAdministrator` at the top. In the `.psd1` list `FunctionsToExport` by name: `'*'` makes loading slow and exports the inner ones.

## 5.1 and 7
kind: versions
when: powershell.exe, pwsh, ??, ?., &&, ternary, Get-WmiObject, Get-CimInstance, PSVersionTable, IsWindows, PSEdition, upgrade
- Only in 7: `&&`, `||`, `a ? b : c`, `??`, `?.`, `-Parallel`, `Join-Path a b c`, `Get-Error`, `$IsWindows`. In 5.1 most of them are errors of syntax: the whole file does not load, not just the line.
- Gone in 7: `Get-WmiObject` (`Get-CimInstance`), `Get-EventLog` (`Get-WinEvent`), `New-WebServiceProxy`, `Export-Console`, workflows, `-Encoding Byte` (`-AsByteStream`).
- The two stand side by side, with separate modules and profiles; a compiled DLL may be good for one only.
