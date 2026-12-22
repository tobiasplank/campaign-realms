#!/usr/bin/env bash
# Go back to an older release of CampaignRealms (plan
# documentation/20261221_plan_next_stage/01_versioning.md, section 8). The
# server keeps the last five releases; this switches the link the deploy sets
# and restarts the service.
#
#   scripts/rollback.sh <incus-remote>                 to the release before the running one
#   scripts/rollback.sh <incus-remote> <version|id>    to that release
#   scripts/rollback.sh <incus-remote> --list          only shows the releases
#
# The database stays as it is, because migrations only go forward. A change
# entry with "rollback": false marks a release whose migration removed
# something older releases need; the script refuses to go behind it.
# Asks before it switches; --yes as the last argument skips the question.
set -euo pipefail

remote="${1:?usage: $0 <incus-remote> [<version|id> | --list] [--yes]}"
wanted=""
yes=false
for argument in "${@:2}"; do
  if [ "$argument" = "--yes" ]; then yes=true; else wanted="$argument"; fi
done
base=/var/www/realms

# No input: a command must not swallow the answer to the question below
on_server() { incus exec "${remote}:realms" -- "$@" </dev/null; }

# A field of a release's RELEASE file; empty for releases from before versions
field() { on_server sh -c "sed -n 's/^$2=//p' '$base/releases/$1/RELEASE' 2>/dev/null || true"; }

current="$(basename "$(on_server readlink -f "$base/current")")"
mapfile -t releases < <(on_server ls -1 "$base/releases" | sort)

target=""
before=""
for id in "${releases[@]}"; do
  version="$(field "$id" version)"
  mark=" "
  [ "$id" = "$current" ] && mark="*"
  echo "$mark $id ${version:-(no version)}"
  if [ -z "$wanted" ]; then
    if [ "$id" = "$current" ]; then target="$before"; fi
  elif [ "$wanted" = "$id" ] || { [ -n "$version" ] && [ "${wanted#v}" = "$version" ]; }; then
    target="$id"
  fi
  before="$id"
done
[ "$wanted" = "--list" ] && exit 0

if [ -z "$target" ]; then
  echo "no such release on the server${wanted:+: $wanted}" >&2
  exit 1
fi
if [ "$target" = "$current" ]; then
  echo "$target is already running" >&2
  exit 1
fi

# The newest release knows the strictest limit: its migrations are applied,
# also while an older release runs
floor=""
for id in "${releases[@]}"; do
  value="$(field "$id" floor)"
  if [ -n "$value" ] && [ "$(printf '%s\n%s\n' "$floor" "$value" | sort -V | tail -n 1)" = "$value" ]; then
    floor="$value"
    floor_text="$(field "$id" floor_version): $(field "$id" floor_reason)"
  fi
done
order="$(field "$target" order)"
if [ -n "$floor" ] && { [ -z "$order" ] || [ "$(printf '%s\n%s\n' "$floor" "$order" | sort -V | head -n 1)" != "$floor" ]; }; then
  echo "refused: nothing before $floor_text" >&2
  exit 1
fi

name="$(field "$target" version)"
echo "switching from $current to $target ${name:-(no version)}"
if ! $yes; then
  read -r -p "Go on? [y/N] " answer
  [ "$answer" = "y" ] || { echo "nothing changed"; exit 1; }
fi

on_server sh -c "ln -sfn '$base/releases/$target' '$base/current_tmp' && mv -Tf '$base/current_tmp' '$base/current'"
on_server systemctl restart realms

for _ in $(seq 1 20); do
  if on_server curl -fsS -o /dev/null http://127.0.0.1:4321/login; then
    echo "running: ${name:-$target}"
    exit 0
  fi
  sleep "${ROLLBACK_WAIT:-3}"
done
echo "the release does not answer; back again with: $0 $remote $current" >&2
exit 1
