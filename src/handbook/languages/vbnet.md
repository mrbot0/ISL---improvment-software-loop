---
title: Visual Basic
about: Visual Basic on .NET kept in good order: strict options, Nothing understood, async that does not freeze the window, and no surprises in numbers.
language: vbnet
checked: 2026-12
versions: the language no longer gets new syntax; it runs on .NET 10 (LTS) and 11 and on .NET Framework 4.8. Read TargetFramework or TargetFrameworkVersion in the .vbproj.
---
Most code in Visual Basic is a desktop program of a company that has worked for fifteen years. The task is to repair it without changing what people see.
Do not rewrite it in C# unless that was asked. Its faults come from conversions made in silence, `Nothing`, and errors that are skipped.

## Options and form
kind: idiom
when: Option Strict, Option Explicit, Option Infer, Module, IIf, If(, Dim, ReDim, Handles, WithEvents, My.
- `Option Strict On` in the project, `Option Infer On`, `Option Explicit On`. Without the first, `Dim n As Integer = "12"` compiles and a wrong name of a member fails while running. In an old project turn it on one file at a time.
- `AndAlso` and `OrElse`: `And` and `Or` always compute both sides, so `If o IsNot Nothing And o.Total > 0` fails when `o` is `Nothing`.
- `If(a, b)` and `If(test, a, b)`, not `IIf`, which computes both and gives an `Object`.
- `Dim a(5) As Integer` has six elements, from 0 to 5. `List(Of T)` in place of `ReDim Preserve` in a loop.
- `String.IsNullOrEmpty`, `TryCast` and `Is Nothing` in place of `CType` in a `Try`. `Integer.TryParse` in place of `Val` and `IsNumeric`, which accept strange texts.

## Nothing, numbers and dates
kind: data
when: Nothing, IsNothing, Is Nothing, Nullable, CInt, CDbl, CStr, CDate, Math.Round, Decimal, Double, Date, Format, DBNull
- `Nothing` is the default value of the type: for an `Integer` it is 0, and `n = Nothing` is true when `n` is 0. For “no value” `Integer?`, and `HasValue`.
- `If(ok, 5, Nothing)` is an `Integer` and gives 0, not an empty value: `If(ok, 5, New Integer?())`.
- `text = ""` is true for `Nothing` as well. Objects are compared with `Is` and `IsNot`.
- `CInt(2.5)` is 2 and `CInt(3.5)` is 4: halves go to the even number. `Fix` cuts. `\` is the division between whole numbers, `/` between two of them gives a `Double`.
- `Decimal` for money. `CStr` and `CDate` follow the settings of the machine: `CultureInfo.InvariantCulture` with `ParseExact` for files.
- From a database: `DBNull.Value` is not `Nothing`. `reader.IsDBNull(i)`, or `row.Field(Of Integer?)("qty")`.

## Errors and things to close
kind: errors
when: On Error Resume Next, On Error GoTo, Try, Catch, Finally, Throw, Using, Dispose, SqlConnection, StreamReader, Err, MsgBox
- `On Error Resume Next` hides every fault that follows until the end of the procedure. Replace it with a `Try` around the one line it was meant for, after understanding which.
- `Throw` alone keeps the trace, `Throw ex` loses it. `Catch ex As IOException When attempt < 3` filters.
- An empty `Catch`, or a `MsgBox(ex.Message)` in the middle of the logic: write it in the log with the whole `ex`, and show the message at the edge.
- `Using` for connections, commands, readers, files, `Graphics`, `Font`. A form opened with `ShowDialog` must be disposed, one opened with `Show` does it by itself.

## Async and the window
kind: concurrency
when: Async, Await, Async Sub, Task, .Result, .Wait(, DoEvents, Invoke, BeginInvoke, BackgroundWorker, Threading, SyncLock, CheckForIllegalCrossThreadCalls
- `Async Sub` only for event handlers, with a `Try` inside: an exception that leaves it closes the program. All the others are `Async Function … As Task`.
- `.Result` and `.Wait()` on the thread of the window can freeze it for ever: `Await` up to the event.
- `Application.DoEvents()` lets the same button be pressed again in the middle: disable it and use `Await`.
- Controls are touched only by their thread: after an `Await` one is there again, from a `Task.Run` it takes `Invoke` (or `InvokeAsync`, .NET 9+). `CheckForIllegalCrossThreadCalls = False` hides the fault.
- `Await` is not allowed inside `Catch`, `Finally` and `SyncLock`: note what happened and wait after the block.

## Security in Visual Basic
kind: security
when: SqlCommand, OleDbCommand, Shell(, Process.Start, Rnd, ConnectionString, app.config, web.config, BinaryFormatter, CommandText, MD5, My.Settings
- `"SELECT … WHERE name = '" & txtName.Text & "'"` is the hole found most often: `cmd.Parameters.Add("@name", SqlDbType.NVarChar, 50).Value = txtName.Text`. With `OleDb` the parameters are `?`, in order.
- `Shell("cmd /c " & x)`: `ProcessStartInfo` with separate arguments.
- `Rnd` for passwords or codes can be predicted: `RandomNumberGenerator`.
- Connection texts with a password in `app.config` reach every computer: integrated sign-in, or a service in between.
- In Web Forms `<%= x %>` does not escape, `<%: x %>` does. Do not switch off `ValidateRequest`.

## Where people go wrong
kind: pitfalls
- `For i = 0 To list.Count` goes one too far: `Count - 1`. The limit is computed once, at the start.
- A property passed `ByRef` is copied, and written back at the end.
- The variables of a `Module`, and `Static` inside its procedures, are shared by all: in a web site by all the users.
- The `Handles` clause disappears when a control is renamed or pasted by the designer: the button does nothing and there is no error. Do not edit `.Designer.vb` by hand.
- Libraries that ask for `Span` or `ref struct` cannot be used from here: put that part in a small project in C#.
