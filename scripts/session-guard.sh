#!/usr/bin/env bash
# Stops a deploy that would shut out open pages while people are playing (plan
# documentation/20261221_plan_next_stage/01_versioning.md, section 6).
#
#   scripts/session-guard.sh <incus-remote> <RELEASE file of the new release>
#
# Such a release carries `min_client` in RELEASE (a change entry with
# "minClient": true) above the version that runs now. Only the number of
# sessions leaves the database. Sessions nobody ended are ignored after twelve
# hours. To deploy anyway, start the workflow by hand with "during_sessions".
set -euo pipefail

remote="${1:?usage: $0 <incus-remote> <RELEASE file>}"
release="${2:?usage: $0 <incus-remote> <RELEASE file>}"

minimum="$(sed -n 's/^min_client=//p' "$release")"
if [ -z "$minimum" ]; then
  echo "no change shuts out open pages"
  exit 0
fi

# Empty for a release from before versions: every open page is older then
running="$(incus exec "${remote}:realms" -- sh -c "sed -n 's/^order=//p' /var/www/realms/current/RELEASE 2>/dev/null || true" </dev/null)"
if [ -n "$running" ] && [ "$(printf '%s\n%s\n' "$minimum" "$running" | sort -V | head -n 1)" = "$minimum" ]; then
  echo "open pages may still save after this deploy"
  exit 0
fi

sessions="$(incus exec "${remote}:realms-db" -- \
  docker compose -f /opt/realms-db/compose.yml exec -T db \
  psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -At \
  -c "select count(*) from public.campaign_sessions where ended_at is null and started_at > now() - interval '12 hours'" </dev/null)"
[[ "$sessions" =~ ^[0-9]+$ ]] || { echo "could not count the running sessions" >&2; exit 1; }
if [ "$sessions" -gt 0 ]; then
  echo "stopped: open pages could not save after this deploy, and $sessions session(s) are running." >&2
  echo "Run the workflow again later, or start it by hand with during_sessions." >&2
  exit 1
fi
echo "no session is running"
