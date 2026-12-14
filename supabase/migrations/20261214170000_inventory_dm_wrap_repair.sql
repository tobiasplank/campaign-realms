-- Repair of broken DM wraps of inventory entries (audit fix plan WP-05b, F-A5-3).
--
-- After a DM key rotation the readers of an entry (owner, party members, NPC
-- reader) wrap its key for the new DM key. A reader could store a wrap that
-- doesn't open; the entry is then at the current DM key version, so no other
-- reader is asked again and DM roles can never read it.
--
-- - `dm_wrap_broken`: set by a DM role whose browser can't open the entry's
--   DM wrap at the current DM key version (`flag_inventory_dm_wraps`).
-- - `inventory_dm_stale` lists flagged entries to their readers again, and
--   `rewrap_inventory_for_dm` accepts a new wrap for them and clears the flag.
--
-- The server never sees the entry key. A flag only asks the readers for a new
-- wrap; a wrong flag costs one re-wrap and changes nothing else.

alter table public.campaign_inventory_entries add column dm_wrap_broken boolean not null default false;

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
     and (e.dm_key_version < c.dm_key_version or e.dm_wrap_broken)
   order by e.created_at
   limit 200;
$$;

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
           dm_wrapped_key = decode(v_row ->> 'wrappedKey', 'base64'),
           dm_wrap_broken = false
     where e.id = (v_row ->> 'entryId')::uuid
       and e.campaign_id = p_campaign_id
       and (e.dm_key_version < p_dm_key_version or e.dm_wrap_broken)
       and exists (
         select 1 from public.campaign_inventory_parties p
          where p.entry_id = e.id and p.recipient_id = (select auth.uid())
       );
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

/*
 * DM roles flag entries whose DM wrap doesn't open at the current DM key
 * version. At most 200 per call; returns how many were flagged.
 */
create or replace function public.flag_inventory_dm_wraps(p_campaign_id uuid, p_entry_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DM roles flag inventory entries' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_entry_ids), 0) = 0 or cardinality(p_entry_ids) > 200 then
    raise exception 'Between 1 and 200 entries' using errcode = '22023', detail = 'entries';
  end if;
  update public.campaign_inventory_entries e
     set dm_wrap_broken = true
   where e.id = any (p_entry_ids)
     and e.campaign_id = p_campaign_id
     and not e.dm_wrap_broken
     and e.dm_key_version = (select c.dm_key_version from public.campaigns c where c.id = p_campaign_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.flag_inventory_dm_wraps(uuid, uuid[]) from public, anon;
grant execute on function public.flag_inventory_dm_wraps(uuid, uuid[]) to authenticated;
