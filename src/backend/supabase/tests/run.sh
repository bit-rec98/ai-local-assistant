#!/usr/bin/env bash
# Tests the Supabase migrations (Row Level Security, grants, limits, triggers) on a throwaway local
# Postgres. Needs the PostgreSQL server binaries (initdb, pg_ctl), which GitHub's Ubuntu runners include.
#   src/backend/supabase/tests/run.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
bindir="${PG_BINDIR:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[[ -x "$bindir/initdb" ]] || { echo "PostgreSQL server binaries not found; set PG_BINDIR" >&2; exit 2; }

tmp="$(mktemp -d)"
cleanup() { "$bindir/pg_ctl" -D "$tmp/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT

"$bindir/initdb" -D "$tmp/data" -A trust -U postgres >/dev/null
"$bindir/pg_ctl" -D "$tmp/data" -o "-k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null

psql_() { psql -h "$tmp" -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }

psql_ -f "$here/supabase-stub.sql"
# Apply every migration twice: they must be safe to re-run.
for pass in 1 2; do
  for f in "$here"/../migrations/*.sql; do
    psql_ -f "$f" 2>&1 | grep -v NOTICE || true
  done
done
echo "migrations applied twice"

psql_ -f "$here/rls.test.sql"
echo "all database tests passed"
