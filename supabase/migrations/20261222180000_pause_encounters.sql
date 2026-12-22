-- Paused fights (plan documentation/20261221_plan_next_stage/02_interface_polish.md,
-- phase 4).
--
-- - campaign_encounters.status gains 'paused' with paused_at. The unique index
--   still covers running fights only, so another fight may run meanwhile; a
--   campaign keeps at most ten paused ones. Paused fights are never pruned.
-- - campaign_encounter_pauses: one row per pause with the last event before it
--   and the roles at that moment (DM roles, owners of the characters), taken
--   under the lock that hands out event numbers. Readers derive the fight's
--   state with them: events before the pause keep the authority their authors
--   had, and hit points start again from the values of the play state after it.
--   Metadata only, ids every member reads elsewhere; written only by the
--   functions below.
-- - Ending a play session pauses the running fight in the same transaction.
-- - Log events encounter.paused and encounter.resumed.
--
-- Additive for the release before: it knows running and ended fights only and
-- shows a paused one nowhere. Play states written afterwards may carry the
-- field `fights`, which it can't read (see the change entry's rollbackReason).

begin;

-- ------------------------------------------------------------------------------
-- 1. Status
-- ------------------------------------------------------------------------------
alter table public.campaign_encounters add column paused_at timestamptz null;
alter table public.campaign_encounters drop constraint campaign_encounters_status_check;
alter table public.campaign_encounters add constraint campaign_encounters_status_check check (status in ('running', 'paused', 'ended'));
alter table public.campaign_encounters add constraint campaign_encounters_paused_check check ((status = 'paused') = (paused_at is not null));

create index idx_campaign_encounters_paused on public.campaign_encounters (campaign_id, paused_at desc) where status = 'paused';

-- ------------------------------------------------------------------------------
-- 2. Pauses
-- ------------------------------------------------------------------------------
create table public.campaign_encounter_pauses (
  encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  -- The last event before the pause
  seq          integer not null check (seq >= 0),
  paused_at    timestamptz not null default now(),
  resumed_at   timestamptz null,
  dm_ids       uuid[] not null,
  -- Character id -> user id of its owner
  owners       jsonb not null check (jsonb_typeof(owners) = 'object'),
  primary key (encounter_id, seq)
);

comment on table public.campaign_encounter_pauses is
  'Pauses of an encounter: last event before each and the roles at that moment; written only by pause_encounter, resume_encounter and the end of a play session.';

create index idx_campaign_encounter_pauses_campaign on public.campaign_encounter_pauses (campaign_id);

alter table public.campaign_encounter_pauses enable row level security;
revoke all on public.campaign_encounter_pauses from anon, authenticated;
grant select on public.campaign_encounter_pauses to authenticated;

create policy "Members read the pauses of the campaign's encounters"
  on public.campaign_encounter_pauses
  for select
  to authenticated
  using (private.is_campaign_member(campaign_id));

-- ------------------------------------------------------------------------------
-- 3. Functions
-- ------------------------------------------------------------------------------

/*
 * Pauses a running encounter. Callers check the rights. The row lock keeps
 * append_encounter_event from handing out a number meanwhile. Only one
 * encounter runs per campaign, so two pauses can't pass the limit together.
 */
create or replace function private.pause_running_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_seq integer;
begin
  select e.campaign_id, e.last_seq into v_campaign, v_seq
    from public.campaign_encounters e
   where e.id = p_encounter_id and e.status = 'running'
     for update;
  if v_campaign is null then
    raise exception 'Not a running encounter' using errcode = '40001', detail = 'encounter_not_running';
  end if;
  if (select count(*) from public.campaign_encounters e where e.campaign_id = v_campaign and e.status = 'paused') >= 10 then
    raise exception 'At most ten paused encounters per campaign' using errcode = '23514', detail = 'encounter_paused_limit';
  end if;

  -- Nothing happened since the last pause: that pause goes on, with the roles of its events
  insert into public.campaign_encounter_pauses as p (encounter_id, campaign_id, seq, dm_ids, owners)
  values (
    p_encounter_id,
    v_campaign,
    v_seq,
    coalesce((select array_agg(m.user_id) from public.campaign_members m where m.campaign_id = v_campaign and m.role in ('owner', 'co_owner', 'dm')), '{}'),
    coalesce((select jsonb_object_agg(ch.id, ch.owner_id) from public.characters ch where ch.campaign_id = v_campaign and ch.kind = 'pc' and ch.owner_id is not null), '{}'::jsonb)
  )
  on conflict (encounter_id, seq) do update set resumed_at = null;

  update public.campaign_encounters set status = 'paused', paused_at = now() where id = p_encounter_id;
end;
$$;
revoke all on function private.pause_running_encounter(uuid) from public, anon, authenticated;

-- A DM role pauses the running encounter
create or replace function public.pause_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles pause an encounter' using errcode = '42501';
  end if;
  perform private.pause_running_encounter(p_encounter_id);
end;
$$;
revoke all on function public.pause_encounter(uuid) from public, anon;
grant execute on function public.pause_encounter(uuid) to authenticated;

