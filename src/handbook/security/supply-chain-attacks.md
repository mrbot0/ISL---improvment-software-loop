---
title: Supply chain attacks
about: Packages made or changed to do harm: false names, install scripts, stolen accounts. How to install only what was chosen, and how to tell where it comes from.
group: supply
cwe: 494, 506, 829, 1357
owasp: A03:2025, A08:2025
checked: 2026-12
---
Here the library has no fault: it does what its author, or a thief with the author's account, wanted. A scanner of known faults
does not see it on the first day. What protects is to install exactly what was chosen, without running it, and not in a hurry.

## What goes wrong
kind: danger
- The code of a package runs at three moments: when it is installed (scripts, `setup.py`, `build.rs`, plugins of the build), when it is imported, when it is called. For the first two it is enough to have it in the tree.
- It runs with the rights of who installs: on the machine of a developer it reads SSH keys, tokens of the registry, cookies of the browser; in a pipeline it reads the secrets of the publication, and with them publishes itself in other packages.
- Ways in: a name similar to a known one; a name that a model invented and somebody registered; the internal name of a company published on the public registry with a higher version; the account of a maintainer stolen; an abandoned project handed to a stranger; the tag of an action moved to another commit.
- Bad versions are usually withdrawn within hours or a few days. Who installs the newest version at the minute it comes out is the one who is hit.
- Severity: critical if the package has already run where there are secrets. It is then not a matter of removing it: every secret that machine could read is to be replaced.

## How to recognise it in the code
kind: signs
when: preinstall, postinstall, trustedDependencies, onlyBuiltDependencies, allowBuilds, allowScripts, setup.py, cmdclass, build.rs, proc-macro, --extra-index-url, --index-url, --trusted-host, registry=, .npmrc, npx, pip install, npm install, curl | sh, git+https, allow-plugins, <repositories>, SNAPSHOT, uses:, integrity, resolved
- A new dependency whose name is almost another one, or that nobody asked for: look it up in the registry. Age, number of versions, link to a repository that really contains it, who else uses it.
- A name proposed by a model in an answer or in a comment: check that it exists and that it is the one meant before writing it in the manifest.
- `preinstall`, `postinstall`, `setup.py` or `build.rs` that open the network, read the environment, run `node -e`, `eval`, `base64`, PowerShell, or a file that has been made unreadable.
- In a lock file: a `resolved` address outside the usual registry, an `integrity` that is missing or changed while the version stayed the same, hundreds of lines changed by a commit that speaks of something else.
- Private and public registry together without saying which name comes from where: `--extra-index-url` in pip takes the highest version of the two.
- Dependencies from an address or a branch: `git+https://…#main`, a tarball, `replace` to a fork, `SNAPSHOT`.
- Installation without a lock file in a pipeline or a Dockerfile: `npm install`, `pip install name`, `npx tool` without a version, `curl … | sh`, `go install …@latest`.
- In a workflow, `uses: owner/action@v4`: a tag can be moved. Only the complete hash of the commit cannot.

## Install only what was chosen
kind: safe
when: npm ci, frozen-lockfile, require-hashes, ignore-scripts, min-release-age, minimumReleaseAge, exclude-newer, lock file, pin, registry, scope, install scripts, dependency confusion, postinstall, npm install, pip install
- Lock file in the repository, and in the pipeline the command that refuses to change it. If the two do not agree, it has to fail.
- No scripts at installation, with a short list of the packages that really need them, reviewed as code.
- A waiting time for new versions, from one to seven days, with an exception for security repairs.
- Private names under a scope or a group that belongs to you, tied to one registry only. Reserve the same name on the public one where that is possible.
- The step that installs and tests has no secrets of publication. Publishing is a separate job, with a short-lived identity (trusted publishing with OIDC), not with a token that never expires.
- Before adding a package ask whether the standard library or one already there does it. Each new one is a stranger with the keys.

