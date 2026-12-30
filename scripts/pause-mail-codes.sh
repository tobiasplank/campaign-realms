#!/usr/bin/env bash
# The last way in when no mail gets out and no admin can reach the admin area:
# pauses the codes by mail for at most 24 hours, or ends the pause. Accounts
# with an authenticator app still need their code (src/lib/auth/mailPause.ts).
#
#   scripts/pause-mail-codes.sh <incus-remote> <admin user name> on|off
#
# It is written to the audit log in the name of that admin.
set -euo pipefail

remote="${1:?usage: $0 <incus-remote> <admin user name> on|off}"
name="${2:?usage: $0 <incus-remote> <admin user name> on|off}"
case "${3:-}" in
  on) on=true ;;
  off) on=false ;;
  *) echo "usage: $0 <incus-remote> <admin user name> on|off" >&2; exit 2 ;;
esac
[[ "$name" =~ ^[A-Za-z0-9_-]{3,24}$ ]] || { echo "not a user name: $name" >&2; exit 2; }

ends="$(incus exec "${remote}:realms-db" -- \
  docker compose -f /opt/realms-db/compose.yml exec -T db \
  psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -At \
  -c "select coalesce(public.pause_mail_codes((select id from public.profiles where lower(username) = lower('$name')), $on)::text, 'none')" </dev/null)"
if [ "$ends" = none ]; then echo "codes by mail are asked for"; else echo "codes by mail are paused until $ends"; fi
