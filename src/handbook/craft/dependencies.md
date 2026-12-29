---
title: Dependencies
about: Choosing a package, lock files, reading versions, updating without surprises, major versions, vulnerabilities and licences.
checked: 2026-12
---
A dependency is code of others that runs with your rights, and that you have to follow for as long as the project lives. Most of it
was chosen by nobody: it came with another one. Too old is a danger, updated within the hour is a danger too.

## Choosing one
kind: idiom
when: npm install, pip install, add, package, library, require, import, dependency, crate, gem, nuget, maven, composer, go get
- First: does the language or something already in the project do it? Under some fifty lines write it. Never write yourself cryptography, time zones, parsers of complicated formats, protocols.
- Check that it exists, under that exact name, in the official register, with the repository it declares. Names proposed by a model may not exist, and somebody registers them on purpose. Look out for one letter more or less.
- Signs of life: a release in the last twelve months or a truly finished subject, more than one person who can publish, answers to open problems, warnings of security closed in days.
- Weight: how many others it brings (`npm ls`, `cargo tree`, `mvn dependency:tree`), how large it is, native code to be compiled, scripts run at installation.
- Fit: licence, versions of the language supported, types, the platforms you need.
- What does it cost to leave it? Put it behind a function of the project if it touches many files.
- Not a second one for the same purpose: two libraries for dates or for HTTP are two ways to be wrong. Use the one that is there.

## Lock files and equal installations
kind: tooling
when: package-lock.json, yarn.lock, pnpm-lock.yaml, poetry.lock, uv.lock, Cargo.lock, go.sum, Gemfile.lock, composer.lock, npm ci, requirements.txt, packages.lock.json
- The file with the ranges says what would do, the lock file says what was tested. Commit both, change both together, and only with the tool.
- In the pipeline install from the lock and fail if it does not agree: `npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`, `uv sync --locked`, `cargo build --locked`, `dotnet restore --locked-mode`, `composer install` (not `update`), `bundle config set frozen true`.
- A conflict in a lock file is not solved by hand: take one side and let the tool compute it again.
- A lock file with two thousand changed lines for one new package was made again from zero, or with another version of the tool: ask for the small change.
- Images and actions are dependencies too: `node:24-slim@sha256:…`, actions by the full hash of the commit, never `latest`.
- Applications fix exact versions; libraries declare wide ranges and are tested with the lowest and the highest.

## Reading version numbers
kind: versions
when: semver, version, range, peerDependencies, overrides, resolutions, conflict, duplicate, dependencyManagement
- `^1.4.2` goes up to 2.0.0 excluded, `~1.4.2` up to 1.5.0. Below 1.0 the second number is the breaking one: `^0.4.2` stops at 0.5.0. In Cargo `1.4.2` means `^1.4.2`; in Python `~=1.4.2` is under 1.5.
- The number is a promise and not a proof: small versions break too. Only the tests tell.
- Two versions of the same one: npm keeps both (then `instanceof` and shared state fail), Maven takes the one nearest to the root, also if older, Gradle the highest. Look with `npm ls name`, `cargo tree -d`, `mvn dependency:tree -Dverbose`.
- `overrides` (npm, pnpm), `resolutions` (Yarn), `dependencyManagement` (Maven), constraints: they force an indirect version. Write why, and when it can be taken away.
- A package that is imported but not declared works by chance, because another one brings it. Declare it.
- `peerDependencies` say “I use yours”: do not switch the warning off with `--legacy-peer-deps`, find out which of the two is behind.