### for: javascript, typescript
npm 12 runs no scripts of dependencies unless they are approved (`npm approve-scripts`, saved in `package.json`), and refuses git and remote addresses unless allowed; with npm 11 set `ignore-scripts=true` in `.npmrc`. pnpm 10+ blocks scripts too: the approved ones are listed in `pnpm-workspace.yaml`. Waiting time: `min-release-age` in days (late versions of npm 11 and later), `minimumReleaseAge` in minutes (pnpm, one day by default from 11). Install with `npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`.

### for: python
`pip install --require-hashes -r requirements.txt`, or `uv sync --locked`. `--only-binary :all:` avoids running the `setup.py` of a source package. Private index: `--index-url` to one server that also passes on the public one; in uv an index with `explicit = true` and the name tied to it under `[tool.uv.sources]`. Waiting time: `exclude-newer` in uv.

### for: java, kotlin, scala, groovy
Gradle: `gradle/verification-metadata.xml` with hashes and `exclusiveContent` to tie a group to one repository; `dependencyLocking`. Maven: one internal repository in `settings.xml` with `<mirrorOf>*</mirrorOf>`, no ranges, no `SNAPSHOT` in what is released. Plugins of the build are code that runs: pin them too.

### for: csharp, fsharp, vbnet
`<RestorePackagesWithLockFile>` and `dotnet restore --locked-mode`. In `nuget.config` a `<clear />` before the sources and `packageSourceMapping`, which says which names come from where. A package may contain MSBuild `.targets`, which run at every compilation.

### for: go, rust
Go runs nothing on download, and `go.sum` is checked against a public log: do not switch it off with `GONOSUMDB=*` or `GOSUMDB=off`; use `GOPRIVATE` only for your own names. Rust: `cargo build --locked`; `build.rs` and procedural macros run while compiling, so read them, or use `cargo vet` and `cargo deny` with a list of allowed sources.

### for: php, ruby
Composer runs only the scripts of the root project, but plugins run: keep `allow-plugins` to a list. Install from the lock (`composer install`, not `update`). Bundler: `bundle config set frozen true`, and a `source "…" do` block for private gems, never two global sources.

## Knowing where it comes from
kind: safe
when: SBOM, provenance, attestation, sigstore, cosign, SLSA, CycloneDX, SPDX, npm audit signatures, gh attestation, npm publish, twine, checksum, sha256sum
- Provenance is a signed statement: this file was built from that commit by that pipeline. It does not say that the code is good. It does show that a package was published from a laptop when it always came from a pipeline.
- Check it where it is offered: `npm audit signatures`, `gh attestation verify file --owner name`, `cosign verify` with the expected identity and issuer. Without an expected identity any signature is accepted, and the check is worth nothing.
- A file downloaded by a script needs its hash written in your repository. A hash read from the same server as the file proves only that the transfer went well.
- SBOM: the list of what is inside a release (CycloneDX or SPDX), made by the pipeline from what was really built, kept with the release. It serves on the day somebody asks “are we using X, and where”. `npm sbom`, `syft`, plugins of Maven and Gradle.
- When you publish: attach provenance, publish from the pipeline, require a second factor for the people, and put in the package only what is needed (`files` in `package.json`; look with `npm pack --dry-run`).

## How to prove it
kind: check
- Clean installation from the lock file, without cache and without scripts, then compilation and tests. What fails without scripts is the list of those to approve, one by one.
- A manifest changed without the lock file has to break the pipeline: try it on a branch.
- Every address in the lock file belongs to the expected registry: one search for `resolved`, `source` or `url`.
- For a suspect version: whether it was ever installed is read in the history of the lock file and in the logs of the pipeline, not in today's folder. If it ran, treat it as an incident.

## What looks like it and is not
kind: not
- Install scripts of well known packages that compile or fetch a native part (`esbuild`, `sharp`, `better-sqlite3`): expected, to be approved by name.
- `go install tool@v1.2.3` or `npx tool@1.2.3` with an exact version: not perfect, and very different from `@latest`.
- A dependency from git with the complete hash of a commit: its content is fixed. It remains outside the scanners, and is worth a comment.
