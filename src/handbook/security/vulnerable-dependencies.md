---
title: Vulnerable dependencies
about: Libraries with a known fault or that nobody maintains: how to find them, how to tell which matter, and how to update without breaking.
group: supply
cwe: 1395, 1104, 1329
owasp: A03:2025
checked: 2026-12
---
Most of the code of an application was written by others, and most of that arrived through a library of a library. The faults are
public, with a number and often with an example. The work is to know what is really installed, choose, and update in small steps.

## What goes wrong
kind: danger
- A fault published today is tried against the whole network within hours. Being small does not help: nobody chooses you, a program tries everybody.
- The one that hurts is usually transitive: not written in your manifest, only in the lock file. Whoever reads `package.json` or `pom.xml` alone does not see it.
- A version out of support gets no advisory: the scanner is silent because nobody is looking, not because it is sound. This holds for the runtime too (Node 20, Python 3.10, .NET 9 and older are out), the base image, the database.
- A library can carry inside itself a copy of another (a C library in a Python wheel, a shaded jar, a minified file in `vendor/` or `static/`): it does not appear among the packages.
- The longer updates wait, the larger the jump. A project three major versions behind cannot take the repair on the day it is needed: that is the real risk, more than the single fault.
- Severity is that of the fault as used here, not the number in the advisory. A critical one in a function never called with data from outside is a plain update; a medium one on the public entrance may be urgent.

## Where to look
kind: signs
when: dependencies, devDependencies, package.json, package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, pyproject.toml, uv.lock, poetry.lock, pom.xml, build.gradle, PackageReference, packages.lock.json, go.mod, Cargo.toml, Cargo.lock, composer.json, Gemfile, npm audit, overrides, resolutions, exclusions, CVE, GHSA, dependabot, renovate
- The lock file, not the manifest: only there is what is installed. No lock file in an application is already a finding: each machine gets something else.
- Ranges without an end (`*`, `latest`, `>=1.0`, `LATEST` in Maven, `1.+` in Gradle): what is installed changes without a commit.
- An `override`, `resolution`, `exclusion` or pinned old version with no comment: it may be holding back a repair.
- Files copied into the repository: `jquery-1.*.min.js`, a `third_party/` or `vendor/` folder with no version written. Read the banner at the top of the file.
- `FROM` with an old or generic tag, packages of the system installed in an image built months ago and never rebuilt.
- An ignore list of the scanner (`.trivyignore`, `osv-scanner.toml`, `<suppress>` of Dependency-Check) with entries that have no reason and no date.
- A library abandoned or replaced: last release years ago, archived repository, a notice of deprecation at install. Examples: `request`, `node-uuid`, `log4j` 1.x, `pycrypto`.

## Repair and keep up to date
kind: safe
when: upgrade, update, bump, npm audit fix, overrides, dependencyManagement, constraints, renovate, dependabot, patch, vulnerable, audit
- Order: update the direct dependency that brings the faulty one in; only if none does, force the transitive one with an override, with a comment that says which advisory and when it can go.
- Take the smallest version that has the repair, in a change of its own. Not together with a refactoring: if something breaks, it must be possible to go back.
- Read the notes of the versions in between for the words breaking, removed, default. Then compile, tests, and one start of the program.
- `npm audit fix --force` may install a major version or go back to an old one: never without reading what it changed.
- No repair available: remove the use, close the way in (a limit, a check on the input, the feature switched off), or replace the library. Write which.
- Fewer is safer: a package of ten lines is ten lines to write. Remove those nobody imports.
- A robot (Dependabot, Renovate) proposes, tests decide. Group small updates, give security ones their own path, and wait a few days for new versions that are not repairs.
- Rebuild images on a calendar even when the code does not change: the repairs of the system arrive only with a new build.

### for: javascript, typescript
`npm audit --omit=dev` for what is served, `npm ls name` or `pnpm why name` to see who brings it. Force: `overrides` in `package.json` (npm), `overrides` in `pnpm-workspace.yaml` (pnpm 10+), `resolutions` (yarn). `npm ci` in the pipeline, never `npm install`. Many reports are about build tools that never see a request: say so.

### for: python
`pip-audit` on the environment or on the requirements; `pip list --outdated` says nothing about faults. Force: a constraints file, or `override-dependencies` in uv. A wheel may contain old C libraries: update `cryptography`, `lxml`, `Pillow` for what is inside them as well.

### for: java, kotlin, scala, groovy
`mvn dependency:tree`, `gradle dependencies`, OSV-Scanner or OWASP Dependency-Check. Force in `<dependencyManagement>` or with `constraints { }`; with Spring Boot change the property of the version (`<tomcat.version>`), or better the version of Boot. Look inside fat jars: a shaded copy keeps its own version.

### for: csharp, fsharp, vbnet
Restore itself warns (`NU1901` to `NU1904`, SDK 8+): check that `NuGetAudit` is not off and those codes are not in `NoWarn`. `dotnet list package --vulnerable --include-transitive`. Force the transitive one with a direct `PackageReference`, or central management with `CentralPackageTransitivePinningEnabled`.

### for: go
`govulncheck ./...` tells whether the faulty function is really reached from your code: start from those it says are called. `go get module@version`, then `go mod tidy`. Faults of the standard library are cured by the version of Go: look at the `go` and `toolchain` lines.

### for: rust
`cargo audit` or `cargo deny check advisories` on `Cargo.lock`; `cargo tree -i name` shows who brings it in; `cargo update -p name --precise 1.2.3`. RUSTSEC marks also crates that are unmaintained or unsound.

### for: php, ruby
`composer audit` (2.4+), `composer why name`. `bundle exec bundler-audit check --update`, then `bundle update --conservative name` so that the rest stays where it is.

## How to prove it
kind: check
- Before and after with the same tool, on the lock file: the advisory was there and is not any more. Paste the identifier, not a general “updated the packages”.
- Installed version, read from what is built: `npm ls`, `pip show`, `go version -m binary`, the list of packages of the image. A lock file repaired and an image not rebuilt repairs nothing.
- Is it reachable? Search the project for the function named in the advisory and follow whether data from outside gets there. Write yes, no, or not known: the three have different urgency.
- The tests that touch that library, run after the update. If there are none, write one for the behaviour the project counts on, before updating.
- The pipeline runs the scan on every change and on a calendar: faults are discovered in code that did not change. It stops only for what has a repair and is reachable, otherwise people learn to ignore it.

## What looks like it and is not
kind: not
- A fault in a tool that runs only on the machine of the developer or in the tests: update calmly. Exception: servers of development that listen on the network, and anything that handles files from outside.
- A fault that needs an option, a system or a function that the project does not use. Say which condition is missing, and update anyway when it costs little.
- A package of a Linux distribution with an old number: Debian, Red Hat and others bring the repair back into the old version. Compare with the advisory of the distribution, not with the number of the original project.
- Two versions of the same library in the tree are not a fault by themselves.
- An advisory without a score in the NVD is not harmless: not every CVE is analysed there. Read the one of the project or of the ecosystem (GHSA, RUSTSEC, PYSEC).
