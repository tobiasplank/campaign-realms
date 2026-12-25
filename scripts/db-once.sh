#!/usr/bin/env bash
# Decided once, booked once (documentation/rules/shops.md): what two devices
# decide at the same moment counts once, and the second hears that it is too
# late. scripts/db-roles.sql runs in one connection and can't show that, so
# this one opens two: the first decides and keeps its transaction open, the
# second decides meanwhile.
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
-- A waiting entry of the player; returns nothing, its distribution goes by the given name
create function once.ask(p_name text, p_party boolean, p_shop boolean, p_check boolean default false) returns void language plpgsql as $$
declare v_entry uuid := gen_random_uuid();
begin
  insert into once.ids (name) values (p_name);
  insert into public.campaign_inventory_entries
    (id, campaign_id, distribution_id, author_id, author_role, status, dm_key_version, reader_key_version, dm_wrapped_key, iv, ciphertext, signature, shop_id)
  values (v_entry, once.id('camp'), once.id(p_name), once.id('player'), 'owner', case when p_check then 'applied' else 'pending' end, 1, 1,
          decode(repeat('00', 64), 'hex'), decode(repeat('00', 12), 'hex'), decode(repeat('00', 64), 'hex'), decode(repeat('00', 64), 'hex'),
          case when p_shop then once.id('shop') end);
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
as() { # <member> <statement> [<seconds the transaction stays open>]
  { sql 2>&1 || true; } <<SQL | sed -nE 's/^=(.*)$/\1/p; s/^ERROR:  ([0-9A-Z]{5}):.*/\1/p; s/^DETAIL:  ([a-z_]+)$/\1/p' | paste -sd' '
begin;
select set_config('request.jwt.claims', jsonb_build_object('sub', once.id('$1'), 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select '=' || coalesce(nullif(($2)::text, ''), 'done');
select pg_sleep(${3:-0}) is null;
commit;
SQL
}

failed=0
expect() { # <what> <got> <wanted>
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: expected '$3', got '$2'"; failed=1; fi
}

# Both DMs send at the same moment; the first one keeps its transaction open
both() { # <what> <first statement> <second statement> <first answer> <second answer>
  local out
  out="$(mktemp)"
  as dm "$2" 1.5 > "$out" &
  sleep 0.6
  local second
  second="$(as dm2 "$3")"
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

# --- A distribution is written once ---
sql -c "insert into once.ids (name) values ('loot')" > /dev/null
loot="(select count(*) from public.record_inventory_changes(once.id('camp'), once.changes(), once.id('loot')))"
sql -c "create function once.changes() returns jsonb language sql stable as \$\$ select jsonb_build_array(jsonb_build_object('characterId', once.id('character'), 'ownerWrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'dmKeyVersion', 1, 'dmWrappedKey', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'iv', encode(decode(repeat('00', 12), 'hex'), 'base64'), 'ciphertext', encode(decode(repeat('00', 32), 'hex'), 'base64'), 'signature', translate(encode(decode(repeat('00', 64), 'hex'), 'base64'), E'\n', ''))) \$\$"
both "Same distribution on two devices" "$loot" "$loot" "1" "23505 distribution_recorded"
expect "Same distribution, entries" "$(sql -c "select count(*) from public.campaign_inventory_entries where distribution_id = once.id('loot')")" 1

exit "$failed"
