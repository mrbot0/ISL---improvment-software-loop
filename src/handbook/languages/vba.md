---
title: VBA
about: Office macros that name their sheets, give Excel back as they found it and work on 64 bits and on another country's settings.
language: vba
checked: 2026-12
versions: VBA 7.1 in all supported Office, usually 64 bits. VBScript is being removed from Windows: code that uses VBScript.RegExp needs the RegExp now built in VBA (Microsoft 365), or another way.
---
A macro works on what is active in that moment and on the settings of that PC. The faults are of two kinds: it runs on the wrong sheet, or it
fails silently behind an `On Error Resume Next`. The code is inside a binary file: export the modules, or nobody can compare them.

## How it is written
kind: idiom
when: Sub, Function, Dim, Option Explicit, Range(, Cells(, Activate, ActiveSheet, With, Set, ThisWorkbook
```vb
Option Explicit
Public Sub CloseMonth()
    Dim ws As Worksheet, lastRow As Long
    Set ws = ThisWorkbook.Worksheets("Orders")
    lastRow = ws.Cells(ws.Rows.Count, 1).End(xlUp).Row
End Sub
```
- `Option Explicit` at the top of each module: without it a wrong name is a new empty variable.
- Every `Range`, `Cells`, `Rows` with its sheet in front: alone they mean the active one. In `ws.Range(ws.Cells(1, 1), ws.Cells(9, 2))` the inner ones too.
- No `Select`, no `Activate`, no `Selection`. `ThisWorkbook` is the one with the code, `ActiveWorkbook` the one in front.
- `Dim a, b As Long` makes `a` a `Variant`: one type for each name. `Long`, never `Integer`, which ends at 32767, less than the rows of a sheet.
- `ByVal` for parameters that are not to be changed: the default is `ByRef`.

## Errors
kind: errors
when: On Error Resume Next, On Error GoTo, Err., Resume, Exit Sub, Err.Raise, MsgBox, Debug.Print, vbObjectError
```vb
    On Error GoTo Fail
    Application.EnableEvents = False
    ' work
Done:
    Application.EnableEvents = True
    Exit Sub
Fail:
    MsgBox "Month not closed: " & Err.Number & " " & Err.Description
    Resume Done
```
- `On Error Resume Next` for one line, then `If Err.Number <> 0`, then `On Error GoTo 0`. Left on, it hides everything to the end of the procedure.
- `Resume Done`, not `GoTo Done`: with `GoTo` the handler stays busy and the next error is not caught.
- What was switched off (`ScreenUpdating`, `EnableEvents`, `Calculation`, `DisplayAlerts`) goes back on in all the ways out, with the value it had.
- `Err.Raise vbObjectError + 513, "Orders", "…"` for errors of your own. A function called from a cell shows only `#VALUE!`.

## Speed
kind: performance
when: For Each, .Value, Value2, ScreenUpdating, Calculation, Dictionary, ReDim Preserve, WorksheetFunction, UsedRange
- One cell at a time is slow: `v = rng.Value2` reads all in an array, `rng.Value2 = v` writes it back. The array begins at 1, and for one cell only it is not an array.
- `Scripting.Dictionary` for searches in place of loops inside loops, and set its `CompareMode` before the first key.
- `ReDim Preserve` in a loop copies each time, and changes only the last dimension.
- `Calculation = xlCalculationManual` during the work, then back.

## Dates, numbers, text
kind: data
when: Date, Format(, CDate, CDbl, Val(, Currency, DateSerial, Split, IsNumeric, Empty, Null, IsEmpty
- `CDate("03/04/2026")` follows the settings of the PC, `#3/4/2026#` is always 4 March: `DateSerial(2026, 4, 3)`.
- `CDbl("1,5")` depends on the country, `Val` knows only the point and stops at the first strange letter. `IsNumeric` accepts `"1e5"` and `"$3"`.
- Money in `Currency`, four exact decimals. `Round` takes halves to the even number; `WorksheetFunction.Round` does not.
- `Formula` wants English names and commas, `FormulaLocal` those of the PC.
- `Empty`, `Null`, `""` and `Nothing` are four things: a `Null` from a database in a `String` is error 94: `Nz(x, "")` in Access, or `x & ""`.

## Objects, files, other systems
kind: resources
when: CreateObject, Nothing, ADODB, Recordset, Open, FreeFile, Declare, PtrSafe, LongPtr, Workbooks.Open, Quit
- API calls: `Declare PtrSafe`, and `LongPtr` for handles and pointers, `Long` for the rest. A `Long` in the place of a pointer makes a 64 bit Office crash.
- `CreateObject("Word.Application")` leaves a hidden process if it is not closed with `.Quit` in the way out of errors too. `CreateObject` in place of a reference avoids “MISSING” on other PCs.
- `n = FreeFile`, and `Close #n` always. `Open … For Output` writes in the code page of the PC: for UTF-8 `ADODB.Stream`.
- `Set wb = Workbooks.Open(p, ReadOnly:=True)`, then `wb.Close SaveChanges:=False`.

## Security
kind: security
when: Shell, SQL, Execute, DoCmd.RunSQL, OpenRecordset, Password, Protect, WScript.Shell, Kill, URLDownloadToFile, Workbook_Open, InputBox
- SQL with parameters: `ADODB.Command` with `CreateParameter`, or in Access a `QueryDef` and `qd.Parameters("p") = x`. `CurrentDb.Execute s, dbFailOnError`: without the option errors are silent.
- The password of a sheet, of a VBA project and `xlVeryHidden` protect from mistakes, not from people. No passwords of databases in the code.
- `Shell "cmd /c … " & x` runs what is in `x`.
- Macros in files from the internet are blocked: sign the project or use a trusted folder on the network; do not ask people to lower the settings.
- A text that begins with `=`, `+`, `-` or `@` becomes a formula when it is written in a cell: put an apostrophe in front.

## Where people go wrong
kind: pitfalls
- `And` and `Or` compute both sides: `If Not c Is Nothing And c.Value > 0` breaks. Two `If`.
- `Set` for objects. Without it the default value is taken, or error 91.
- `Range.Find` remembers the options of the last search: give `LookIn`, `LookAt`, `MatchCase` each time, and test `Is Nothing`.
- Deleting rows from the top skips some: `For i = lastRow To 2 Step -1`.
- `Foo (x)` passes a copy of `x`, or its value: without parentheses, or `Call Foo(x)`.
- `Worksheet_Change` that writes in the sheet starts itself again: `EnableEvents = False` around it.
