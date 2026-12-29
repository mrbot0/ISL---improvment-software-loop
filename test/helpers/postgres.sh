#!/bin/sh
# A PostgreSQL to try with (test/machines.test.js), that also encrypts the connection. It keeps nothing.
#   sh test/helpers/postgres.sh <folder for its certificate>      then: docker rm -f isl-test-postgres
set -e
dir=$1; name=isl-test-postgres
mkdir -p "$dir"
at=$(cd "$dir" && (pwd -W 2>/dev/null || pwd))
MSYS_NO_PATHCONV=1 openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 7 \
  -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout "$at/server.key" -out "$at/server.crt" 2>/dev/null
MSYS_NO_PATHCONV=1 docker run -d --name "$name" -p 127.0.0.1:55432:5432 -e POSTGRES_USER=isl -e POSTGRES_PASSWORD=only-for-the-tests -v "$at:/certificate:ro" postgres:16-alpine \
  sh -c 'for f in key crt; do install -o postgres -m 600 /certificate/server.$f /tmp/server.$f; done; exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/server.crt -c ssl_key_file=/tmp/server.key -c fsync=off' > /dev/null
for _ in $(seq 60); do docker exec "$name" pg_isready -q -h 127.0.0.1 -U isl && exit 0; sleep 1; done
docker logs "$name"; exit 1
