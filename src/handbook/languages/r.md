---
title: R
about: Analyses and packages in R that do not change type behind your back, give the same numbers tomorrow and stop on errors.
language: r
checked: 2026-12
versions: 4.6 is the newest (April 2026), a new one comes every April. |> and \(x) need 4.1, %||% 4.4, %notin% 4.6. Look at Depends in DESCRIPTION and at renv.lock.
---
R is lenient: it repeats short vectors, changes types, matches half a name and goes on with a warning. The result looks right and is not.
What is written for the console by one person has to be made strict before others count on it.

## How it is written today
kind: idiom
when: library, function, sapply, vapply, lapply, |>, %>%, purrr, dplyr, seq_along, 1:length
- `seq_along(x)` and `seq_len(n)`, never `1:length(x)`: with nothing inside it goes through 1 and 0.
- `vapply(x, f, numeric(1))` or `purrr::map_dbl`: `sapply` gives a vector, a matrix or a list according to what it finds.
- `df[, cols, drop = FALSE]`: with one column alone a data frame becomes a vector. `df[["name"]]`, not `df$na`, which in a data frame matches the beginning of a name.
- `library(x)` stops if it is missing; `require(x)` only returns `FALSE`. In a package neither: `pkg::f()` and `Imports`.
- `TRUE` and `FALSE`, never `T` and `F`, which are variables.
- In functions around dplyr: `{{ col }}` for a column given bare, `.data[[name]]` for its name as text.

## Errors and cleaning up
kind: errors
when: tryCatch, stop(, warning(, try(, on.exit, withCallingHandlers, suppressWarnings, stopifnot, rlang::abort, Rscript
- `stopifnot("price must be positive" = price > 0)` at the head of functions. `stop("…", call. = FALSE)` with the value that was wrong.
- `tryCatch(…, error = function(e) NULL)` hides every reason. Catch by class: `rlang::abort(msg, class = "no_data")` and `tryCatch(…, no_data = …)`.
- `suppressWarnings()` around a whole block hides “NAs introduced by coercion”, which usually is the fault. Convert, and count the new `NA`.
- `on.exit(close(con), add = TRUE)` right after opening: without `add = TRUE` it wipes out the one before.
- In scripts run at night `options(warn = 2)` turns warnings into errors. `Rscript` ends with 1 on an error.

## Types, NA, numbers, dates
kind: data
when: NA, is.na, factor, as.numeric, as.Date, POSIXct, ifelse, merge, left_join, read.csv, data.table
- Comparing with `NA` gives `NA`: `x[x > 5]` keeps `NA` elements. `which(x > 5)`, `dplyr::filter`, `is.na()`.
- `as.numeric(factor)` gives the position of the levels: `as.numeric(as.character(f))`.
- `ifelse` loses the class: dates become numbers. `dplyr::if_else`, `data.table::fifelse`.
- `0.1 + 0.2 == 0.3` is false: `isTRUE(all.equal(a, b))` or `dplyr::near`. Integers past 2147483647 become `NA`.
- `apply(df, 1, …)` turns the whole table into text if one column is. Work by columns.
- Joins: `left_join(…, relationship = "many-to-one")` (dplyr 1.1+) stops when rows would be multiplied.
- Give the types when reading, `readr::read_csv(col_types = …)`, `fread(colClasses = …)`: guessed ones change with the file, and codes lose their zeros.
- `as.POSIXct(x, tz = "UTC")` always with the zone; `as.Date` of an instant takes the day in UTC.
- `data.table` changes in place: `dt2 <- dt` is the same table, use `copy()`.

## Speed and many at once
kind: performance
when: rbind, append, parallel, mclapply, future, foreach, profvis, bench, set.seed
- Do not make a vector or a table grow in a loop: `vector("list", n)`, then `do.call(rbind, l)`, `dplyr::bind_rows` or `rbindlist` once.
- Vector operations in place of loops on elements; `profvis::profvis()` to find the slow line and `bench::mark()` to compare.
- `parallel::mclapply` does not work on Windows: `future.apply` or `mirai`.
- Random numbers in parallel need their own streams: `future.seed = TRUE`. `set.seed()` once, at the top.

## Tests, packages, the same result tomorrow
kind: testing
when: testthat, expect_equal, renv, DESCRIPTION, NAMESPACE, devtools, R CMD check, lintr, withr, roxygen2
- `renv::snapshot()` writes `renv.lock`, which goes in git; `renv::restore()` in CI. Without it a new dplyr changes the analysis.
- `testthat` edition 3: `expect_equal` has a tolerance, `expect_identical` looks at the type too, `expect_snapshot` for long outputs. `withr::local_seed`, `local_tempdir`, `local_timezone`.
- Packages: `R CMD check --as-cran` without notes; every name used comes from `Imports`; `NAMESPACE` is written by `roxygen2`, not by hand.

## Security
kind: security
when: eval(parse, parse(text, system(, shell(, readRDS, load(, source(, shiny, dbGetQuery, paste0, glue_sql, HTML(, Sys.getenv
- `eval(parse(text = x))` runs whatever `x` says: choose from a list, `get()` on fixed names.
- `readRDS`, `load`, `unserialize` on files from others can run code, before 4.4.0 while reading and later when the object is used. For data from outside: CSV, Parquet, JSON.
- SQL: `dbGetQuery(con, "… WHERE id = ?", params = list(id))` with the sign of the driver, or `glue::glue_sql(…, .con = con)`, never `paste0`.
- Commands: `processx::run("cmd", c("-x", file))` or `system2` with `shQuote`; `system(paste(…))` goes through the shell.
- Shiny: every `input$x` can be sent by hand, also when the menu does not offer it: check on the server. `HTML(input$x)` and `escape = FALSE` in tables run scripts of others. Upload names are never paths.
- Keys in `~/.Renviron` or in the vault of the server, not in the script; `.RData` and `.Rhistory` out of git.

## Where people go wrong
kind: pitfalls
- `sample(x)` with `x = 5` draws from `1:5`: for vectors that may have one element, `x[sample.int(length(x))]`.
- `if (c(TRUE, FALSE))` is an error from 4.2, `&&` with more than one element from 4.3; before, only the first counted. `any()` or `all()`.
- A shorter vector is repeated: silent if the lengths divide exactly.
- `x[-which(x > 9)]` with nothing found removes everything: `x[!(x > 9)]`.
- `x == "a" | "b"` is an error; `x %in% c("a", "b")`.
