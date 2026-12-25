#!/usr/bin/env bash
# Decided once, booked once (documentation/rules/shops.md, inventory.md): what two devices
# decide at the same moment counts once, and the second hears that it is too
# late. scripts/db-roles.sql runs in one connection and can't show that, so
# this one opens two: the first decides and keeps its transaction open until
# the second waits for it. Neither depends on how fast the machine is.
#
# The rows have to be stored for that, so it runs only on a database made for
# tests (CI, or a throwaway container with all migrations), never on the local
# stack: it leaves accounts and a campaign behind. The name of the container
# is therefore always given:
#
#   CONTAINER_CLI=podman scripts/db-once.sh <container> --throwaway
set -euo pipefail

CONTAINER="${1:-}"
if [ -z "$CONTAINER" ] || [ "${2:-}" != "--throwaway" ]; then
  echo "Usage: scripts/db-once.sh <container> --throwaway (stores test rows in this database)" >&2
  exit 2
fi
sql() { "${CONTAINER_CLI:-docker}" exec -i "$CONTAINER" psql -U postgres -d postgres -X -q -A -t -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$@"; }

sql > /dev/null <<'SQL'
drop schema if exists once cascade;
create schema once;
grant usage on schema once to authenticated;
create table once.ids (name text primary key, id uuid not null default gen_random_uuid());
grant select on once.ids to authenticated;
create function once.id(p_name text) returns uuid language sql stable as $$ select id from once.ids where name = p_name $$;
-- Rows of a shop as a page sends them
create function once.rows(p_shop integer, p_secret integer) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('id', once.id(name), 'kind', kind, 'visibility', visibility, 'keyVersion', 1, 'revision', revision,
           'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', translate(encode(decode(repeat('00', 1024), 'hex'), 'base64'), E'\n', ''),
           'signature', translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', ''), 'grants', '[]'::jsonb))
    from (values ('shop', 'shop', 'party', p_shop), ('secret', 'shop_secret', 'gm', p_secret)) v (name, kind, visibility, revision)
   where revision is not null
$$;
insert into once.ids (name) values ('dm'), ('dm2'), ('player'), ('camp'), ('character'), ('party'), ('shop'), ('secret');
-- Rows are held in the order of their ids: the shop before its secret row, the
-- order in which two saves could cross
update once.ids i set id = case i.name when 'shop' then o.low else o.high end
  from (select least(a.id, b.id) as low, greatest(a.id, b.id) as high from once.ids a, once.ids b where a.name = 'shop' and b.name = 'secret') o
 where i.name in ('shop', 'secret');
update public.system_settings set registration_open = true;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, last_sign_in_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'once-' || id || '@example.test',
       jsonb_build_object('username', 'once' || left(replace(id::text, '-', ''), 12)), now(), now()
  from once.ids where name in ('dm', 'dm2', 'player');
insert into public.campaigns (id, owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
values (once.id('camp'), once.id('dm'), 'Once', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=');
insert into public.campaign_members (campaign_id, user_id, role)
select once.id('camp'), once.id(name), role from (values ('dm', 'dm'), ('dm2', 'dm'), ('player', 'player')) v (name, role) on conflict do nothing;
insert into public.characters (id, owner_id, campaign_id) values (once.id('character'), once.id('player'), once.id('camp'));
insert into public.campaign_content (id, campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature, updated_at)
select once.id(name), once.id('camp'), once.id('dm'), once.id('dm'), kind, visibility, 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 64), 'hex'), now() - interval '1 minute'
  from (values ('party', 'party', 'party'), ('shop', 'shop', 'party'), ('secret', 'shop_secret', 'gm')) v (name, kind, visibility);
-- The first device: its request is through (an advisory lock says so), then it
-- waits until someone waits for it. After 20 seconds it goes on, and what the
-- second device hears shows that nothing held it.
create function once.hold() returns void language plpgsql as $$
declare v_until timestamptz := clock_timestamp() + interval '20 seconds';
begin
  perform pg_advisory_xact_lock(20261225, 4);
  while clock_timestamp() < v_until and not exists (select 1 from pg_locks l where not l.granted and pg_backend_pid() = any (pg_blocking_pids(l.pid))) loop
    perform pg_sleep(0.02);
  end loop;
end $$;
-- The second device starts once the first one's request is through
create function once.follow() returns void language plpgsql as $$
declare v_until timestamptz := clock_timestamp() + interval '20 seconds';
begin
  while clock_timestamp() < v_until and not exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.classid = 20261225 and l.objid = 4 and l.granted) loop
    perform pg_sleep(0.02);
  end loop;
end $$;
-- A waiting entry of the player; returns nothing, its distribution goes by the given name
create function once.ask(p_name text, p_party boolean, p_shop boolean, p_check boolean default false) returns void language plpgsql as $$
declare v_entry uuid := gen_random_uuid();
begin
  insert into once.ids (name) values (p_name) on conflict do nothing;
  insert into public.campaign_inventory_entries
    (id, campaign_id, distribution_id, author_id, author_role, status, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, shop_id, party_id)
  values (v_entry, once.id('camp'), once.id(p_name), once.id('player'), 'owner', case when p_check then 'applied' else 'pending' end, 1, 1,
          decode(repeat('00', 64), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'),
          case when p_shop then once.id('shop') end, case when p_party then once.id('party') end);
  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_entry, once.id('camp'), once.id('character'), once.id('player'), decode(repeat('00', 64), 'hex'));
  if p_party then
    insert into public.campaign_inventory_parties (entry_id, campaign_id, party_id, recipient_id, wrapped_key)
    values (v_entry, once.id('camp'), once.id('party'), once.id('player'), decode(repeat('00', 64), 'hex'));
  end if;
  if p_check then
    perform set_config('app.inventory_check', 'on', true);
    update public.campaign_inventory_entries set check_state = 'waiting' where id = v_entry;
    perform set_config('app.inventory_check', 'off', true);
  end if;
end $$;
SQL

# What one member's request answers: the result, or the error's code and detail
as() { # <member> <statement> [first|second]
  local before="" after=""
  if [ "${3:-}" = first ]; then after="reset role; select once.hold() is null;"; fi
  if [ "${3:-}" = second ]; then before="select once.follow() is null;"; fi
  { sql 2>&1 || true; } <<SQL | sed -nE 's/^=(.*)$/\1/p; s/^ERROR:  ([0-9A-Z]{5}):.*/\1/p; s/^DETAIL:  ([a-z_]+)$/\1/p' | paste -sd' '
$before
begin;
select set_config('request.jwt.claims', jsonb_build_object('sub', once.id('$1'), 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select '=' || coalesce(nullif(($2)::text, ''), 'done');
$after
commit;
SQL
}

failed=0
expect() { # <what> <got> <wanted>
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: expected '$3', got '$2'"; failed=1; fi
}

# Both DMs send at the same moment
both() { # <what> <first statement> <second statement> <first answer> <second answer>
  local out
  out="$(mktemp)"
  as dm "$2" first > "$out" &
  local second
  second="$(as dm2 "$3" second)"
  wait
  expect "$1, first" "$(cat "$out")" "$4"
  expect "$1, second" "$second" "$5"
  rm -f "$out"
}

logs() { sql -c "select count(*) from public.campaign_logs where campaign_id = once.id('camp') and event = '$1'"; }

sql -c "select once.ask('shop-order', false, true), once.ask('withdrawal', true, false), once.ask('repair', false, false), once.ask('transfer', true, false, true)" > /dev/null

both "Shop order" "public.decide_shop_trade(once.id('shop-order'), 'applied')" "public.decide_shop_trade(once.id('shop-order'), 'applied')" "done" "P0002 request_not_found"
expect "Shop order, log entries" "$(logs shop.booked)" 1
both "Withdrawal from the party storage" "public.decide_party_request(once.id('withdrawal'), 'applied')" "public.decide_party_request(once.id('withdrawal'), 'declined')" "done" "P0002 request_not_found"
expect "Withdrawal, log entries" "$(logs inventory.withdrawal_decided)" 1
both "Repair" "public.decide_condition_request(once.id('repair'), 'applied')" "public.decide_condition_request(once.id('repair'), 'applied')" "done" "P0002 request_not_found"
expect "Repair, log entries" "$(logs item.repaired)" 1
both "Checked transfer" "public.check_inventory_transfer(once.id('transfer'), true)" "public.check_inventory_transfer(once.id('transfer'), false)" "true" "false"
expect "Checked transfer, log entries" "$(logs inventory.transfer_confirmed) $(logs inventory.transfer_declined)" "1 0"

# --- An order and the rows of its shop in one step (save_shop_rows) ---
state() { sql -c "select string_agg(revision::text, ' ' order by kind) || ' ' || (select status from public.campaign_inventory_entries where distribution_id = once.id('$1')) from public.campaign_content where id in (once.id('shop'), once.id('secret'))"; }
# Rows are stored at most once a second
rested() { sql -c "alter table public.campaign_content disable trigger user" -c "update public.campaign_content set updated_at = now() - interval '1 minute' where campaign_id = once.id('camp')" -c "alter table public.campaign_content enable trigger user" > /dev/null; }
book() { echo "public.save_shop_rows(once.id('camp'), once.rows($2, $3), once.id('$1'), '$4')"; }
sql -c "select once.ask('order-1', false, true), once.ask('order-2', false, true), once.ask('order-3', false, true), once.ask('order-4', false, true)" > /dev/null

both "Same order on two devices" "$(book order-1 2 2 applied)" "$(book order-1 2 2 applied)" "done" "P0002 request_not_found"
expect "Same order, shop and secret stored once" "$(state order-1)" "2 2 applied"
rested
both "Two orders from the same stock" "$(book order-2 3 3 applied)" "$(book order-3 3 3 applied)" "done" "40001 revision_conflict"
expect "Two orders, the second still waits" "$(state order-3)" "3 3 pending"
rested
expect "Outdated secret row" "$(as dm "$(book order-3 4 3 applied)")" "40001 revision_conflict"
expect "Outdated secret row, nothing stored" "$(state order-3)" "3 3 pending"
expect "A player books" "$(as player "$(book order-3 4 4 applied)")" "42501"
expect "A player books, nothing stored" "$(state order-3)" "3 3 pending"
both "Decided without rows, booked meanwhile" "public.decide_shop_trade(once.id('order-3'), 'declined')" "$(book order-3 4 4 applied)" "done" "P0002 request_not_found"
expect "Decided without rows, nothing stored" "$(state order-3)" "3 3 declined"
both "Booked, decided without rows meanwhile" "$(book order-4 null 4 declined)" "public.decide_shop_trade(once.id('order-4'), 'withdrawn')" "done" "P0002 request_not_found"
expect "Booked, only the secret row stored" "$(state order-4)" "3 4 declined"

# A save of both rows holds the shop and goes on to the secret row while an
# order is booked with the secret row alone: one waits, neither breaks off
sql > /dev/null <<'SQL'
create function once.save_slowly(p_rows jsonb) returns text language plpgsql as $$
begin
  perform 1 from public.campaign_content where id = once.id('shop') for update;
  perform once.hold();
  return public.save_shop_rows(once.id('camp'), p_rows)::text;
end $$;
select once.ask('order-5', false, true);
SQL
rested
both "Booked with the secret row alone while both rows are saved" "once.save_slowly(once.rows(4, 5))" "$(book order-5 null 5 applied)" "done" "40001 revision_conflict"
expect "Booked while both rows are saved, the order still waits" "$(state order-5)" "4 5 pending"
expect "The next try books it" "$(rested; as dm2 "$(book order-5 null 6 applied)")" "done"

# --- The entry of a DM role that belongs to the rows (undo, repaired items) ---
sql > /dev/null <<'SQL'
create function once.entry(p_character text) returns jsonb language sql stable as $$
  select jsonb_build_object('characterId', once.id(p_character), 'ownerWrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'dmKeyVersion', 1,
           'dmWrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'),
           'ciphertext', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'signature', translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', ''))
$$;
SQL
rested
entries() { sql -c "select count(*) from public.campaign_inventory_entries where campaign_id = once.id('camp') and author_role = 'dm'"; }
undo="public.save_shop_rows(once.id('camp'), once.rows(5, 7), null, null, once.entry('character'))"
both "Same undo on two devices" "$undo" "$undo" "done" "40001 revision_conflict"
expect "Same undo, one entry" "$(entries)" 1
rested
expect "An entry without the journal" "$(as dm "public.save_shop_rows(once.id('camp'), once.rows(6, null), null, null, once.entry('character'))")" "22023"
expect "An entry for a character of nowhere" "$(as dm "public.save_shop_rows(once.id('camp'), once.rows(6, 8), null, null, once.entry('party'))")" "23514 character_not_in_campaign"
expect "Refused entries store no row" "$(sql -c "select string_agg(revision::text, ' ' order by kind) from public.campaign_content where id in (once.id('shop'), once.id('secret'))")/$(entries)" "5 7/1"

# --- The loot of a fight (distribute_encounter_loot) ---
sql > /dev/null <<'SQL'
insert into once.ids (name) values ('fight'), ('running'), ('loot-1'), ('loot-2'), ('loot-3'), ('loot-4');
insert into public.campaign_encounters (id, campaign_id, status, started_by, ended_at) values (once.id('fight'), once.id('camp'), 'ended', once.id('dm'), now());
insert into public.campaign_encounters (id, campaign_id, status, started_by) values (once.id('running'), once.id('camp'), 'running', once.id('dm'));
SQL
hand() { echo "public.distribute_encounter_loot(once.id('camp'), once.id('${4:-fight}'), once.id('$1'), $2, ${3:-jsonb_build_array(once.entry('character'))})"; }
of() { sql -c "select count(*) from public.campaign_inventory_entries where distribution_id = once.id('$1')"; }
both "Same loot on two devices" "$(hand loot-1 null)" "$(hand loot-2 null)" "true" "40001 loot_distributed"
expect "Same loot, handed out once" "$(of loot-1) $(of loot-2)" "1 0"
both "The same distribution twice" "$(hand loot-1 null)" "$(hand loot-1 null)" "false" "false"
expect "The same distribution, one entry" "$(of loot-1)" 1
expect "More on purpose" "$(as dm2 "$(hand loot-2 "once.id('loot-1')")")" "true"
expect "A refused entry marks nothing" "$(as dm "$(hand loot-3 "once.id('loot-2')" "jsonb_build_array(once.entry('party'))")")" "23514 character_not_in_campaign"
expect "Experience Points alone" "$(as dm "$(hand loot-3 "once.id('loot-2')" "'[]'")")" "true"
expect "Known, but no longer the latest" "$(as dm "$(hand loot-4 "once.id('loot-1')")")" "40001 loot_distributed"
expect "A player hands out" "$(as player "$(hand loot-4 "once.id('loot-3')")")" "42501"
expect "The loot of a running fight" "$(as dm "$(hand loot-4 null "'[]'" running)")" "P0002 encounter_not_found"
expect "DM roles see it" "$(as dm2 "(select count(*) from public.campaign_encounter_loot)")" 1
expect "Players don't" "$(as player "(select count(*) from public.campaign_encounter_loot)")" 0
expect "Nobody writes the row" "$(as dm "(select 1 from public.campaign_encounter_loot for update)")" "42501"
expect "It goes with its fight" "$(sql -c "delete from public.campaign_encounters where id = once.id('fight')" -c "select count(*) from public.campaign_encounter_loot")" 0

# --- The same distribution id in two campaigns ---
# A member runs a campaign of their own and writes entries there under the ids
# of requests here. That neither gives them a say here nor stops anyone.
sql > /dev/null <<'SQL'
insert into once.ids (name) values ('camp2'), ('character2'), ('party2');
insert into public.campaigns (id, owner_id, title, campaign_key_version, campaign_key_check, dm_key_version, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem)
values (once.id('camp2'), once.id('player'), 'Once more', 1, decode(repeat('00', 32), 'hex'), 1, decode(repeat('00', 32), 'hex'), repeat('A', 43) || '=', repeat('A', 1579) || '=');
insert into public.campaign_members (campaign_id, user_id, role) values (once.id('camp2'), once.id('player'), 'dm') on conflict do nothing;
insert into public.characters (id, owner_id, campaign_id) values (once.id('character2'), once.id('player'), once.id('camp2'));
insert into public.campaign_content (id, campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
values (once.id('party2'), once.id('camp2'), once.id('player'), once.id('player'), 'party', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 64), 'hex'));
insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (once.id('party2'), once.id('character2'), once.id('camp2'), 'active');
insert into public.campaign_party_settings (party_id, campaign_id, leader_character_id, leader_source, leader_since)
values (once.id('party2'), once.id('camp2'), once.id('character2'), 'dm', now())
  on conflict (party_id) do update set leader_character_id = excluded.leader_character_id, leader_source = 'dm', leader_since = now();
insert into once.ids (name) values ('far-withdrawal'), ('far-repair'), ('far-transfer'), ('far-order');
-- What a DM role may write in the campaign of its own: a party's entry under any id
create function once.far(p_name text) returns text language sql as $$
  select count(*)::text from public.record_inventory_changes(once.id('camp2'), jsonb_build_array(
    (once.entry('character2') - 'characterId' - 'ownerWrappedKey') || jsonb_build_object('partyId', once.id('party2'), 'recipients',
      jsonb_build_array(jsonb_build_object('userId', once.id('player'), 'wrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'))))), once.id(p_name))
$$;
SQL
for name in far-withdrawal far-repair far-transfer far-order; do
  expect "An entry elsewhere under the id of $name" "$(as player "once.far('$name')")" 1
done
# Stored after the entries elsewhere, so a search without the campaign finds those first
sql -c "select once.ask('far-withdrawal', true, false), once.ask('far-repair', false, false), once.ask('far-transfer', true, false, true), once.ask('far-order', false, true)" > /dev/null
expect "Own withdrawal approved from elsewhere" "$(as player "public.decide_party_request(once.id('far-withdrawal'), 'applied')")" "42501"
expect "Own order booked from elsewhere" "$(as player "public.decide_shop_trade(once.id('far-order'), 'applied')")" "42501"
expect "Own transfer checked from elsewhere" "$(as player "public.check_inventory_transfer(once.id('far-transfer'), true)")" "42501"
expect "The DM still decides the withdrawal" "$(as dm "public.decide_party_request(once.id('far-withdrawal'), 'applied')")" "done"
expect "The DM still decides the repair" "$(as dm "public.decide_condition_request(once.id('far-repair'), 'applied')")" "done"
expect "The DM still checks the transfer" "$(as dm "public.check_inventory_transfer(once.id('far-transfer'), true)")" "true"
expect "A fight elsewhere" "$(as player "public.distribute_encounter_loot(once.id('camp2'), once.id('running'), once.id('loot-4'), null, '[]')")" "P0002 encounter_not_found"
expect "Nothing elsewhere waits or changed" "$(sql -c "select count(*) from public.campaign_inventory_entries where campaign_id = once.id('camp2') and status = 'applied' and check_state is null and decided_by is null")" 4

# --- A character leaves or is deleted while someone decides ---
# What it asked for ends for both sides, whichever of the two comes first: a
# chest never gives something to a character that is gone.
sql > /dev/null <<'SQL'
-- A withdrawal as pages send it: the chest's entry and the character's, for a character of its own
create function once.withdrawal(p_name text) returns void language plpgsql as $$
declare v_entry uuid; v_party boolean;
begin
  insert into once.ids (name) values (p_name), (p_name || '-character');
  insert into public.characters (id, owner_id, campaign_id) values (once.id(p_name || '-character'), once.id('player'), once.id('camp'));
  foreach v_party in array array[true, false] loop
    insert into public.campaign_inventory_entries
      (campaign_id, distribution_id, author_id, author_role, status, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, party_id)
    values (once.id('camp'), once.id(p_name), once.id('player'), 'owner', 'pending', 1, 1,
            decode(repeat('00', 64), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'),
            case when v_party then once.id('party') end)
    returning id into v_entry;
    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, party_id, recipient_id, wrapped_key)
    values (v_entry, once.id('camp'), case when not v_party then once.id(p_name || '-character') end, case when v_party then once.id('party') end,
            once.id('player'), decode(repeat('00', 64), 'hex'));
  end loop;
end $$;
create function once.leave(p_name text) returns text language plpgsql security definer as $$
begin update public.characters set campaign_id = null where id = once.id(p_name || '-character'); return ''; end $$;
create function once.remove(p_name text) returns text language plpgsql security definer as $$
begin delete from public.characters where id = once.id(p_name || '-character'); return ''; end $$;
-- An open trade of that character with another one
create function once.trade(p_name text) returns void language sql as $$
  insert into public.campaign_trades (campaign_id, from_character_id, to_character_id, created_by, distribution_id, changed_by_side)
  values (once.id('camp'), once.id(p_name || '-character'), once.id('character'), once.id('player'), once.id(p_name), 'from')
$$;
SQL
sides() { sql -c "select string_agg(status, ' ' order by status) from public.campaign_inventory_entries where distribution_id = once.id('$1')"; }
approve() { echo "public.decide_party_request(once.id('$1'), 'applied')"; }
for how in leave remove; do
  sql -c "select once.withdrawal('$how-1'), once.withdrawal('$how-2'), once.withdrawal('$how-3')" -c "select once.trade('$how-3')" > /dev/null
  both "Approved, then $how" "$(approve "$how-1")" "once.$how('$how-1')" "done" "done"
  expect "Approved, then $how, both sides" "$(sides "$how-1")" "applied applied"
  both "First $how, then approved" "once.$how('$how-2')" "$(approve "$how-2")" "done" "P0002 request_not_found"
  expect "First $how, then approved, both sides" "$(sides "$how-2")" "withdrawn withdrawn"
  expect "With an open trade, $how" "$(as player "once.$how('$how-3')")" "done"
  expect "With an open trade, $how, nothing open" "$(sides "$how-3") $(sql -c "select count(*) from public.campaign_trades where distribution_id = once.id('$how-3') and status = 'open'")" "withdrawn withdrawn 0"
done

# --- A character leaves in the middle of a decision ---
# The decision holds the character and the entries, but hasn't booked them yet.
# A finished character does more when it leaves than a draft (its log entry).
sql > /dev/null <<'SQL'
create function once.decide_slowly(p_name text) returns text language plpgsql security definer as $$
begin
  perform private.hold_inventory_entries(once.id(p_name));
  perform once.hold();
  perform public.decide_party_request(once.id(p_name), 'applied');
  return '';
end $$;
create function once.finish(p_name text) returns void language sql as $$ update public.characters set status = 'complete' where id = once.id(p_name || '-character') $$;
SQL
for how in leave remove; do
  for state in draft complete; do
    name="$how-amid-$state"
    sql -c "select once.withdrawal('$name')" > /dev/null
    if [ "$state" = complete ]; then sql -c "select once.finish('$name')" > /dev/null; fi
    out="$(mktemp)"
    as dm "once.decide_slowly('$name')" > "$out" &
    second="$(as player "once.$how('$name')" second)"
    wait
    expect "Amid a decision, $how ($state)" "$(cat "$out") / $second, $(sides "$name")" "done / done, applied applied"
    rm -f "$out"
  done
done

# --- A character leaves or is deleted while something is asked for it ---
# Whichever comes first: nothing stays open for a character that is gone, and
# neither of the two breaks off.
sql > /dev/null <<'SQL'
insert into once.ids (name) values ('other');
insert into public.characters (id, owner_id, campaign_id) values (once.id('other'), once.id('dm2'), once.id('camp'));
-- Not in SQL: the planner would drop the call together with its unused answer
create function once.done(uuid) returns text language plpgsql as $$ begin return ''; end $$;
create function once.said(text) returns text language plpgsql as $$ begin return ''; end $$;
-- A character of the player's own in the party, with an open trade the other side has confirmed
create function once.asker(p_name text) returns void language plpgsql as $$
begin
  perform once.withdrawal(p_name);
  insert into public.campaign_party_members (party_id, character_id, campaign_id, status) values (once.id('party'), once.id(p_name || '-character'), once.id('camp'), 'active');
  insert into public.campaign_trades (campaign_id, from_character_id, to_character_id, created_by, distribution_id, changed_by_side, to_confirmed)
  values (once.id('camp'), once.id(p_name || '-character'), once.id('other'), once.id('player'), once.id(p_name), 'from', true);
end $$;
create function once.trade_of(p_name text) returns uuid language sql stable security definer as $$ select id from public.campaign_trades where from_character_id = once.id(p_name || '-character') and created_at <= now() order by created_at limit 1 $$;
create function once.pair(p_name text) returns jsonb language sql stable as $$ select jsonb_build_array(once.entry(p_name || '-character'), once.entry('other')) $$;
create function once.open_for(p_name text) returns text language sql as $$
  select (select count(*) from public.campaign_inventory_entries e join public.campaign_inventory_parties p on p.entry_id = e.id
           where e.status = 'pending' and (p.character_id = once.id(p_name || '-character')
             or not exists (select 1 from public.campaign_inventory_parties q join public.characters c on c.id = q.character_id join public.campaign_inventory_entries f on f.id = q.entry_id
                             where f.distribution_id = e.distribution_id and c.owner_id = once.id('player') and c.campaign_id = e.campaign_id)
                and e.created_at > (select created_at from public.characters where id = once.id('other'))))
      || ' ' || (select count(*) from public.campaign_trades t where t.status = 'open' and once.id(p_name || '-character') in (t.from_character_id, t.to_character_id))
$$;
SQL
asks() { # <what> <name>
  case "$1" in
    order) echo "once.done(public.request_shop_trade(once.id('camp'), once.id('shop'), once.entry('$2-character')))" ;;
    withdrawal) echo "once.done(public.record_party_transfer(once.id('camp'), once.id('party'), 'withdrawal', jsonb_build_array(once.entry('$2-character'), (once.entry('$2-character') - 'characterId' - 'ownerWrappedKey') || jsonb_build_object('partyId', once.id('party'), 'recipients', '[]'::jsonb))))" ;;
    offer) echo "once.done(public.record_character_trade(once.id('camp'), once.id('$2-character'), once.id('other'), once.pair('$2')))" ;;
    trade) echo "once.done(public.open_character_trade(once.id('camp'), once.id('$2-character'), once.id('other'), once.pair('$2')))" ;;
    repair) echo "once.done(public.record_own_condition_change(once.id('camp'), once.entry('$2-character'), 'request'))" ;;
    change) echo "once.done(public.revise_character_trade(once.trade_of('$2'), once.id('$2'), once.pair('$2')))" ;;
    confirm) echo "once.said(public.confirm_character_trade(once.trade_of('$2'), once.id('$2'), true))" ;;
    cancel) echo "public.cancel_character_trade(once.trade_of('$2'))" ;;
  esac
}
# Like both, but the player asks and leaves
crossing() { # <what> <first statement> <second statement> <second answer>
  local out second
  out="$(mktemp)"
  as player "$2" first > "$out" &
  second="$(as player "$3" second)"
  wait
  expect "$1" "$(cat "$out") / $second" "done / $4"
  rm -f "$out"
}
# More entries than one member may write in a minute; the limit comes back however this ends
trap 'sql -c "alter table public.campaign_inventory_entries enable trigger limit_inventory_entries" > /dev/null' EXIT
sql -c "alter table public.campaign_inventory_entries disable trigger limit_inventory_entries" > /dev/null
for how in leave remove; do
  for what in order withdrawal offer trade repair change confirm cancel; do
    case "$what" in
      order | repair) refused="42501" ;;
      withdrawal) refused="23514 character_not_member" ;;
      offer | trade) refused="23514 character_not_in_campaign" ;;
      cancel) refused="done" ;;
      *) refused="P0002 trade_not_found" ;;
    esac
    sql -c "select once.asker('$how-$what-1'), once.asker('$how-$what-2')" > /dev/null
    crossing "First $how, then $what" "once.$how('$how-$what-1')" "$(asks "$what" "$how-$what-1")" "$refused"
    expect "First $how, then $what, nothing open" "$(sql -c "select once.open_for('$how-$what-1')")" "0 0"
    crossing "First $what, then $how" "$(asks "$what" "$how-$what-2")" "once.$how('$how-$what-2')" "done"
    expect "First $what, then $how, nothing open" "$(sql -c "select once.open_for('$how-$what-2')")" "0 0"
    # A member may own only so many
    sql -c "delete from public.characters where id in (once.id('$how-$what-1-character'), once.id('$how-$what-2-character'))" > /dev/null
  done
