---
title: Haskell
about: Writing Haskell with total functions, errors that say where they are, no memory kept by laziness, and safe concurrency.
language: haskell
checked: 2026-12
versions: GHC 9.14 is the newest series and the first with long support (9.14.2, December 2026); 9.12 still gets repairs. Look at `base` and `tested-with` in the .cabal file, `resolver` in stack.yaml, `with-compiler` in cabal.project.
---
The compiler excludes many mistakes, not partial functions, exceptions thrown from pure code, wrong instances or memory that grows
because a computation was put off. Those are what a review has to look for.

## How Haskell is written now
kind: idiom
- Extensions as the project has them: `default-language: GHC2021` or `GHC2024` in the `.cabal`, or a list at the top of the file. Do not add one for a single line.
- `newtype` for identifiers and units, with the constructor not exported and a function that checks: `mkEmail :: Text -> Either EmailError Email`.
- One type with a constructor for each state, in place of several `Maybe` and `Bool`. Derive with `deriving stock`, `newtype`, `anyclass` written out.
- Qualified imports or explicit lists: `import Data.Map.Strict qualified as Map`.
- Signatures on all top-level functions. `where` for details, `let` in a `do`. A point-free form only if it reads well.
- `traverse_` and `for_` when the results are not needed: `mapM` keeps the list of them.
- Effects: `ReaderT Env IO`, or the library already in use (mtl, effectful). Do not add a second one.

## Partial functions and errors
kind: errors
when: head, tail, fromJust, error, undefined, read, Either, ExceptT, throwIO, catch, SomeException, bracket, !!, Maybe
- `head`, `tail`, `!!`, `fromJust`, `read`, `Map.!`, `maximum` of an empty list and a `case` with a hole end the program: `uncons`, `NonEmpty`, `readMaybe`, `Map.lookup`.
- `-Wall` with `-Wincomplete-uni-patterns` and `-Wincomplete-record-updates`; from 9.14 `-Wall` also reports selectors of fields that a constructor does not have.
- What the caller can handle goes in the type (`Either OrderError a`); what is of the world (network, disk) is an exception in `IO` thrown with `throwIO`, not with `throw` or `error`.
- `catch` with a precise type. `SomeException` also catches the exceptions that stop a thread (`timeout`, `cancel`): use `safe-exceptions` or `unliftio`, which let them pass.
- `evaluate (force x)` inside `try`, otherwise a lazy error comes out later, outside of it.
- `bracket` and `withFile` for what must be closed. `ExceptT` on top of `IO` leaves two channels of errors: choose one.

## Laziness, speed and memory
kind: performance
when: foldl, foldr, StateT, IORef, modifyIORef, Data.Map, String, Data.Text, ByteString, seq, readFile, BangPatterns, nub, decodeUtf8
- `foldl` and counters in an `IORef` or in `State` build a chain of work not yet done: `foldl'`, `modifyIORef'`, `Control.Monad.State.Strict`, and `!` on the fields of data that lives long.
- `Data.Map.Strict` by default: the lazy one keeps the computations in the values.
- `String` is a list of letters: `Text` for text, `ByteString` for bytes. `readFile` of `String` reads when it likes and keeps the file open: `Data.Text.IO.readFile`. `nub` is quadratic.
- `decodeUtf8` raises on wrong bytes: `decodeUtf8'`. The encoding of handles is that of the machine: `hSetEncoding h utf8`.
- Measure: `+RTS -s`, `cabal bench` with `tasty-bench` or `criterion`, profile of the heap with `-hT` or `eventlog2html`. Compile with `-O1`; `-O2` where it has been measured.

## Concurrency
kind: concurrency
when: forkIO, MVar, STM, atomically, TVar, async, TChan, TQueue, withAsync, mapConcurrently, -threaded
- `forkIO` loses errors: `withAsync`, `concurrently`, `race` of `async`, which also stop the others. Limit how many: `pooledMapConcurrentlyN` of `unliftio`.
- `STM` for state made of several pieces: a transaction does no `IO`. `TBQueue` with a limit, not a `TQueue` that grows.
- `takeMVar` and `putMVar` with an exception in the middle block for ever: `modifyMVar_`. A lazy value put in an `MVar` is computed by who reads it: `putMVar v $! x`.
- `-threaded -rtsopts "-with-rtsopts=-N"` in the executable, otherwise only one processor works. A long call to C must be `safe`: an `unsafe` one stops everybody.

## Security in Haskell
kind: security
when: unsafePerformIO, unsafeCoerce, shell, callCommand, createProcess, rawSql, aeson, Show, randomIO, postgresql-simple, preEscapedToHtml, httpLbs
- `proc "git" ["log", ref]`, not `shell` or `callCommand` with joined text.
- SQL with parameters (`query conn "… WHERE id = ?" (Only i)`); a `fromString` of a joined text goes around the protection.
- A derived `Show` prints secrets in the log: a type of its own with a `Show` that hides.
- `random` is not for tokens: `getRandomBytes` or `getEntropy` of the cryptographic libraries. Compare with `constEq`.
- `unsafePerformIO` and `unsafeCoerce` need a written proof, and `NOINLINE` for the first. Limit the size of a body before decoding it.

## Tests and checks
kind: testing
when: hspec, QuickCheck, tasty, hedgehog, doctest, HUnit, Arbitrary, hlint, cabal, stack, fourmolu, ormolu
- QuickCheck or Hedgehog for laws: what is written and read back is the same, instances of `Monoid`, model against implementation. Look at the distribution with `classify`: a generator that makes only empty lists proves nothing.
- `shouldThrow` with the exact exception; `timeout` around what may block.
- `cabal build all`, `cabal test all`, `hlint`, the formatter that is configured. `-Werror` in CI, never in the `.cabal` of a published library.
- Limits on versions in a library (`base >=4.18 && <4.23`); a freeze file or a Stackage snapshot for an application.

## Where people go wrong
kind: pitfalls
- `length (1, 2)` is 1 and `sum (Just 3)` is 3: `Foldable` holds for more than lists.
- `fromIntegral` cuts without a word when the target is smaller: `toIntegralSized`. `Int` wraps, `Integer` does not.
- `Double` for money; `round 2.5` gives 2, because halves go to the even number; NaN is different from itself, so `isNaN`.
- An `Eq` and an `Ord` written by hand that do not agree break `Map` and `Set`. Orphan instances clash: a `newtype`.
- `where` does not see the variables of a `do`. `if` inside a `do` wants its `else`: `when`.
- Records with a field in one constructor only: updating the other one ends the program.
- `foldl'` comes with the `Prelude` only from 9.10. In 9.14 a pattern with a type application wants `TypeAbstractions`.