-- A DM role resumes a paused encounter while no other one runs
create or replace function public.resume_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_status text;
begin
  select e.campaign_id, e.status into v_campaign, v_status from public.campaign_encounters e where e.id = p_encounter_id for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles resume an encounter' using errcode = '42501';
  end if;
  if not private.campaign_module_on(v_campaign, 'encounters') then
    raise exception 'The encounters module is off' using errcode = '42501', detail = 'module_off';
  end if;
  if v_status <> 'paused' then
    raise exception 'Not a paused encounter' using errcode = '40001', detail = 'encounter_not_paused';
  end if;
  if exists (select 1 from public.campaign_encounters e where e.campaign_id = v_campaign and e.status = 'running') then
    raise exception 'An encounter is already running' using errcode = '23505', detail = 'encounter_running';
  end if;
  update public.campaign_encounter_pauses set resumed_at = now() where encounter_id = p_encounter_id and resumed_at is null;
  update public.campaign_encounters set status = 'running', paused_at = null where id = p_encounter_id;
end;
$$;
revoke all on function public.resume_encounter(uuid) from public, anon;
grant execute on function public.resume_encounter(uuid) to authenticated;

-- A DM role ends a running or paused encounter
create or replace function public.end_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status in ('running', 'paused') for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles end an open encounter' using errcode = '42501';
  end if;
  update public.campaign_encounters set status = 'ended', ended_at = now(), paused_at = null where id = p_encounter_id;
end;
$$;

-- Events go to the running encounter only; a paused one says so
create or replace function public.append_encounter_event(
  p_encounter_id uuid,
  p_scope text,
  p_key_version integer,
  p_iv text,
  p_ciphertext text
)
returns table (id uuid, seq integer, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_status text;
  v_seq integer;
  v_expected integer;
begin
  select e.campaign_id, e.status into v_campaign, v_status from public.campaign_encounters e where e.id = p_encounter_id for update;
  if v_campaign is null or not private.is_campaign_member(v_campaign) then
    raise exception 'Not a running encounter of your campaign' using errcode = '42501';
  end if;
  if v_status = 'paused' then
    raise exception 'The encounter is paused' using errcode = '40001', detail = 'encounter_paused';
  end if;
  if v_status <> 'running' then
    raise exception 'Not a running encounter of your campaign' using errcode = '42501';
  end if;
  if not private.campaign_module_on(v_campaign, 'encounters') then
    raise exception 'The encounters module is off' using errcode = '42501', detail = 'module_off';
  end if;
  if p_scope not in ('all', 'gm') or (p_scope = 'gm' and not private.is_campaign_dm(v_campaign)) then
    raise exception 'Scope not allowed' using errcode = '42501', detail = 'scope';
  end if;

  select case when p_scope = 'all' then c.campaign_key_version else c.dm_key_version end into v_expected
  from public.campaigns c where c.id = v_campaign;
  if p_key_version is distinct from v_expected then
    raise exception 'key_version_conflict' using errcode = '40001', detail = 'key_version_conflict';
  end if;

  if (
    select count(*) from public.campaign_encounter_events x
    where x.author_id = v_uid and x.campaign_id = v_campaign and x.created_at > now() - interval '1 minute'
  ) >= 60 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_encounter_events';
  end if;

  update public.campaign_encounters e set last_seq = e.last_seq + 1 where e.id = p_encounter_id returning e.last_seq into v_seq;

  return query
    insert into public.campaign_encounter_events as ev (encounter_id, campaign_id, seq, author_id, scope, key_version, iv, ciphertext)
    values (p_encounter_id, v_campaign, v_seq, v_uid, p_scope, p_key_version, p_iv, p_ciphertext)
    returning ev.id, ev.seq, ev.created_at;
end;
$$;

-- ------------------------------------------------------------------------------
-- 4. The end of a play session pauses the running fight
-- ------------------------------------------------------------------------------
create or replace function private.pause_encounter_with_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_encounter uuid;
begin
  select e.id into v_encounter from public.campaign_encounters e where e.campaign_id = new.campaign_id and e.status = 'running';
  if v_encounter is not null then
    perform private.pause_running_encounter(v_encounter);
  end if;
  return null;
end;
$$;
revoke all on function private.pause_encounter_with_session() from public, anon, authenticated;

create trigger pause_encounter_with_session
  after update of ended_at on public.campaign_sessions
  for each row
  when (old.ended_at is null and new.ended_at is not null)
  execute function private.pause_encounter_with_session();

-- ------------------------------------------------------------------------------
-- 5. Campaign log
-- ------------------------------------------------------------------------------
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
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved',
  'assistant.enabled', 'assistant.disabled', 'assistant.consented', 'assistant.withdrawn'
));

create or replace function private.log_encounter_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_campaign_log(new.campaign_id, 'encounter', 'encounter.started', null, null, null, new.id);
  elsif new.status is distinct from old.status then
    perform private.write_campaign_log(
      new.campaign_id,
      'encounter',
      case new.status when 'ended' then 'encounter.ended' when 'paused' then 'encounter.paused' else 'encounter.resumed' end,
      null, null, null, new.id
    );
  end if;
  return null;
end;
$$;

commit;