done

# --- The chest of a party gives out only what it still holds ---
# Whoever takes something out names the number of the chest they checked. The
# browsers do the checking, so here only the number decides who is too late.
# Whatever crosses, neither of the two breaks off (40P01).
sql > /dev/null <<'SQL'
-- A member may own only so many
update public.plan_limits set max_owned_characters = 1000;
insert into once.ids (name) values ('chest-1'), ('chest-2'), ('hand-1'), ('hand-2');
insert into public.campaign_content (id, campaign_id, author_id, creator_id, kind, visibility, key_version, revision, iv, ciphertext, signature)
select once.id(name), once.id('camp'), once.id('dm'), once.id('dm'), 'party', 'party', 1, 1, decode(repeat('00', 12), 'hex'), decode(repeat('00', 1024), 'hex'), decode(repeat('00', 64), 'hex')
  from (values ('chest-1'), ('chest-2')) v (name);
create function once.chest(p_party text) returns jsonb language sql stable as $$
  select (once.entry('character') - 'characterId' - 'ownerWrappedKey') || jsonb_build_object('partyId', once.id(p_party), 'recipients', '[]'::jsonb)
$$;
create function once.seen(p_party text) returns integer language sql stable security definer as $$
  select coalesce((select changes from public.campaign_storage_counts where party_id = once.id(p_party)), 0)