## Updating as a habit
kind: tooling
when: update, upgrade, outdated, renovate, dependabot, bump, minimumReleaseAge, cooldown, npm audit, approve-scripts, postinstall
- Often and little: ten small updates a month are less work than one large a year. Security at once, small versions grouped every week, major ones one at a time.
- Let a new version rest for some days before taking it: stolen packages are usually found within hours or days. `minimumReleaseAge` in pnpm and Renovate, `min-release-age` in npm (11.10+), `cooldown` in Dependabot. Urgent security repairs are the exception.
- From npm 12 (2026) the installation scripts of dependencies do not run, and packages from git or from an address are refused, until they are approved in the project: approve one by one what needs to compile, not all together.
- Read the changes between the two versions, not only of the last, and the diff of what is installed if it is small and important.
- Merge automatically only small versions, with tests that would see a fault and with the lock file.
- After each: types, tests, build, a look at the size, and the start of the application. Many breaks appear only at start.

## A major version
kind: versions
when: major, breaking, migration guide, migrate, codemod, upgrade guide, deprecated, removed, v2, v3, v4, v5, changelog, eol
- First go up to the last version of the present major and repair all its warnings of deprecation: it is what the new one will remove.
- Read the guide to the end before touching. Make the list of what is removed, renamed, changed in default, and search each in the project. Changed defaults are the dangerous ones: nothing fails to compile.
- One major at a time, one library at a time, unless they are tied. Language or runtime first, if the new library needs it.
- Use the codemod of the project if there is one, in a commit of its own, and then correct by hand.
- If it touches everything, let the two versions live side by side behind your own function, and move the calls in groups.
- Check that the others around it (plugins, types, extensions) have a version that agrees.
- Say in the change what users could notice, and how to go back. If the new version writes data in a new form, going back is no longer free.
- End of support is a date: write it down for language, framework and database, and begin six months before.

## Vulnerabilities
kind: security
when: cve, ghsa, vulnerability, npm audit, pip-audit, govulncheck, osv-scanner, trivy, snyk, advisory, cvss, dependabot alert, cargo audit
- Tools: `npm audit`, `pip-audit`, `cargo audit`, `composer audit`, `bundler-audit`, `dotnet list package --vulnerable --include-transitive`, `osv-scanner` for many languages. `govulncheck` also says whether the code calls the faulty function.
- For each four questions: is the faulty part used? can a value from outside reach it? does it run in production, or only while building? is it already being exploited? The number of severity answers none of them.
- Repair in this order: small update of the direct one; update of the one that brings it; a forced version with a note; take the package away; if there is no version, close the way to it and set a date to look again.
- `npm audit fix --force` changes major versions, and can even go back: do not use it without looking.
- A slow regular expression in a tool of the build is not an emergency. Execution of code in something that reads uploads is.
- The absence of warnings does not mean safe: an abandoned package has nobody who writes them.

## Licences
kind: pitfalls
when: license, licence, MIT, Apache, GPL, AGPL, LGPL, BSD, MPL, copyright, NOTICE, SPDX, BUSL, SSPL
- Permissive (MIT, BSD, ISC, Apache-2.0): usable in closed products, keeping notices. Apache-2.0 also asks for the `NOTICE` file, and does not go together with GPL version 2 only.
- MPL-2.0: the changed files stay open. LGPL: usable as a library that can be replaced; careful with static linking.
- GPL: what is distributed together with it goes under the GPL. AGPL: also what is offered over the network.
- Not open source, although the code can be seen: SSPL, BUSL, the Elastic License, “Commons Clause”, CC BY-NC. They forbid some commercial uses, and some projects have changed to them between two versions: check at each major one.
- No licence means no permission.
- Fonts, icons, images, data sets and models have licences too, and so do pieces of code copied from a page.
- Tools: `cargo deny`, `go-licenses`, `pip-licenses`, `license-checker`, with a list of allowed ones that makes the pipeline fail. A doubt goes to whoever decides on legal matters: report it, do not settle it.

## Finding or not
kind: pitfalls
- To report: declared and never used; used and not declared; two for the same purpose; a fork or a version fixed for years without a reason written; a copy pasted into the project that nobody updates; no lock file in an application.
- Not to report: “there is a newer version” without a reason; an old library that is finished and has no open faults; a development tool that is one major behind.
- To remove one, search also in configuration, scripts, plugins by name and in types: tools such as knip and depcheck give false alarms there.
