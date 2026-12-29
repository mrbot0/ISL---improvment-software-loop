---
title: Pipelines: GitHub Actions, GitLab CI, Azure, Jenkins
about: Pipelines that finish soon, fail when something is wrong, never deploy twice, and can be tried without twenty commits.
uses: .github/workflows, runs-on:, actions/checkout, actions/cache, workflow_dispatch, workflow_call, .gitlab-ci.yml, gitlab-ci, before_script, azure-pipelines.yml, vmImage, Jenkinsfile, withCredentials, .circleci/config.yml, bitbucket-pipelines.yml, actionlint, zizmor
checked: 2026-12
versions: GitHub Actions no longer has Node 20 since September 2026: actions need Node 24, so an old major of an action may stop working. Jenkins needs Java 21 or 25 since 2.555.1 (April 2026).
---
A pipeline is a program that runs on a machine made a moment before, in a shell with options of its own, and nobody watches it while
it runs. Its worst fault is not being red: it is being green when a step did nothing.

## Steps that fail when they must
kind: errors
when: run:, script:, set -e, pipefail, continue-on-error, allow_failure, || true, continueOnError, failFast, exit code, if: always(), if-no-files-found, succeeded(), shell:, catchError
- GitHub on Linux runs `run:` with `bash -e`: in `test | tee log` the error of the first command is lost. With `shell: bash` written out it adds `pipefail`. GitLab stops at the first line that fails, but not inside a pipe: `set -o pipefail` in the script.
- PowerShell on Windows runners looks only at the exit code of the last native command of the step: one command for each step, or a check of `$LASTEXITCODE` after each.
- Azure Pipelines: `script:` with several lines on Windows goes on after an error; on Linux `bash` too, without `set -e`.
- `continue-on-error`, `allow_failure: true`, `|| true`: each needs a written reason. A check that may always fail is not a check.
- A test command that finds no tests often ends well: use the option that refuses it, or count the results.
- `if: always()` runs also after a cancellation: for collecting reports `if: ${{ !cancelled() }}`. A step after a failed one is skipped without it, reports included.
- A job skipped by a condition counts as passed for a required check in GitHub; a workflow skipped by `paths:` leaves it waiting for ever. One last job with `needs: [all]` and `if: always()`, which fails unless every result is `success` or a skip that was expected.
- `actions/upload-artifact` only warns when there is no file: `if-no-files-found: error`.

## When it runs, and two at the same time
kind: concurrency
when: concurrency, cancel-in-progress, group:, workflow_dispatch, schedule, cron, rules:, only:, workflow:rules, interruptible, resource_group, lockBehavior, disableConcurrentBuilds, on: push, pull_request, paths:, needs:
- Tests of a branch: cancel the old run. `concurrency: { group: "test-${{ github.ref }}", cancel-in-progress: true }`; in GitLab `interruptible: true`.
- Releases: one at a time and never cut in the middle. `cancel-in-progress: false` for a group with the name of the environment; GitLab `resource_group: production`; Jenkins `disableConcurrentBuilds()`.
- In GitHub a group keeps one run waiting by default: a third one takes its place. For releases that must all happen that is not enough: the step has to deploy what is newest.
- `on: [push, pull_request]` without a filter runs everything twice for each commit of a request: `push` only on the main branch. In GitLab the same doubling is avoided with `workflow: rules`.
- `rules:` of GitLab stops at the first that matches; do not mix it with `only` and `except`.
- `schedule` is in UTC unless it is said otherwise, can start late or be skipped under load, runs only from the main branch, and GitHub switches it off after 60 days without activity in a public repository.
- What is pushed with `GITHUB_TOKEN` does not start other workflows: call them with `workflow_call`, or use the token of an app.

## Time: caches, order, parts in parallel
kind: performance
when: cache, actions/cache, setup-node, hashFiles, key:, restore-keys, matrix, strategy, parallel, needs, fetch-depth, timeout-minutes, services:, shard, artifacts, max-parallel
- Read first which step takes the time. Usually installation, build of the image, or tests in one row.
- Key of a cache: system, version of the tool, hash of the lock file. Keep the store of the package manager (`~/.npm`), not `node_modules`. `actions/setup-node` with `cache: npm` does it alone.
- A cache can be missing or old at any moment: the job must work without it. To pass files from one job to another there are artefacts.
- In GitHub the caches written by a branch are not seen by other branches; those of the main branch are seen by all. Caches unused for 7 days are deleted.
- `needs:` lets a job begin as soon as its own are done, instead of waiting for the whole stage. Quick checks (style, types) first and separate from the slow ones.
- Tests in parts: the shard option of the runner with a matrix. `fail-fast: false` when one wants to see all the results.
- `timeout-minutes` on each job: the default of GitHub is 360. The same in GitLab with `timeout:`.
- The checkout takes only the last commit: `fetch-depth: 0` only for who reads the history (versions, changed files). `git describe` and `git diff main...` otherwise give wrong answers.
- Images: `docker/build-push-action` with `cache-from` and `cache-to` `type=gha` or on the registry.