$$;
-- A DM role hands out from chests; the numbers are those from before this pair
create function once.give(p_entries jsonb, p_seen jsonb) returns text language sql as $$
  select count(*)::text from public.record_inventory_changes(once.id('camp'), p_entries, gen_random_uuid(), p_seen)
$$;
-- Saving or deleting a party holds its row, and only then charges the storage
create function once.save_party(p_party text) returns text language plpgsql security definer as $$
begin
  perform 1 from public.campaign_content where id = once.id(p_party) for update;
  perform once.hold();
  update public.storage_usage set updated_at = now() where subject_type = 'campaign' and subject_id = once.id('camp');
  return '';
end $$;
-- Leaving holds the character first and charges its log entry afterwards
create function once.leave_slowly(p_name text) returns text language plpgsql security definer as $$
begin
  perform 1 from public.characters where id = once.id(p_name || '-character') for no key update;
  perform once.hold();
  return once.leave(p_name);
end $$;
create function once.delete_party(p_party text) returns text language plpgsql security definer as $$
begin delete from public.campaign_content where id = once.id(p_party); return ''; end $$;
SQL
seen() { sql -c "select once.seen('$1')"; }
approve_seen() { echo "public.decide_party_request(once.id('$1'), 'applied', $2)"; }
give() { # <seen as json> <entries...>
  local numbers="$1"; shift
  local list; list="$(IFS=,; echo "$*")"
  echo "once.give(jsonb_build_array($list), $numbers)"
}
at() { echo "jsonb_build_object(once.id('$1')::text, $2)"; }

