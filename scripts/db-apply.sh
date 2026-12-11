#!/usr/bin/env bash
# Apply supabase/migrations/*.sql to the live project through the Supabase
# Management API query endpoint, recording each one in
# supabase_migrations.schema_migrations. Already-recorded versions are skipped.
#
# Needs: SUPABASE_ACCESS_TOKEN (never echoed), curl, jq.
# Optional: SUPABASE_PROJECT_REF (default: the Yedalio project).
set -euo pipefail

REF="${SUPABASE_PROJECT_REF:-splafkvueovbfavyllfd}"
API="https://api.supabase.com/v1/projects/${REF}/database/query"
DIR="$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations"
QUOTE_TAG='$yedalio_migration$'

if [[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  echo "SUPABASE_ACCESS_TOKEN is not set" >&2
  exit 1
fi

# Run one SQL string; prints the JSON result, exits non-zero on API error.
# The token is passed to curl through a process substitution so it never
# appears in argv or in output.
run_sql() {
  local body response status
  body="$(jq -n --arg q "$1" '{query: $q}')"
  response="$(curl -sS -X POST "$API" \
    -H @<(printf 'Authorization: Bearer %s\n' "$SUPABASE_ACCESS_TOKEN") \
    -H 'Content-Type: application/json' \
    --data-binary "$body" \
    -w '\n%{http_code}')"
  status="${response##*$'\n'}"
  response="${response%$'\n'*}"
  if [[ "$status" != 2* ]]; then
    echo "Query failed (HTTP $status): $(jq -r '.message // .' <<<"$response" 2>/dev/null || echo "$response")" >&2
    return 1
  fi
  printf '%s' "$response"
}

run_sql "create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  name text,
  statements text[]
);" >/dev/null

applied="$(run_sql 'select version from supabase_migrations.schema_migrations' | jq -r '.[].version')"

count=0
for file in "$DIR"/*.sql; do
  base="$(basename "$file" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  if [[ ! "$base" =~ ^[0-9]+_[a-z0-9_]+$ ]]; then
    echo "Bad migration file name: $base (want NNNN_snake_name.sql)" >&2
    exit 1
  fi
  if grep -qxF "$version" <<<"$applied"; then
    continue
  fi
  sql="$(cat "$file")"
  if [[ "$sql" == *"$QUOTE_TAG"* ]]; then
    echo "$base contains the reserved quote tag $QUOTE_TAG" >&2
    exit 1
  fi
  echo "Applying $base"
  run_sql "begin;
$sql
;
insert into supabase_migrations.schema_migrations (version, name, statements)
values ('$version', '$name', array[${QUOTE_TAG}${sql}${QUOTE_TAG}]);
commit;" >/dev/null
  count=$((count + 1))
done

if [[ "$count" -eq 0 ]]; then
  echo "Nothing to apply; database is up to date."
else
  echo "Applied $count migration(s)."
fi