## The same result each time
kind: tooling
when: npm ci, npm install, pip install, ubuntu-latest, node-version, python-version, image:, latest, lock, --frozen-lockfile, tool-versions, container:, runs-on
- Installation from the lock file: `npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`, `uv sync --locked`, `poetry install` after `poetry check --lock`, `composer install`, `bundle config set frozen true`.
- `ubuntu-latest` and `image: node:latest` change under your feet: a named version. The version of the language comes from a file of the project (`.nvmrc`, `.python-version`, `global.json`) and not from the pipeline.
- What the pipeline does can be done on a computer: the commands live in scripts of the project (`npm run check`, `make test`), the pipeline calls them.
- Build once: the same package or image, named by its digest, passes from test to production. Building again for each environment releases something that nobody has tested.
- Time zone, language and order of the files differ from the computer of who wrote the test: `TZ=UTC`, and no test that depends on them.

## Values, expressions and conditions
kind: pitfalls
when: ${{, env:, outputs, GITHUB_OUTPUT, GITHUB_ENV, if:, inputs, vars., secrets., fromJSON, extends, !reference, include:, $(, $[, dotenv, variables:, credentials
- Everything is text. `if: ${{ inputs.deploy }}` with `'false'` as text is true: compare with `== 'true'`, or declare the input `type: boolean`. In a `workflow_dispatch` `inputs.x` keeps the boolean, `github.event.inputs.x` is text.
- `if: "${{ a }} && b"` is a text that is not empty, so always true: the whole condition in one expression.
- YAML: `on` and `yes` may be read as booleans, `3.10` becomes `3.1`: quotes around versions.
- A variable written in `$GITHUB_ENV` is seen from the next step on. Each step is a new shell: `cd`, `export` and `source` do not last. A value for another job goes through `outputs`.
- In GitHub `secrets` cannot be read in an `if` of a step: put it in `env` and test that. Requests from forks and from Dependabot receive no secrets: the step must be skipped, not fail.
- In GitLab `extends` joins maps and replaces lists: `script` of the parent disappears. `!reference [.base, script]` keeps it. Protected variables are empty on branches that are not protected.
- Azure: `$(x)` is replaced when the task begins, `${{ x }}` when the file is read, `$[x]` when the job begins.
- Jenkins: in double quotes Groovy puts the value into the text, secret included; in single quotes the shell reads it from the environment.

## Releasing from a pipeline
kind: data
when: deploy, environment, release, tag, publish, rollback, migration, approval, smoke, id-token, docker push, kubectl, terraform apply, semantic-release, when: manual
- The order: build, test, publish the package, change the database in a way that suits old and new, release, check from outside, and only then declare it done.
- The step that releases can run twice without harm: a job that broke in the middle is started again by somebody. Publishing a version that already exists is a success, not an error.
- After the release ask the program which version it runs, and one true request. If it does not answer in time, go back by itself to the version before, whose digest was kept.
- Environments with approval and allowed branches (`environment:`), not a condition on the name of who pushed.
- Access to the cloud with OpenID Connect (`id-token: write`) in place of permanent keys.
- `terraform apply` on the plan that was read (`-out=plan.bin`), with the lock of the state.

## Trying and repairing
kind: testing
when: actionlint, zizmor, act, gitlab-ci-local, CI Lint, workflow_dispatch, ACTIONS_STEP_DEBUG, replay, declarative-linter, flaky, rerun
- Before pushing: `actionlint` (it checks expressions and shell too), `zizmor` for security; in GitLab the CI Lint with the simulation of a branch; in Jenkins `declarative-linter` and Replay.
- To try a workflow that is only on a branch: a temporary `push` on that branch. `workflow_dispatch` appears only once the file is on the main branch.
- A test that fails now and then: do not start it again until it passes. Collect how often, repair or put it aside with an owner and a date.
- On a failure keep what is needed to understand: logs, screenshots, reports, with `retention-days`. No environment printed whole.
- Read the first error, not the last: the last is usually a consequence.