sql -c "select once.withdrawal('last-1'), once.withdrawal('last-2')" > /dev/null
n="$(seen party)"
both "Two approvals of the last piece" "$(approve_seen last-1 "$n")" "$(approve_seen last-2 "$n")" "done" "40001 storage_changed"
expect "Two approvals, one counts" "$(sides last-1), $(sides last-2)" "applied applied, pending pending"
expect "Checked again, then approved" "$(as dm2 "$(approve_seen last-2 "$(seen party)")")" "done"
expect "An approval of the release before" "$(sql -c "select once.withdrawal('last-3')" > /dev/null; as dm "public.decide_party_request(once.id('last-3'), 'applied')")" "done"

sql -c "select once.withdrawal('deposit-a'), once.withdrawal('deposit-b'), once.ask('deposit-1', true, false, true), once.ask('deposit-2', true, false, true), once.ask('deposit-3', true, false, true)" > /dev/null
n="$(seen party)"
both "An approval, then a confirmed deposit" "$(approve_seen deposit-a "$n")" "public.check_inventory_transfer(once.id('deposit-1'), true)" "done" "true"
n="$(seen party)"
both "A confirmed deposit, then an approval" "public.check_inventory_transfer(once.id('deposit-2'), true)" "$(approve_seen deposit-b "$n")" "true" "40001 storage_changed"
n="$(seen party)"
both "A declined deposit, then an approval" "public.check_inventory_transfer(once.id('deposit-3'), false)" "$(approve_seen deposit-b "$n")" "true" "done"

