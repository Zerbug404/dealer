#!/usr/bin/env bash
# Starts or stops a throwaway Postgres for `pnpm test` on port 54329.
# Uses Docker when available, otherwise a local Postgres install (initdb + pg_ctl).
set -euo pipefail

action="${1:-start}"
port=54329
name=dealer-test-db

if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  case "$action" in
    start)
      docker run -d --rm --name "$name" -p "$port:5432" \
        -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=dealer_test postgres:17 >/dev/null
      until docker exec "$name" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
      echo "Test database running on localhost:$port" ;;
    stop) docker stop "$name" >/dev/null && echo "Test database stopped" ;;
  esac
  exit 0
fi

bin="$(dirname "$(command -v pg_ctl || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")"
data="${TMPDIR:-/tmp}/dealer-test-db"
case "$action" in
  start)
    [ -d "$data" ] || "$bin/initdb" -D "$data" -U postgres --auth=trust >/dev/null
    "$bin/pg_ctl" -D "$data" -o "-p $port -k $data" -l "$data/log" start >/dev/null
    echo "Test database running on localhost:$port" ;;
  stop) "$bin/pg_ctl" -D "$data" stop >/dev/null && echo "Test database stopped" ;;
esac
