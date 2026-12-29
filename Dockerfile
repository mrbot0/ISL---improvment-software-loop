# ISL in a container. With PostgreSQL beside it, and for more machines, see compose.yaml and ISL.md, "In containers".
FROM node:24-bookworm-slim AS pages
WORKDIR /isl
COPY dashboard/package.json dashboard/package-lock.json dashboard/
RUN npm --prefix dashboard ci
COPY src src
COPY dashboard dashboard
RUN npm --prefix dashboard run build

FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssh-client tini \
 && rm -rf /var/lib/apt/lists/* \
 # The folders of the projects belong to whoever made them on the machine outside.
 && git config --system --add safe.directory '*' \
 && mkdir -p /data /projects && chown node:node /data /projects && chmod 700 /data
WORKDIR /isl
COPY package.json package-lock.json ./
# Without its scripts, as .npmrc says; and what npm may leave out without a word has to be there.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force \
 && node -e "new (require('better-sqlite3-multiple-ciphers'))(':memory:').close()"
# They stay of root: what runs here cannot change ISL itself.
COPY . .
COPY --from=pages /isl/dashboard/dist dashboard/dist

ENV NODE_ENV=production ISL_DATA_DIR=/data
USER node
VOLUME /data
EXPOSE 7878 7879
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 7878}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["tini", "--"]
CMD ["node", "supervisor.mjs"]
