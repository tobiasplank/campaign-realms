-- Undo from the toast (inventory tab): the owner takes back an own entry
-- written moments ago, e.g. items removed or a potion drunk by mistake. Only
-- immediate owner entries without a distribution (use, exchange, wear) can be
-- undone, and only for 15 minutes; trades, gifts and requests have their own
-- withdraw paths. The entry is kept as 'withdrawn', so it no longer counts.

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged', 'inventory.used', 'inventory.undone',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved'
));

create or replace function public.undo_own_inventory_entry(p_campaign_id uuid, p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid;
begin
  select p.character_id into v_character
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id
   where e.id = p_entry_id
     and e.campaign_id = p_campaign_id
     and e.author_id = v_uid
     and e.author_role = 'owner'
     and e.distribution_id is null
     and e.status = 'applied'
     and e.created_at > now() - interval '15 minutes'
   limit 1;
  if v_character is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only a recent own entry can be undone' using errcode = '42501';
  end if;

  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = v_uid
   where id = p_entry_id;

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.undone', v_character);
end;
$$;

revoke all on function public.undo_own_inventory_entry(uuid, uuid) from public, anon;
grant execute on function public.undo_own_inventory_entry(uuid, uuid) to authenticated;
