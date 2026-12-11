-- Encounters in the campaign log (follow-up of phases D2 and P5).
--
-- - New category 'encounter' with the events encounter.started and
--   encounter.ended, written when a running encounter is inserted or its
--   status turns to 'ended'.
-- - campaign_logs.encounter_id names the encounter (plaintext id); its title
--   stays inside the encrypted start event and is resolved in the browser.
-- - Every member reads encounter entries: who started or ended a fight is
--   known to everyone in it anyway (campaign_encounters is readable by all
--   members). Other categories keep their visibility.

alter table public.campaign_logs
  add column encounter_id uuid null references public.campaign_encounters(id) on delete set null;

create index idx_campaign_logs_encounter on public.campaign_logs (encounter_id) where encounter_id is not null;

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter'));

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
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended'
));

-- The writer gains the encounter id; existing callers pass fewer arguments
drop function private.write_campaign_log(uuid, text, text, uuid, uuid, uuid);

create function private.write_campaign_log(
  p_campaign_id uuid,
  p_category text,
  p_event text,
  p_character_id uuid default null,
  p_subject_user_id uuid default null,
  p_content_id uuid default null,
  p_encounter_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_floor text := private.log_severity_floor(p_event);
  v_id uuid;
begin
  -- A campaign that is being deleted gets no new entries
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;

  select l.id into v_id
  from public.campaign_logs l
  where l.campaign_id = p_campaign_id
    and l.event = p_event
    and l.actor_id is not distinct from v_actor
    and l.character_id is not distinct from p_character_id
    and l.subject_user_id is not distinct from p_subject_user_id
    and l.content_id is not distinct from p_content_id
    and l.encounter_id is not distinct from p_encounter_id
    and l.created_at > now() - interval '2 minutes'
  order by l.created_at desc
  limit 1
  for update;

  if v_id is not null then
    update public.campaign_logs
       set created_at = now(), severity = v_floor, key_version = null, iv = null, encrypted_details = null
     where id = v_id;
  else
    insert into public.campaign_logs (campaign_id, actor_id, subject_user_id, character_id, content_id, encounter_id, category, severity, event)
    values (p_campaign_id, v_actor, p_subject_user_id, p_character_id, p_content_id, p_encounter_id, p_category, v_floor, p_event);
  end if;
end;
$$;

revoke all on function private.write_campaign_log(uuid, text, text, uuid, uuid, uuid, uuid) from public;

create or replace function private.log_encounter_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_campaign_log(new.campaign_id, 'encounter', 'encounter.started', null, null, null, new.id);
  elsif new.status = 'ended' and old.status is distinct from 'ended' then
    perform private.write_campaign_log(new.campaign_id, 'encounter', 'encounter.ended', null, null, null, new.id);
  end if;
  return null;
end;
$$;

revoke all on function private.log_encounter_change() from public;

create trigger log_encounter_change
  after insert or update of status on public.campaign_encounters
  for each row execute function private.log_encounter_change();

-- Members also read encounter entries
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
      )
    )
  );
