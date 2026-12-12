-- Inventory entries after a DM key rotation (plan 20261211_phaseP2c_distribution.md,
-- "Open": DM key rotation).
--
-- Each entry's key is wrapped for the DM keypair and for its readers (owner,
-- party members, NPC reader). The readers' wraps are bound to the DM key
-- version the entry was written under. After a rotation the DM wrap is for a
-- key DM roles no longer hold, so the entry's readers re-wrap it for the new
-- DM key in their browser:
--
-- - `reader_key_version` keeps the version the readers' wraps are bound to;
--   it is set once on insert and never changes. `dm_key_version` and
--   `dm_wrapped_key` follow the current DM key.
-- - `inventory_dm_stale` lists the caller's readable entries still wrapped for
--   an older DM key; `rewrap_inventory_for_dm` stores the new DM wraps. The
--   server never sees the entry key: a wrong wrap only hides the entry from
--   DM roles, as before the re-wrap.

alter table public.campaign_inventory_entries add column reader_key_version integer;
update public.campaign_inventory_entries set reader_key_version = dm_key_version;
alter table public.campaign_inventory_entries
  alter column reader_key_version set not null,
  add constraint campaign_inventory_entries_reader_key_version_check check (reader_key_version > 0 and reader_key_version <= dm_key_version);

/* The readers' version is the DM key version at insert and stays */
create or replace function private.inventory_reader_key_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.reader_key_version := new.dm_key_version;
  elsif new.reader_key_version is distinct from old.reader_key_version then
    raise exception 'The reader key version of an inventory entry never changes' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger inventory_reader_key_version
  before insert or update on public.campaign_inventory_entries
  for each row execute function private.inventory_reader_key_version();

/*
 * Entries the caller reads (owner, party member, NPC reader) whose DM wrap is
 * for an older DM key. At most 200 per call; the client repeats until none are left.
 */
create or replace function public.inventory_dm_stale(p_campaign_id uuid)
returns table (entry_id uuid, character_id uuid, party_id uuid, wrapped_key text, reader_key_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, p.character_id, p.party_id, encode(p.wrapped_key, 'base64'), e.reader_key_version
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
    join public.campaigns c on c.id = e.campaign_id
   where p.campaign_id = p_campaign_id
     and p.recipient_id = (select auth.uid())
     and private.is_campaign_member(p_campaign_id)
     and c.dm_key_version > 0
     and e.dm_key_version < c.dm_key_version
   order by e.created_at
   limit 200;
$$;

/*
 * Stores DM wraps for the current DM key. p_rows: [{ entryId, wrappedKey }] (base64).
 * Only entries the caller reads, still wrapped for an older DM key.
 */
create or replace function public.rewrap_inventory_for_dm(p_campaign_id uuid, p_dm_key_version integer, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_count integer := 0;
begin
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only members re-wrap inventory entries' using errcode = '42501';
  end if;
  if p_dm_key_version is distinct from (select c.dm_key_version from public.campaigns c where c.id = p_campaign_id) then
    raise exception 'The DM key changed' using errcode = '40001', detail = 'dm_key_version';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'At most 200 rows' using errcode = '22023', detail = 'rows';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r loop
    update public.campaign_inventory_entries e
       set dm_key_version = p_dm_key_version,
           dm_wrapped_key = decode(v_row ->> 'wrappedKey', 'base64')
     where e.id = (v_row ->> 'entryId')::uuid
       and e.campaign_id = p_campaign_id
       and e.dm_key_version < p_dm_key_version
       and exists (
         select 1 from public.campaign_inventory_parties p
          where p.entry_id = e.id and p.recipient_id = (select auth.uid())
       );
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.inventory_reader_key_version() from public, anon, authenticated;
revoke all on function public.inventory_dm_stale(uuid) from public, anon;
revoke all on function public.rewrap_inventory_for_dm(uuid, integer, jsonb) from public, anon;
grant execute on function public.inventory_dm_stale(uuid) to authenticated;
grant execute on function public.rewrap_inventory_for_dm(uuid, integer, jsonb) to authenticated;
