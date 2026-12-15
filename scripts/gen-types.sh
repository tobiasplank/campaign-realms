#!/usr/bin/env bash
# Regenerates src/types/supabase.generated.ts from the LOCAL Supabase stack
# ([DB-8], [WORK-5]): the postgres-meta container of `supabase start` renders
# the schema, this script adds the header. Never point it at production.
#
#   pnpm db:types                       (Docker)
#   CONTAINER_CLI=podman pnpm db:types  (Podman; set DOCKER_HOST as for supabase)
set -euo pipefail

cli="${CONTAINER_CLI:-docker}"
container="${PG_META_CONTAINER:-supabase_pg_meta_supabase_campaign-realms}"
out="$(cd "$(dirname "$0")/.." && pwd)/src/types/supabase.generated.ts"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

{
  cat <<'HEADER'
// GENERATED FILE - do not edit by hand.
// Source: the local Supabase schema (public), rendered by postgres-meta.
// Regenerate after every migration with `pnpm db:types` (scripts/gen-types.sh),
// never from the production database. Domain types (roles, modules, ...)
// live in ./database.types.ts.

HEADER
  "$cli" exec "$container" sh -c 'node -e "fetch(\"http://localhost:8080/generators/typescript?included_schemas=public,graphql_public\").then((r) => { if (!r.ok) process.exit(1); return r.text(); }).then((t) => process.stdout.write(t))"'
} > "$tmp"

chmod 644 "$tmp"
mv "$tmp" "$out"
trap - EXIT
echo "Wrote $out"
