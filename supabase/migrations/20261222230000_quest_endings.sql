-- Two more ways a quest can end (plan 20261221_plan_next_stage/02, phase 6):
-- `void` (no longer valid) and `expired` (waited too long). The status lives
-- in the ciphertext; the database only knows the log events and the function
-- that writes them. Everything older releases send stays accepted.

begin;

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
  'encounter.started', 'encounter.paused', 'encounter.resumed', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.void', 'quest.expired', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved',
  'assistant.enabled', 'assistant.disabled', 'assistant.consented', 'assistant.withdrawn'
));

-- p_status is the new status as the DM's browser stored it inside the
-- ciphertext; the server checks only the role and that the quest exists
create or replace function public.log_quest_status(p_campaign_id uuid, p_content_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('offered', 'accepted', 'completed', 'failed', 'abandoned', 'void', 'expired') then
    raise exception 'Unknown status' using errcode = '22023', detail = 'status';
  end if;
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles change the status of a quest' using errcode = '42501';
  end if;
  if not exists (select 1 from public.campaign_content c where c.id = p_content_id and c.campaign_id = p_campaign_id and c.kind = 'quest') then
    raise exception 'Unknown quest' using errcode = '23503';
  end if;
  perform private.write_campaign_log(p_campaign_id, 'quest', 'quest.' || p_status, null, null, p_content_id);
end;
$$;

commit;
