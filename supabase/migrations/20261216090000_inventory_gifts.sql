-- Gifts of homebrew grants (plan documentation/20261215_plan_homebrew_mechanics_and_reserve.md,
-- phase M6): a campaign feat, background or species may give coins and
-- items once at a level or at every level. The owner's browser books each
-- owed gift as an inventory entry of kind 'gift'; it waits like a transfer
-- until a DM browser checked it against the approved build (the server
-- can't read the build) and counts only once confirmed. Characters played
-- only by DM roles need no check (`private.await_transfer_check`).
--
-- Event list: the union of the branch's list and the assistant events of
-- 20261215160000, so the order in which both reach main loses no event.

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated', 'character.handed_over',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left', 'party.deactivated', 'party.reactivated', 'party.leader_appointed',
  'party.leader_elected', 'party.leader_removed', 'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged', 'inventory.used', 'inventory.undone', 'inventory.party_changed',
  'inventory.deposited', 'inventory.withdrawal_requested', 'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined', 'inventory.transfer_confirmed',
  'inventory.transfer_declined', 'inventory.gift_booked',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved',
  'assistant.enabled', 'assistant.disabled', 'assistant.consented', 'assistant.withdrawn'
));

create or replace function public.record_own_inventory_gift(p_campaign_id uuid, p_entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_distribution uuid := private.uuid_v7();
  v_id uuid;
begin
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner books the gifts of a character' using errcode = '42501';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, distribution_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_uid, 'owner', 'applied', v_distribution,
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    now()
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  perform private.await_transfer_check(v_distribution, p_campaign_id);
  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.gift_booked', v_character);
  return v_id;
end;
$$;

revoke all on function public.record_own_inventory_gift(uuid, jsonb) from public, anon;
grant execute on function public.record_own_inventory_gift(uuid, jsonb) to authenticated;
