#!/usr/bin/env bash
# A section and its key belong together (documentation/rules/characters.md): when two
# devices store the first revision of a character section at the same moment,
# one counts, with its own key, and the other hears of the conflict; grants of
# an NPC that two DMs replace at once come from one of them.
# scripts/db-roles.sql runs in one connection and can't show that, so this one
# opens two: the first keeps its transaction open until the second waits for
# it. Neither depends on how fast the machine is.
#
# The rows have to be stored for that, so it runs only on a database made for
# tests (CI, or a throwaway container with all migrations), never on the local
# stack: it leaves accounts and a campaign behind. The name of the container
# is therefore always given:
#
#   CONTAINER_CLI=podman scripts/db-first-save.sh <container> --throwaway
set -euo pipefail

CONTAINER="${1:-}"
if [ -z "$CONTAINER" ] || [ "${2:-}" != "--throwaway" ]; then
  echo "Usage: scripts/db-first-save.sh <container> --throwaway (stores test rows in this database)" >&2
  exit 2
fi
sql() { "${CONTAINER_CLI:-docker}" exec -i "$CONTAINER" psql -U postgres -d postgres -X -q -A -t -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$@"; }

sql > /dev/null <<'SQL'
create schema first_save;
grant usage on schema first_save to authenticated;
create table first_save.ids (name text primary key, id uuid not null default gen_random_uuid());
grant select on first_save.ids to authenticated;
create function first_save.id(p_name text) returns uuid language sql stable as $$ select id from first_save.ids where name = p_name $$;
create function first_save.bytes(p_device text, p_length integer) returns bytea language sql immutable as $$ select decode(repeat(p_device, p_length), 'hex') $$;
create function first_save.key(p_device text, p_length integer) returns text language sql immutable as $$ select translate(encode(first_save.bytes(p_device, p_length), 'base64'), E'\n', '') $$;
-- What a device sends for the first revision: everything of it carries the device's mark
create function first_save.save(p_name text, p_device text, p_dm_key integer default null) returns text language plpgsql as $$
begin
  perform public.create_character_section(first_save.id(p_name), 'sheet', 1, first_save.bytes(p_device, 12), first_save.bytes(p_device, 1024),
    first_save.bytes(p_device, 64), first_save.bytes(p_device, 1181), p_dm_key);
  return 'done';
end $$;
-- The grants of the NPC's card for the DM key and the campaign key
create function first_save.grants(p_device text, p_campaign_key integer default 1) returns text language plpgsql as $$
begin
  perform public.replace_npc_grants(first_save.id('npc'), jsonb_build_array(
    jsonb_build_object('section', 'card', 'recipientKind', 'campaign_gm', 'campaignKeyVersion', 1, 'wrappedKey', first_save.key(p_device, 1181)),
    jsonb_build_object('section', 'card', 'recipientKind', 'campaign', 'campaignKeyVersion', p_campaign_key, 'wrappedKey', first_save.key(p_device, 61))));
  return 'done';
end $$;
-- The NPC's sheet under a new key
create function first_save.reseal(p_device text, p_revision integer) returns text language plpgsql as $$
begin
  perform public.reseal_npc_section(first_save.id('npc'), 'sheet', 1, p_revision, first_save.bytes(p_device, 12), first_save.bytes(p_device, 1024), first_save.bytes(p_device, 64),
    jsonb_build_array(jsonb_build_object('section', 'sheet', 'recipientKind', 'campaign_gm', 'campaignKeyVersion', 1, 'wrappedKey', first_save.key(p_device, 1181))));
  return 'done';
end $$;
-- An ordinary save of the NPC's sheet that stops halfway: it holds the section, not yet the character
create function first_save.slow_save(p_device text, p_revision integer) returns text language plpgsql as $$
begin
  perform 1 from public.character_sections s where s.character_id = first_save.id('npc') and s.section = 'sheet' for update;
  perform first_save.hold();
  update public.character_sections s
     set revision = p_revision, iv = first_save.bytes(p_device, 12), ciphertext = first_save.bytes(p_device, 1024), owner_signature = first_save.bytes(p_device, 64)
   where s.character_id = first_save.id('npc') and s.section = 'sheet' and s.revision = p_revision - 1;
  return case when found then 'done' else 'nothing' end;
end $$;
-- The same save, stopped where it has counted its bytes and not yet reached the character
create function first_save.count_bytes() returns void language sql security definer as $$ select 1 from public.storage_usage for update $$;
create function first_save.counted_save(p_device text, p_revision integer) returns text language plpgsql as $$
begin
  perform first_save.count_bytes();
  perform first_save.hold();
  update public.character_sections s
     set revision = p_revision, iv = first_save.bytes(p_device, 12), ciphertext = first_save.bytes(p_device, 1024), owner_signature = first_save.bytes(p_device, 64)
   where s.character_id = first_save.id('npc') and s.section = 'sheet' and s.revision = p_revision - 1;
  return case when found then 'done' else 'nothing' end;
end $$;
insert into first_save.ids (name) values ('dm'), ('dm2'), ('player'), ('camp'), ('character'), ('npc');
update public.system_settings set registration_open = true;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'first-' || id || '@example.test',
       jsonb_build_object('username', 'first' || left(replace(id::text, '-', ''), 12)), now(), now()
  from first_save.ids where name in ('dm', 'dm2', 'player');
insert into public.campaigns (id, owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
values (first_save.id('camp'), first_save.id('dm'), 'First save', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=');
insert into public.campaign_members (campaign_id, user_id, role)
select first_save.id('camp'), first_save.id(name), role from (values ('dm', 'dm'), ('dm2', 'dm'), ('player', 'player')) v (name, role) on conflict do nothing;
insert into public.characters (id, owner_id, campaign_id) values (first_save.id('character'), first_save.id('player'), first_save.id('camp'));
insert into public.characters (id, owner_id, campaign_id, kind) values (first_save.id('npc'), first_save.id('dm'), first_save.id('camp'), 'npc');
insert into public.campaign_npcs (character_id, campaign_id) values (first_save.id('npc'), first_save.id('camp'));
-- The first device: its request is through (an advisory lock says so), then it
-- waits until someone waits for it. After 20 seconds it goes on, and what the
-- second device hears shows that nothing held it.
create function first_save.hold() returns void language plpgsql as $$
declare v_until timestamptz := clock_timestamp() + interval '20 seconds';
begin
  perform pg_advisory_xact_lock(20261226, 15);
  while clock_timestamp() < v_until and not exists (select 1 from pg_locks l where not l.granted and pg_backend_pid() = any (pg_blocking_pids(l.pid))) loop
    perform pg_sleep(0.02);
  end loop;
end $$;
-- The second device starts once the first one's request is through
create function first_save.follow() returns void language plpgsql as $$
declare v_until timestamptz := clock_timestamp() + interval '20 seconds';
begin
  while clock_timestamp() < v_until and not exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.classid = 20261226 and l.objid = 15 and l.granted) loop
    perform pg_sleep(0.02);
  end loop;
end $$;
SQL

# What one member's request answers: the result, or the error's code and detail
as() { # <member> <statement> [first|second]
  local before="" after=""
  if [ "${3:-}" = first ]; then after="reset role; select first_save.hold() is null;"; fi
  if [ "${3:-}" = second ]; then before="select first_save.follow() is null;"; fi
  { sql 2>&1 || true; } <<SQL | sed -nE 's/^=(.*)$/\1/p; s/^ERROR:  ([0-9A-Z]{5}):.*/\1/p; s/^DETAIL:  ([a-z_]+)$/\1/p' | paste -sd' '
$before
begin;
select set_config('request.jwt.claims', jsonb_build_object('sub', first_save.id('$1'), 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select '=' || ($2)::text;
$after
commit;
SQL
}

failed=0
expect() { # <what> <got> <wanted>
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: expected '$3', got '$2'"; failed=1; fi
}

# Two devices send at the same moment
both() { # <what> <member> <statement> <member> <statement> <first answer> <second answer>
  local out second
  out="$(mktemp)"
  as "$2" "$3" first > "$out" &
  second="$(as "$4" "$5" second)"
  wait
  expect "$1, first" "$(cat "$out")" "$6"
  expect "$1, second" "$second" "$7"
  rm -f "$out"
}

# The marks of what is stored: the section's, then the kind and mark of each grant
stored() { # <character> <section>
  sql -c "select concat_ws(' ', (select encode(substring(s.ciphertext from 1 for 1), 'hex') from public.character_sections s where s.character_id = first_save.id('$1') and s.section = '$2'),
            (select string_agg(g.recipient_kind || ' ' || encode(substring(g.wrapped_key from 1 for 1), 'hex'), ' ' order by g.recipient_kind) from public.character_key_grants g where g.character_id = first_save.id('$1') and g.section = '$2'))"
}

both "First save of a character" player "first_save.save('character', '11')" player "first_save.save('character', '22')" "done" "40001 revision_conflict"
expect "The character's section has its own key" "$(stored character sheet)" "11 owner 11"
expect "A first save much later" "$(as player "first_save.save('character', '33')")" "40001 revision_conflict"
expect "It leaves the key alone" "$(stored character sheet)" "11 owner 11"

both "First save of an NPC" dm "first_save.save('npc', '11', 1)" dm2 "first_save.save('npc', '22', 1)" "done" "40001 revision_conflict"
expect "The NPC's section has its own key" "$(stored npc sheet)" "11 campaign_gm 11"

# Sections take one save per second
rested() { sql -c "alter table public.character_sections disable trigger user" -c "update public.character_sections set updated_at = now() - interval '1 minute' where character_id = first_save.id('npc')" -c "alter table public.character_sections enable trigger user" > /dev/null; }
rested
both "A new key for a section" dm "first_save.reseal('33', 2)" dm2 "first_save.reseal('44', 2)" "done" "40001 revision_conflict"
expect "The section and its key are of the same device" "$(stored npc sheet)" "33 campaign_gm 33"

rested
both "A save and a new key" dm "first_save.slow_save('55', 3)" dm2 "first_save.reseal('66', 3)" "done" "40001 revision_conflict"
expect "The section keeps its key" "$(stored npc sheet)" "55 campaign_gm 33"

both "Grants of an NPC" dm "first_save.grants('11')" dm2 "first_save.grants('22')" "done" "done"
expect "All of them come from the later one" "$(stored npc card)" "campaign 22 campaign_gm 22"
expect "Grants for an outdated campaign key" "$(as dm "first_save.grants('33', 2)")" "40001 key_version_conflict"
expect "The old ones stay" "$(stored npc card)" "campaign 22 campaign_gm 22"

# The two take the counter and the character in opposite order: the database ends
# one of them, and the route sends it once more (againAfterDeadlock)
rested
both "A save and grants that wait for each other" dm "first_save.counted_save('77', 4)" dm2 "first_save.grants('44')" "done" "40P01"
expect "The grants with the second try" "$(as dm2 "first_save.grants('44')")" "done"
expect "Both are stored" "$(stored npc sheet), $(stored npc card)" "77 campaign_gm 33, campaign 44 campaign_gm 44"

sql -c "drop schema first_save cascade" > /dev/null 2>&1
exit "$failed"
