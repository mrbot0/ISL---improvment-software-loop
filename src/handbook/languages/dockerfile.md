---
title: Dockerfile
about: Images that are small, are built again quickly, stop when asked, run without root and carry no secrets.
language: dockerfile
checked: 2026-12
versions: Docker Engine 29 and Dockerfile syntax 1.29 are the newest; BuildKit is the usual builder since Engine 23. With `# syntax=docker/dockerfile:1` at the top the newest syntax is fetched also by an older engine.
---
Every instruction is a layer that stays forever, also when the next one deletes its files, and the program of the container is process 1,
with duties an ordinary program does not have. Most faults of a Dockerfile come from forgetting one of the two.

## How it is written
kind: idiom
when: FROM, COPY --from, WORKDIR, RUN, npm ci, pip install, go build, multi-stage, alpine, slim, distroless
```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
```
- Two stages at least: compilers, test libraries and sources stay in the first. The last one starts from a base with only what runs.
- Install from the lock file: `npm ci`, `uv sync --locked`, `composer install --no-dev`. A plain `npm install` gives another image every week.
- One program for each container: no ssh, no supervisor, no cron beside the service.
- `COPY`, not `ADD`, which unpacks archives and downloads. For a download with a check: `ADD --checksum=sha256:… https://… /dst`.
- Alpine uses musl: compiled packages for Python or Node may be missing or slow, and programs built for glibc do not start. When in doubt, `-slim`.

## Layers and cache
kind: performance
when: COPY . ., --mount=type=cache, apt-get, apk add, --link, .dockerignore, cache-from, cache-to, buildx, layer
- From what changes seldom to what changes always: system packages, lists of dependencies, installation, sources. A `COPY . .` before the installation repeats it at every change.
- What is deleted in a later `RUN` still weighs, and can still be read. Install and clean in the same one:
```dockerfile
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
```
- `apt-get update` alone in its `RUN` stays in the cache for months, and the next `install` looks for packages that are gone.
- `chown -R` in a `RUN` copies all the files into a new layer: `COPY --chown=`, `COPY --chmod=`.
- `.dockerignore` with `.git`, `node_modules`, `dist`, `.env*` and keys. Without it the whole folder is sent, and every commit breaks the cache.
- In CI the cache of the machine is lost: `--cache-to type=registry,ref=…,mode=max` and `--cache-from` the same. Cache mounts are not exported.

## When a build must fail
kind: errors
when: RUN, set -e, SHELL, pipefail, curl, wget, heredoc, <<EOF, || true
- `RUN` uses `/bin/sh -c`, which sees only the last command of a pipe: `curl … | tar x` succeeds with a download that failed. `SHELL ["/bin/bash", "-o", "pipefail", "-c"]`, or save the file first and then unpack it.
- `curl -fsSL`: without `-f` the page of the error 404 is saved as if it were the file.
- `;` goes on after an error, `&&` does not. In a heredoc (`RUN <<EOF`, syntax 1.4+) put `set -e` in the first line.
- `RUN cd x` does not last to the next instruction: `WORKDIR`. The same for `export`: `ENV`, or the same `RUN`.
- Check at build time that it starts: `RUN ["/app/server", "--version"]` finds the missing library that would stop it in production.

## Process 1 and signals
kind: concurrency
when: CMD, ENTRYPOINT, exec, tini, --init, STOPSIGNAL, SIGTERM, HEALTHCHECK, entrypoint.sh, npm start
- `CMD ["node", "server.js"]`, with brackets and double quotes. `CMD node server.js` starts a shell in between, which may keep SIGTERM for itself: after 10 seconds the container is killed and the open requests are lost. `npm start` does the same.
- A script as `ENTRYPOINT` ends with `exec "$@"`, and `CMD` holds the default program.
- For process 1 a signal has no usual effect: a program that does not handle SIGTERM ignores it. Handle it, or use `docker run --init`, or `tini`, which also collects dead children.
- With brackets nothing expands variables: `["sh", "-c", "exec server --port $PORT"]` when one is needed.
- `HEALTHCHECK` is of Docker and Compose; Kubernetes ignores it and wants its own probes. The command must exist in the image: slim ones have no `curl`.
- The program listens on `0.0.0.0`: on `127.0.0.1` nobody reaches it from outside the container.

## Security of the image
kind: security
when: USER, ARG, ENV, --mount=type=secret, password, token, .npmrc, id_rsa, --privileged, docker.sock, latest, @sha256, chmod 777
- `ARG` and `ENV` stay in the image, and `docker history` shows them. For a token needed by the build, with `docker build --secret id=npmrc,src=$HOME/.npmrc .`:
```dockerfile
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
```
- A secret copied and deleted in a later layer is still there: consider it published, and change it.
- Without `USER` it runs as root. `RUN useradd --uid 10001 app` and `USER 10001`, by number: Kubernetes cannot check `runAsNonRoot` on a name. The files of the program belong to root and are only read.
- Base by digest, `node:24-slim@sha256:…`, with Renovate or Dependabot that moves it: `latest` changes under your feet, and a digest left alone never gets repairs.
- Build again every week also when the code does not change. `trivy image` or `docker scout cves` in CI.
- At run time `--read-only`, `--cap-drop=ALL`, `--security-opt no-new-privileges`. Mounting `/var/run/docker.sock`, or `--privileged`, gives away the machine.

## Values from outside and data
kind: data
when: ARG, ENV, VOLUME, EXPOSE, docker-compose, compose.yaml, env_file, volumes, ports, TARGETARCH, BUILDPLATFORM
- One image for all environments: addresses and keys come at start-up. An `ARG ENVIRONMENT=prod` makes images that were never tested.
- An `ARG` before `FROM` is seen only by `FROM`: write `ARG VERSION` again inside the stage.
- `EXPOSE` opens nothing. `ports: "5432:5432"` in Compose opens on all the addresses of the machine, past `ufw`: `"127.0.0.1:5432:5432"`.
- `VOLUME` in a Dockerfile makes a new unnamed volume at every run: leave the choice to who runs it.
- Files written in the container vanish with it: data in a named volume, logs on stdout.
- In Compose `depends_on` waits for the start, not for the service to be ready: `condition: service_healthy` and a `healthcheck`.
- Two architectures: `FROM --platform=$BUILDPLATFORM` for the stage that compiles, and `GOARCH=$TARGETARCH`; otherwise everything is emulated, and slow.

## Checks
kind: testing
when: hadolint, docker build --check, container-structure-test, dive, CI, --target
- `docker build --check .` reads the Dockerfile without building; `# check=error=true` at the top makes its warnings stop the build. `hadolint` also reads the shell inside `RUN`.
- A stage with the tests is skipped unless asked for: what the last stage does not need is not built. In CI `docker build --target test .` first.
- Then start the image as in production: read-only, without root, with a limit of memory. Ask for the health page; `docker stop` must end in less than 10 seconds, and not with 137.
- `docker history image` says what weighs: write the size in CI, and look when it jumps.

## Where people go wrong
kind: pitfalls
- 137 is a kill: for memory, or for a stop not heard. `docker inspect -f '{{.State.OOMKilled}}'` tells which.
- `COPY dir /dst` copies what is in the folder, not the folder. With more sources the target ends with `/`.
- `COPY . .` over an installed `node_modules` brings in modules compiled for another system.
- A script with CRLF gives `no such file or directory`; so does a program for another libc.
- `RUN` does not see the running database nor the network of Compose: migrations are a separate job.
- Slim images may lack `tzdata` and `ca-certificates`: wrong hours, TLS refused.
