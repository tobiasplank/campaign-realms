-- Phase Q: quest module (plan 20261212_plan_alpha_launch, section 14).
--
-- - A quest is campaign content of kind 'quest' (visibility 'party', 'gm'
--   or 'selected' for an audience of parties and characters, like wiki
--   entries). Title, text, status, origin, contractors, objectives, reward
--   and deadline live in the ciphertext.
-- - Hidden objectives and DM notes are one row of kind 'quest_secret' per
--   quest, always visibility 'gm'.
-- - Status changes are logged on request of a DM role (category 'quest').
--   The status itself stays encrypted; the log only says that a quest the
--   reader can open was offered, accepted, completed, failed or abandoned.
--   Members read quest entries of quests they can open.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret'
));

alter table public.campaign_content
  add constraint campaign_content_quest_secret_gm check (kind <> 'quest_secret' or visibility = 'gm');

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter', 'journal', 'item', 'quest'));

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
  'inventory.dm_changed', 'inventory.exchanged',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned'
));

/*
 * DM roles log a status change of a quest. p_status is the new status as
 * the DM's browser stored it inside the ciphertext; the server cannot check
 * it, only that the quest exists in the campaign.
 */
create or replace function public.log_quest_status(p_campaign_id uuid, p_content_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('offered', 'accepted', 'completed', 'failed', 'abandoned') then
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

revoke all on function public.log_quest_status(uuid, uuid, text) from public;
grant execute on function public.log_quest_status(uuid, uuid, text) to authenticated;

-- Members also read entries of quests they can open
drop policy "Members read their campaign log entries" on public.campaign_logs;
create policy "Members read their campaign log entries" on public.campaign_logs
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      private.is_campaign_member(campaign_id)
      and (
        actor_id = (select auth.uid())
        or subject_user_id = (select auth.uid())
        or category = 'encounter'
        or exists (select 1 from public.characters c where c.id = campaign_logs.character_id and c.owner_id = (select auth.uid()))
        or (
          category = 'quest'
          and exists (
            select 1 from public.campaign_content cc
             where cc.id = campaign_logs.content_id
               and private.can_read_campaign_content(cc.id, cc.campaign_id, cc.visibility, cc.key_version)
          )
        )
      )
    )
  );
