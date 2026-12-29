---
title: Containers
about: Images and the way they are run: user, base, secrets left in the layers, what the container may do to the machine, published ports.
group: platform
cwe: 250, 269, 732, 538, 1357
owasp: A02:2025, A03:2025
checked: 2026-12
---
A container is a process of the machine with a limited view, not a small machine. How much it can do outside depends on the user,
on the rights and on what was mounted: things that are decided in two files that few read again.

## What goes wrong
kind: danger
- The process runs as `root`: a hole in the program, together with one in the kernel or a mounted folder, becomes the control of the machine.
- `/var/run/docker.sock` inside a container is `root` on the host, also when it is mounted read-only: who can speak to it starts another container with the disk of the host.
- Secrets passed with `ARG`, `ENV` or `COPY` remain in the image even if a later line deletes them.
- A base with a movable tag changes without notice; one never rebuilt collects known holes.
- `ports: "5432:5432"` publishes on all the interfaces, and Docker writes its own rules before those of `ufw`: the database is on the internet.
- Severity: critical for the socket or `--privileged` in a program reachable from outside and for secrets in public images; high for `root` with mounted folders; medium for `root` alone.

## How to recognise it in the code
kind: signs
when: FROM node, FROM python, FROM golang, FROM ubuntu, FROM alpine, USER root, ENTRYPOINT, WORKDIR, COPY . ., COPY --from, apt-get install, apk add, :latest, --privileged, privileged: true, docker.sock, cap_add, SYS_ADMIN, network_mode: host, pid: host, security_opt, seccomp:unconfined, .dockerignore, docker run, docker-compose, docker build
- No `USER` in the last stage, or `USER root` never followed by another.
- `FROM node`, `FROM python:latest`: without a version and without a digest. A version out of support.
- `ARG NPM_TOKEN`, `ENV DB_PASSWORD=…`, `COPY . .` without `.dockerignore`: `.git`, `.env`, keys and dumps go in.
- `curl … | sh`, `ADD https://…` without a comparison of the digest.
- Compilers, shell, package managers and sources in the image that runs.
- `chmod -R 777`, code owned by the same user that runs it: a hole in writing becomes execution.
- `privileged: true`, `cap_add: [SYS_ADMIN]`, `seccomp:unconfined`, `network_mode: host`, `pid: host`, volumes such as `/`, `/etc`, `/var/run/docker.sock`.
- No limit on memory, processes and processor.

## The image
kind: safe
when: ENTRYPOINT, WORKDIR, multi-stage, digest, distroless, slim, build, secret, .dockerignore
- Two stages: one builds, the other receives only what is needed. A small base with support (`-slim`, distroless, or the one your company maintains).
- Version and digest together: `FROM node:24-slim@sha256:…`, updated by a program (Renovate, Dependabot) that opens a request.
- A user with a number, not only a name: `USER 10001`. Kubernetes can then verify that it is not `root`.
- Files of the program owned by `root` and only readable; one folder where it may write, declared.
- Install from the lock file (`npm ci --omit=dev`, `uv sync --frozen`, `pip install --require-hashes`), without recommended packages, cleaning in the same `RUN`.
- Secrets of the build only with `RUN --mount=type=secret`. Those of the program arrive when it starts, from files or from the manager.
- `.dockerignore` that begins with `*` and then lets in what is needed.
- Rebuild every week also without changes in the code: the holes are in the base. Scan at each build and block on those that have a repair (`trivy image --ignore-unfixed --severity HIGH,CRITICAL`).
- Publish with provenance and list of the contents (`docker buildx build --provenance=true --sbom=true`), sign, and verify the signature with the identity of who signed.

### for: dockerfile
```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
USER 10001
CMD ["node", "dist/server.js"]
```
Add the digest to both `FROM`. `CMD` in the form of a list, so that no shell is in between and the signals arrive.

## How it is run
kind: safe
when: docker run, compose, ports, volumes, privileged, cap_drop, read_only, tmpfs, limits, network, socket
- Take everything away, then add what is missing: `--cap-drop=ALL`, `--security-opt=no-new-privileges`, `--read-only` with a `tmpfs` on `/tmp`. To listen below port 1024, better a higher port than a capability.
- Never `--privileged`. If a tool asks for the socket (reverse proxy, monitoring, runner), put in front a proxy that allows only the calls it needs, or use an engine without `root`.
- Mount the single file or folder, `:ro` when it is only read.
- Limits: `--memory`, `--cpus`, `--pids-limit`.
- Ports: those of the machine only on `127.0.0.1:5432:5432`; between containers no port is published, a common network is enough. One network for each group that must speak.
- Engine without `root` or with `userns-remap` where possible. Keep `runc`, `containerd` and Docker up to date: the ways out of a container are repaired there.
- To run code of others (tests of strangers, plugins) a container is not enough: gVisor, Kata or a virtual machine.

### for: yaml
```yaml
services:
  api:
    image: registry.example.com/api@sha256:…
    user: "10001"
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 200
    mem_limit: 512m
    ports: ["127.0.0.1:8080:8080"]
    secrets: [db_password]
```

## How to prove it
kind: check
when: test, image, scan, docker, trivy
- `docker run --rm --entrypoint id image`: not `uid=0`. In an image without a shell read `docker inspect -f '{{.Config.User}}' image`.
- `docker history --no-trunc image` and a search in the layers (`trivy image --scanners secret`): no token.
- Start it with `--read-only --cap-drop=ALL` and run the tests on it: what fails says what is really needed.
- `docker exec` and try to write in the folder of the program: refused.
- From another machine ask for the ports of the database and of the panels: closed.
- `hadolint Dockerfile` and `trivy config .` in the pipeline.
- After the repair the program still starts, writes where it has to, and stops within ten seconds when asked.

## What looks like it and is not
kind: not
- `root` in the first stages: it does not reach the image that runs.
- Images whose program starts as `root` and lowers itself (official ones of PostgreSQL, nginx): accepted, or use the variant without privileges.
- Known holes in packages that the program never calls: to be updated with the base, not an alarm for each one.
- `privileged` in a builder thrown away after each build, isolated from the rest: a choice to be written down.
