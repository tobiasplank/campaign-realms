#!/usr/bin/env bash
# Apply pending migrations from supabase/migrations to realms-db (infra repo,
# ansible/roles/realms_db).
#
#   scripts/db-migrate.sh <incus-remote>     e.g. production (CI) or nur-inc-001
#
# The SQL goes through `incus exec` into the Postgres container, so no database
# port or password is needed. Each migration runs in one transaction together
# with its entry in supabase_migrations.schema_migrations; applied versions are
# skipped. Migrations with their own begin/commit commit at that point; the
# history entry follows right after. Migrations run before the new release
# goes live, so they must stay compatible with the release that is still
# running.
set -euo pipefail

remote="${1:?usage: $0 <incus-remote>}"
dir="$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations"

psql() {
  incus exec "${remote}:realms-db" -- \
    docker compose -f /opt/realms-db/compose.yml exec -T db \
    psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -At "$@"
}

psql -c "
  set client_min_messages = warning;
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (
    version text primary key,
    name text,
    statements text[]
  );"

applied="$(psql -c "select version from supabase_migrations.schema_migrations")"

shopt -s nullglob
count=0
for file in "$dir"/*.sql; do
  base="$(basename "$file" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  if grep -qx "$version" <<<"$applied"; then
    continue
  fi
  [[ "$version" =~ ^[0-9]+$ ]] || { echo "invalid migration name: $base" >&2; exit 1; }

  echo "applying $base"
  {
    echo "set client_min_messages = warning;"
    cat "$file"
    printf "\ninsert into supabase_migrations.schema_migrations (version, name) values ('%s', '%s');\n" \
      "$version" "${name//\'/\'\'}"
  } | psql --single-transaction -f -
  count=$((count + 1))
done

echo "migrations applied: $count"
