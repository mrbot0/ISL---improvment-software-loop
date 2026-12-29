---
title: Build and delivery pipelines
about: GitHub Actions, GitLab CI, Jenkins: titles that become commands, code of strangers run with secrets, actions that change, tokens too strong.
group: platform
cwe: 78, 94, 829, 494, 269, 522
owasp: A03:2025, A08:2025
checked: 2026-12
---
A pipeline runs code by profession, has the keys of production, and is changed by a file in the repository. Who manages to put a
word in the right place publishes in the name of the project.

## What goes wrong
kind: danger
- The title of a request, the name of a branch or the text of an issue is pasted into a script and becomes a command, with the token and the secrets of the job.
- The code of a stranger is run by a job that has secrets: the tests, the `package.json`, the `Makefile` were written by the stranger.
- The action of others is referred to by a tag; who takes that account moves the tag, and all the projects run the new code. It happened to thousands of repositories in March 2025.
- A cache or an artefact written by an unsafe job is read by the one that publishes.
- A runner of the company that stays on after a job keeps files, credentials and a way into the network.
- Severity: critical if a stranger can run code with secrets or with writing on the repository; high if a collaborator can take what is not theirs; medium for movable references and wide tokens without a known way.

## How to recognise it in the code
kind: signs
when: pull_request_target, workflow_run, issue_comment, github.event, github.head_ref, ${{, uses:, GITHUB_TOKEN, secrets: inherit, self-hosted, actions/checkout, actions/cache, GITHUB_ENV, GITHUB_OUTPUT, id-token, write-all, .gitlab-ci.yml, CI_MERGE_REQUEST_TITLE, CI_JOB_TOKEN, before_script, Jenkinsfile, withCredentials, npm publish, twine upload, docker login
- `${{ github.event.issue.title }}`, `.comment.body`, `.pull_request.title`, `.head_ref`, `.commits[0].message`, `inputs.*` inside `run:` or `actions/github-script`.
- `pull_request_target`, `issue_comment` or `workflow_run` followed by a checkout of the code of the request (`head.sha`, `refs/pull/…`), by an installation or by a test.
- `uses: owner/action@v4`, `@main`; `docker://image:latest`; scripts downloaded and run (`curl … | bash`); `npx tool` without a version.
- No `permissions:`, or `write-all`; secrets at the level of the workflow instead of the step; `secrets: inherit`; `echo` of a secret, `set -x`, `env` printed.
- Values from outside written in `$GITHUB_ENV`, `$GITHUB_PATH`: a line break adds a variable of theirs.
- `if: github.actor == 'dependabot[bot]'` as a check of identity, or a label that stays valid when new commits arrive.
- `self-hosted` in a public repository.
- GitLab: secrets not “protected” or not “masked”, pipelines of forks run in the parent project. Jenkins: `sh "deploy ${params.NAME}"` with double quotes, `Jenkinsfile` of a request run with global credentials.
- Permanent keys of cloud and registries where OpenID Connect could be used.

## The safe way
kind: safe
when: workflow, permissions, secrets, pull_request, runner, action, pin, sha, token, oidc, environment, publish, deploy, cache
- What comes from outside goes into the step as an environment variable, and the script uses it in quotes. The expression `${{ }}` is replaced before the shell sees the text.
- Two jobs for the requests of strangers: one without secrets and with reading only, which runs their code; another with the rights, which never runs it and treats the result as data.
- `pull_request_target` only to label and comment. GitHub announced its block by default in public repositories from 2 December 2026, and `actions/checkout` 7 refuses the code of a fork in it: do not switch these protections off.
- Actions of others by whole commit, with the version in a comment, updated by a program after some days of waiting. Fewer actions: a line of script is often enough.
- `permissions: {}` at the top, then for each job what it needs. `persist-credentials: false` in the checkout, unless the job must push.
- Secrets in an `environment` with approval and branch, given to the single step. Better none: OpenID Connect with the cloud, trusted publishing for npm and PyPI.
- What is published is built by a clean job: no cache shared with requests, installation from the lock file, `--ignore-scripts` where possible, provenance signed.
- Runners that live for one job, in a network that reaches only what is needed.
- The files of the pipeline have owners (`CODEOWNERS`) and a mandatory review; the main branch is protected also from administrators.

### for: yaml
```yaml
permissions: {}
jobs:
  test:
    permissions: { contents: read }
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@<40 characters of the commit> # v7.0.0
        with: { persist-credentials: false }
      - run: node scripts/check-title.mjs "$TITLE"
        env: { TITLE: "${{ github.event.pull_request.title }}" }
```
GitLab: variables “protected” and “masked and hidden”, `id_tokens:` for the cloud, `include:` with a commit in `ref`, `rules:` with `$CI_COMMIT_REF_PROTECTED == "true"` on the jobs that publish. In `script:` the variables are of the shell: always in quotes.

### for: groovy
```groovy
withEnv(["NAME=${params.NAME}"]) { sh 'deploy "$NAME"' }   // single quotes: the shell reads the variable, Groovy does not
withCredentials([string(credentialsId: 'deploy', variable: 'TOKEN')]) { sh 'curl -H "Authorization: Bearer $TOKEN" "$URL"' }
```
Credentials in the folder that uses them, not global. Requests of forks: trust only the `Jenkinsfile` of the main branch. No builds on the controller.

### for: shell
`set -euo pipefail`, variables in quotes, `--` before names from outside, no `eval`. Check the digest of what is downloaded: `echo "$SUM  tool.tgz" | sha256sum -c -`. Secrets from standard input (`docker login --password-stdin`), not among the arguments. For values on more lines in `$GITHUB_OUTPUT` a delimiter made at random.

## How to prove it
kind: check
when: test, zizmor, actionlint, workflow, pipeline
- `zizmor .github/workflows` finds injections, movable references, wide tokens; `actionlint` finds errors of form and of shell. In the pipeline, both.
- In a private trial repository open a request with the title `a"; echo INJECTED; "`: in the log the words appear as text of the title and not as the output of a command.
- From a fork open a request that prints the length of a secret: zero.
- In the job that tests, a trial of writing (a comment, a tag) with its token: refused.
- Search `uses:` for references that are not 40 characters long: none left. The version in the comment is the one of that commit: compare it on the page of the project.
- After the repair the pipeline still publishes: try with a version for trials.

## What looks like it and is not
kind: not
- `${{ }}` with values that nobody outside can choose: `github.sha`, `github.run_id`, `matrix.*` written in the file.
- `${{ }}` inside `if:`, `with:` or `env:`: no shell reads it there. Look at what the action does with it.
- `pull_request_target` that does not take the code of the request and does not run anything from it.
- Actions of the same repository by path (`./.github/actions/…`).
