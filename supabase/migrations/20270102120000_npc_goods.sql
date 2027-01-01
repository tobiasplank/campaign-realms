-- What an NPC carries follows the NPC. When the DM who has it leaves, the NPC
-- goes to the owner of the campaign, and when the player who controls it
-- leaves, it goes back to its DM; the keys of its goods stayed wrapped for who
-- had it before. Who has it now learns here which ones to take over, and wraps
-- them with share_npc_inventory (src/lib/campaign/inventoryRewrap.ts).
create function public.npc_inventory_to_take(p_campaign_id uuid)
returns table(entry_id uuid, character_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.entry_id, p.character_id
    from public.campaign_npcs n
    join public.campaign_inventory_parties p on p.character_id = n.character_id
   where n.campaign_id = p_campaign_id
     and p.campaign_id = p_campaign_id
     and private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
     and p.recipient_id <> (select auth.uid())
     and private.character_reader(n.character_id) = (select auth.uid())
   order by p.entry_id
   limit 500;
$$;
revoke all on function public.npc_inventory_to_take(uuid) from public, anon;
grant execute on function public.npc_inventory_to_take(uuid) to authenticated;
