-- What an NPC carries follows the NPC. When the DM who has it leaves, the NPC
-- goes to the owner of the campaign, and when the player who controls it
-- leaves, it goes back to its DM; the keys of its goods stayed wrapped for who
-- had it before. Who has it now learns here which ones to take over, and wraps
-- them with share_npc_inventory (src/lib/campaign/inventoryRewrap.ts).
create function public.npc_inventory_to_take(p_campaign_id uuid)
returns table(entry_id uuid, character_id uuid, dm_key_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.entry_id, p.character_id, e.dm_key_version
    from public.campaign_npcs n
    join public.campaign_inventory_parties p on p.character_id = n.character_id
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where n.campaign_id = p_campaign_id
     and p.campaign_id = p_campaign_id
     and private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
     and p.recipient_id <> (select auth.uid())
     and private.character_reader(n.character_id) = (select auth.uid())
   order by e.dm_key_version desc, p.entry_id
   limit 500;
$$;
revoke all on function public.npc_inventory_to_take(uuid) from public, anon;
grant execute on function public.npc_inventory_to_take(uuid) to authenticated;

-- A wrap opens only for the member it was made for. Each row now names that
-- member (userId); when the NPC has another reader by then, the row changes
-- nothing and stays listed for the new one. Pages of an older release send
-- no name and work as before.
create or replace function public.share_npc_inventory(p_character_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reader uuid := private.character_reader(p_character_id);
  v_row jsonb;
  v_count integer := 0;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles share NPC entries' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'At most 500 rows' using errcode = '22023', detail = 'rows';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r loop
    continue when v_row ->> 'userId' is not null and (v_row ->> 'userId')::uuid is distinct from v_reader;
    update public.campaign_inventory_parties p
       set recipient_id = v_reader, wrapped_key = decode(v_row ->> 'wrappedKey', 'base64')
     where p.entry_id = (v_row ->> 'entryId')::uuid and p.character_id = p_character_id;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;