sql -c "select once.withdrawal('dealt-a'), once.withdrawal('dealt-b')" > /dev/null
n="$(seen party)"
both "A distribution, then an approval" "$(give "$(at party "$n")" "once.chest('party')" "once.entry('character')")" "$(approve_seen dealt-a "$n")" "2" "40001 storage_changed"
n="$(seen party)"
both "An approval, then a distribution" "$(approve_seen dealt-b "$n")" "$(give "$(at party "$n")" "once.chest('party')" "once.entry('character')")" "done" "40001 storage_changed"

one="once.chest('chest-1')"; two="once.chest('chest-2')";
both "Two chests in opposite order, without numbers" "$(give null "$one" "$two")" "$(give null "$two" "$one")" "2" "2"
numbers="$(at chest-1 "$(seen chest-1)") || $(at chest-2 "$(seen chest-2)")"
both "Two chests in opposite order" "$(give "$numbers" "$one" "$two")" "$(give "$numbers" "$two" "$one")" "2" "40001 storage_changed"
n="$(at chest-1 "$(seen chest-1)")"; m="$(at chest-2 "$(seen chest-2)")"
both "Two distributions from different chests" "$(give "$n" "$one")" "$(give "$m" "$two")" "1" "1"

# A trade and a deposit of the same character change different holders
sql -c "select once.ask('swap-1', false, false), once.ask('swap-2', false, false), once.ask('swap-3', true, false, true), once.ask('swap-4', true, false, true)" \
  -c "update public.campaign_inventory_parties p set must_confirm = true, recipient_id = once.id('dm') from public.campaign_inventory_entries e where e.id = p.entry_id and e.distribution_id in (once.id('swap-1'), once.id('swap-2'))" \
  -c "update public.characters set owner_id = once.id('dm') where id = once.id('character')" > /dev/null
both "An accepted offer, then a confirmed deposit" "public.decide_character_trade(once.id('swap-1'), 'applied')" "public.check_inventory_transfer(once.id('swap-3'), true)" "done" "true"
both_swapped="$(mktemp)"
as dm2 "public.check_inventory_transfer(once.id('swap-4'), true)" first > "$both_swapped" &
second="$(as dm "public.decide_character_trade(once.id('swap-2'), 'applied')" second)"
wait
expect "A confirmed deposit, then an accepted offer" "$(cat "$both_swapped") / $second" "true / done"
rm -f "$both_swapped"
sql -c "update public.characters set owner_id = once.id('player') where id = once.id('character')" > /dev/null

both "A party is saved, then something comes into its chest" "once.save_party('chest-1')" "$(give null "$one")" "done" "1"
both "Something comes into a chest, then its party is saved" "$(give null "$one")" "once.save_party('chest-1')" "1" "done"

for how in leave remove; do
  sql -c "select once.withdrawal('dealt-$how-1'), once.withdrawal('dealt-$how-2')" > /dev/null
  n="$(at party "$(seen party)")"
  both "A distribution, then its receiver goes ($how)" "$(give "$n" "once.chest('party')" "once.entry('dealt-$how-1-character')")" "once.$how('dealt-$how-1')" "2" "done"
  n="$(at party "$(seen party)")"
  both "A receiver goes ($how), then the distribution" "once.$how('dealt-$how-2')" "$(give "$n" "once.chest('party')" "once.entry('dealt-$how-2-character')")" "done" "23514 character_not_in_campaign"
done

# An undo of a shop gives items back in the same step as the rows
sql -c "select once.withdrawal('undo'), once.finish('undo')" > /dev/null
rested
rows() { sql -c "select once.rows((select revision + 1 from public.campaign_content where id = once.id('shop')), (select revision + 1 from public.campaign_content where id = once.id('secret')))"; }
both "A customer goes, then an undo gives their items back" "once.leave_slowly('undo')" "public.save_shop_rows(once.id('camp'), '$(rows)', null, null, once.entry('undo-character'))" "done" "23514 character_not_in_campaign"

# Last, because the party is gone afterwards
sql -c "select once.withdrawal('gone-1'), once.withdrawal('gone-2')" > /dev/null
both "An approval, then its party is deleted" "$(approve_seen gone-1 "$(seen party)")" "once.delete_party('party')" "done" "done"
expect "Approved before its party was deleted" "$(sides gone-1)" "applied applied"
expect "An approval after its party was deleted" "$(as dm "$(approve_seen gone-2 null)")" "P0002 request_not_found"
both "A chest is deleted, then something should come into it" "once.delete_party('chest-2')" "$(give null "$two")" "done" "23514 party_not_in_campaign"

exit "$failed"
