-- Simpler roles (plan 20261221_plan_next_stage/03_roles.md, phase 2):
-- campaign_members.role holds only dm, player and guest. Who the owner is
-- stands in campaigns.owner_id alone (gold crown); campaigns.deputy_owner_id
-- names who takes over when the owner is gone (silver crown). Every DM manages
-- settings and members, only the owner appoints and removes DMs.
--
-- The release before this one keeps working ([DB-11]): it still writes the
-- roles owner and co_owner, which protect_owner_membership turns into dm, and
-- it still passes co_owner to transfer_campaign_ownership. Rules that name all
-- three DM roles stay as they are. All of that may go one release later.

begin;

-- ---------------------------------------------------------------------------
-- 1. Who the owner is
-- ---------------------------------------------------------------------------

create or replace function private.campaign_owner_id(p_campaign_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.owner_id from public.campaigns c where c.id = p_campaign_id
$$;

revoke all on function private.campaign_owner_id(uuid) from public, anon;
grant execute on function private.campaign_owner_id(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Roles: owner and co_owner become dm
-- ---------------------------------------------------------------------------

-- Nobody loses the DM key and nothing happened in the campaign: no log entry,
-- no notification, no live signal
alter table public.campaign_members disable trigger user;
update public.campaign_members set role = 'dm' where role in ('owner', 'co_owner');
insert into public.campaign_members (campaign_id, user_id, role)
select c.id, c.owner_id, 'dm' from public.campaigns c
on conflict (campaign_id, user_id) do update set role = 'dm' where campaign_members.role <> 'dm';
alter table public.campaign_members enable trigger user;

alter table public.campaign_members drop constraint campaign_members_role_check;
alter table public.campaign_members add constraint campaign_members_role_check check (role in ('dm', 'player', 'guest'));

-- Runs before every write: names of older releases are read as dm; members
-- may not touch the owner's row, and only the owner makes or unmakes DMs
create or replace function private.protect_owner_membership()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if tg_op <> 'DELETE' and new.role in ('owner', 'co_owner') then
    new.role := 'dm';
  end if;
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    raise exception 'Members join only with an invite' using errcode = '42501', detail = 'forbidden';
  end if;

  v_owner := private.campaign_owner_id(old.campaign_id);
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.campaign_id is distinct from old.campaign_id then
      raise exception 'A membership stays with its member' using errcode = '42501', detail = 'forbidden';
    end if;
    if new.role is distinct from old.role then
      if old.user_id = v_owner then
        raise exception 'The owner stays Dungeon Master' using errcode = '42501', detail = 'owner_role';
      end if;
      if 'dm' in (old.role, new.role) and v_owner is distinct from (select auth.uid()) then
        raise exception 'Only the owner appoints and removes DMs' using errcode = '42501', detail = 'dm_role';
      end if;
    end if;
    return new;
  end if;

  if old.user_id = v_owner then
    raise exception 'The owner leaves only by passing the crown on' using errcode = '42501', detail = 'owner_role';
  end if;
  if old.role = 'dm' and old.user_id is distinct from (select auth.uid()) and v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the owner removes DMs' using errcode = '42501', detail = 'dm_role';
  end if;
  return old;
end;
$$;

-- The owner's own row says nothing new to anyone
create or replace function private.notify_member_joined()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is distinct from private.campaign_owner_id(new.campaign_id) then
    perform private.notify(private.campaign_dm_ids(new.campaign_id), 'member_joined', new.campaign_id, null, new.user_id::text);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Rules that named only owners and co-owners: every DM
-- ---------------------------------------------------------------------------

drop policy "Owners and Co-Owners can update campaigns" on public.campaigns;
create policy "DM roles update campaigns" on public.campaigns
  for update to authenticated
  using (private.is_campaign_dm(id))
  with check (private.is_campaign_dm(id));

drop policy "Owners and co-owners can update member roles" on public.campaign_members;
create policy "DM roles update member roles" on public.campaign_members
  for update to authenticated
  using (private.is_campaign_dm(campaign_id))
  with check (private.is_campaign_dm(campaign_id));

drop policy "Members can leave or owners can remove" on public.campaign_members;
create policy "Members leave, DM roles remove" on public.campaign_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.is_campaign_dm(campaign_id));

-- An invite as DM appoints a DM: owner only
drop policy "Owners and co-owners can create invites" on public.campaign_invites;
create policy "DM roles create invites" on public.campaign_invites
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and use_count = 0
    and revoked_at is null
    and private.is_campaign_dm(campaign_id)
    and (role <> 'dm' or private.campaign_owner_id(campaign_id) = (select auth.uid()))
  );

drop policy "Owners and co-owners can delete invites" on public.campaign_invites;
create policy "DM roles delete invites" on public.campaign_invites
  for delete to authenticated
  using (private.is_campaign_dm(campaign_id));

drop policy "Owners and co-owners can revoke invites" on public.campaign_invites;
create policy "DM roles revoke invites" on public.campaign_invites
  for update to authenticated
  using (private.is_campaign_dm(campaign_id))
  with check (
    private.is_campaign_dm(campaign_id)
    and (role <> 'dm' or revoked_at is not null or private.campaign_owner_id(campaign_id) = (select auth.uid()))
  );

drop policy "Owners and co-owners can view invites" on public.campaign_invites;
create policy "DM roles view invites" on public.campaign_invites
  for select to authenticated
  using (private.is_campaign_dm(campaign_id));

create or replace function public.set_campaign_assistant(p_campaign_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was boolean;
begin
  if not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DMs switch the assistant' using errcode = '42501';
  end if;
  v_was := private.assistant_enabled(p_campaign_id);
  if v_was = p_enabled then
    return p_enabled;
  end if;
  update public.campaigns c
     set module_settings = coalesce(c.module_settings, '{}'::jsonb) || jsonb_build_object('assistant', jsonb_build_object('enabled', p_enabled))
   where c.id = p_campaign_id;
  if not p_enabled then
    delete from public.campaign_assistant_consents a where a.campaign_id = p_campaign_id;
  end if;
  perform private.write_campaign_log(p_campaign_id, 'membership', case when p_enabled then 'assistant.enabled' else 'assistant.disabled' end);
  return p_enabled;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Silver crown and requests for the gold one
-- ---------------------------------------------------------------------------

alter table public.campaigns
  add column deputy_owner_id uuid references auth.users (id) on delete set null;
alter table public.campaigns
  add constraint campaigns_deputy_is_not_owner check (deputy_owner_id is distinct from owner_id);
create index idx_campaigns_deputy_owner_id on public.campaigns (deputy_owner_id) where deputy_owner_id is not null;

create or replace function private.protect_campaign_platform_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_suspended or new.suspension_reason is not null
       or new.campaign_key_version <> 0 or new.dm_key_version <> 0
       or new.campaign_key_check is not null or new.dm_key_check is not null
       or new.dm_public_key_x25519 is not null or new.dm_public_key_mlkem is not null
       or new.campaign_key_rotation_required or new.dm_key_rotation_required
       or new.deputy_owner_id is not null then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.deputy_owner_id is distinct from old.deputy_owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason
     or new.campaign_key_version is distinct from old.campaign_key_version
     or new.dm_key_version is distinct from old.dm_key_version
     or new.campaign_key_check is distinct from old.campaign_key_check
     or new.dm_key_check is distinct from old.dm_key_check
     or new.dm_public_key_x25519 is distinct from old.dm_public_key_x25519
     or new.dm_public_key_mlkem is distinct from old.dm_public_key_mlkem
     or new.campaign_key_rotation_required is distinct from old.campaign_key_rotation_required
     or new.dm_key_rotation_required is distinct from old.dm_key_rotation_required then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- One row per request; ended ones stay 90 days, so that nobody has the owner
-- mailed again and again. A request counts only once its mail went out.
create table public.campaign_crown_requests (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  requester_id uuid not null references auth.users (id) on delete cascade,
  -- deputy: holder of the silver crown; dm: any DM when nobody else can act
  kind text not null check (kind in ('deputy', 'dm')),
  absent_days integer not null check (absent_days >= 0),
  asked_at timestamptz not null default now(),
  due_at timestamptz not null,
  mailed_at timestamptz,
  ended_at timestamptz,
  outcome text check (outcome in ('taken_over', 'refused', 'withdrawn', 'dropped')),
  constraint campaign_crown_requests_due check (due_at > asked_at),
  constraint campaign_crown_requests_ended check ((ended_at is null) = (outcome is null))
);
create unique index campaign_crown_requests_running on public.campaign_crown_requests (campaign_id) where ended_at is null;
create index idx_campaign_crown_requests_campaign on public.campaign_crown_requests (campaign_id, asked_at desc);
create index idx_campaign_crown_requests_requester on public.campaign_crown_requests (requester_id);

alter table public.campaign_crown_requests enable row level security;
revoke all on public.campaign_crown_requests from anon, authenticated;
grant select on public.campaign_crown_requests to authenticated;

create policy "DM roles read the requests for the crown" on public.campaign_crown_requests
  for select to authenticated
  using (private.is_campaign_dm(campaign_id));

create trigger broadcast_change
  after insert or delete or update on public.campaign_crown_requests
  for each row execute function private.broadcast_change();

-- Log events of the crowns. Several happen without a signed-in member (the
-- deadline passes, an account is deleted), so the actor is named.
alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated', 'character.handed_over',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'crown.silver_given', 'crown.silver_taken_back', 'crown.silver_lost',
  'crown.requested', 'crown.withdrawn', 'crown.refused', 'crown.request_ended',
  'crown.passed', 'crown.taken_over', 'crown.inherited',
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

create or replace function private.write_crown_log(p_campaign_id uuid, p_event text, p_actor uuid, p_subject uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;
  insert into public.campaign_logs (campaign_id, actor_id, subject_user_id, category, severity, event)
  values (
    p_campaign_id,
    (select p.id from public.profiles p where p.id = p_actor),
    (select p.id from public.profiles p where p.id = p_subject),
    'membership',
    private.log_severity_floor(p_event),
    p_event
  );
end;
$$;

revoke all on function private.write_crown_log(uuid, text, uuid, uuid) from public, anon, authenticated;

-- When a member last used the application, in any campaign. The last sign-in
-- alone is not enough: a session that stays open never signs in again.
create or replace function private.last_active_at(p_user_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select coalesce(u.last_sign_in_at, u.created_at) from auth.users u where u.id = p_user_id),
    (select max(greatest(s.created_at, s.refreshed_at at time zone 'utc')) from auth.sessions s where s.user_id = p_user_id),
    (select max(v.seen_at) from public.campaign_member_visits v where v.user_id = p_user_id)
  )
$$;

revoke all on function private.last_active_at(uuid) from public, anon, authenticated;

create or replace function private.absent_days(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(floor(extract(epoch from now() - private.last_active_at(p_user_id)) / 86400), 0)::integer
$$;

revoke all on function private.absent_days(uuid) from public, anon, authenticated;

-- Which request a member may make now, null for none. With a silver crown its
-- holder asks after 14 days; without one any DM after 30 days, also when the
-- holder has been gone just as long.
create or replace function private.crown_request_kind(p_campaign_id uuid, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_deputy uuid;
  v_absent integer;
begin
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy
    from public.campaigns c where c.id = p_campaign_id and not c.is_suspended;
  if v_owner is null or v_owner = p_user_id or not private.user_has_campaign_role(p_campaign_id, p_user_id, array['dm']) then
    return null;
  end if;
  v_absent := private.absent_days(v_owner);
  if v_deputy = p_user_id then
    return case when v_absent >= 14 then 'deputy' end;
  end if;
  if v_absent >= 30 and (v_deputy is null or private.absent_days(v_deputy) >= 30) then
    return 'dm';
  end if;
  return null;
end;
$$;

revoke all on function private.crown_request_kind(uuid, uuid) from public, anon, authenticated;

-- The one place that changes the owner. The caller holds the campaign's lock,
-- has checked the new owner and writes the log entry; p_outcome is what
-- happens to a running request.
create or replace function private.move_crown(p_campaign_id uuid, p_to uuid, p_deputy uuid, p_outcome text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.campaigns c
     set owner_id = p_to,
         deputy_owner_id = coalesce(p_deputy, nullif(c.deputy_owner_id, p_to)),
         updated_at = now()
   where c.id = p_campaign_id;
  update public.campaign_crown_requests r
     set ended_at = now(), outcome = p_outcome
   where r.campaign_id = p_campaign_id and r.ended_at is null;
end;
$$;

revoke all on function private.move_crown(uuid, uuid, uuid, text) from public, anon, authenticated;

-- Older releases call it with three arguments
drop function public.transfer_campaign_ownership(uuid, uuid, text);
create function public.transfer_campaign_ownership(p_campaign_id uuid, p_new_owner_id uuid, p_previous_role text, p_become_deputy boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_role text := case when p_previous_role = 'co_owner' then 'dm' else p_previous_role end;
  v_owner uuid;
begin
  if v_caller is null then
    raise exception 'Not signed in' using errcode = '42501', detail = 'forbidden';
  end if;
  if v_role is null or v_role not in ('dm', 'player', 'guest') or (p_become_deputy and v_role <> 'dm') then
    raise exception 'Invalid role for the previous owner' using errcode = '23514', detail = 'invalid_role';
  end if;

  -- Serializes concurrent transfers and requests of this campaign
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id for update;
  if v_owner is null or v_owner <> v_caller then
    raise exception 'Only the owner can transfer the campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_new_owner_id is null or p_new_owner_id = v_caller then
    raise exception 'Choose another member' using errcode = '23514', detail = 'invalid_target';
  end if;
  perform 1 from public.campaign_members m
    where m.campaign_id = p_campaign_id and m.user_id = p_new_owner_id and m.role = 'dm'
      for update;
  if not found then
    raise exception 'The new owner must be a DM' using errcode = '23514', detail = 'invalid_target';
  end if;

  perform private.move_crown(
    p_campaign_id, p_new_owner_id, case when p_become_deputy then v_caller end,
    case when exists (
      select 1 from public.campaign_crown_requests r
       where r.campaign_id = p_campaign_id and r.ended_at is null and r.requester_id = p_new_owner_id
    ) then 'taken_over' else 'dropped' end
  );
  perform private.write_crown_log(p_campaign_id, 'crown.passed', v_caller, p_new_owner_id);
  if p_become_deputy then
    perform private.write_crown_log(p_campaign_id, 'crown.silver_given', p_new_owner_id, v_caller);
  end if;
  if v_role <> 'dm' then
    update public.campaign_members m set role = v_role where m.campaign_id = p_campaign_id and m.user_id = v_caller;
  end if;
end;
$$;

revoke all on function public.transfer_campaign_ownership(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.transfer_campaign_ownership(uuid, uuid, text, boolean) to authenticated, service_role;

-- Gives the silver crown to a DM, or takes it back (null)
create or replace function public.set_campaign_deputy(p_campaign_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_deputy uuid;
begin
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy from public.campaigns c where c.id = p_campaign_id for update;
  if v_caller is null or v_owner is distinct from v_caller then
    raise exception 'Only the owner gives the silver crown' using errcode = '42501', detail = 'forbidden';
  end if;
  if p_user_id is not distinct from v_deputy then
    return;
  end if;
  if p_user_id is not null and (p_user_id = v_owner or not private.user_has_campaign_role(p_campaign_id, p_user_id, array['dm'])) then
    raise exception 'The silver crown goes to another DM' using errcode = '23514', detail = 'invalid_target';
  end if;
  update public.campaigns c set deputy_owner_id = p_user_id, updated_at = now() where c.id = p_campaign_id;
  -- Taking the crown from its holder also answers their request
  update public.campaign_crown_requests r
     set ended_at = now(), outcome = 'refused'
   where r.campaign_id = p_campaign_id and r.ended_at is null and r.kind = 'deputy';
  if p_user_id is null then
    perform private.write_crown_log(p_campaign_id, 'crown.silver_taken_back', v_caller, v_deputy);
  else
    perform private.write_crown_log(p_campaign_id, 'crown.silver_given', v_caller, p_user_id);
  end if;
end;
$$;

revoke all on function public.set_campaign_deputy(uuid, uuid) from public, anon;
grant execute on function public.set_campaign_deputy(uuid, uuid) to authenticated;

-- The mail and the pages name the last day to answer, so the deadline is the
-- end of that day (Central European time) and never earlier than promised
create or replace function private.crown_deadline(p_from timestamptz, p_days integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('day', p_from at time zone 'Europe/Berlin') + make_interval(days => p_days + 1) - interval '1 minute') at time zone 'Europe/Berlin'
$$;

revoke all on function private.crown_deadline(timestamptz, integer) from public, anon, authenticated;

-- A DM asks for the gold crown. The request waits for its mail: the server
-- calls start_crown_request once the mail to the owner is on its way.
create or replace function public.request_campaign_crown(p_campaign_id uuid)
returns table (request_id uuid, owner_id uuid, absent_days integer, due_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_kind text;
  v_limit integer;
  v_owned integer;
begin
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id for update;
  if v_caller is null or v_owner is null or not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DMs ask for the crown' using errcode = '42501', detail = 'forbidden';
  end if;
  v_kind := private.crown_request_kind(p_campaign_id, v_caller);
  if v_kind is null then
    raise exception 'The owner is not gone long enough' using errcode = '23514', detail = 'not_absent';
  end if;

  -- The same limit applies when the deadline passes (enforce_owned_limit)
  v_limit := (private.current_plan_limits()).max_owned_campaigns;
  select count(*) into v_owned from public.campaigns c where c.owner_id = v_caller;
  if v_owned >= v_limit then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'owned_campaigns';
  end if;

  -- Left behind when the server stopped between the request and its mail
  delete from public.campaign_crown_requests r
   where r.campaign_id = p_campaign_id and r.mailed_at is null and r.asked_at < now() - interval '5 minutes';
  if exists (select 1 from public.campaign_crown_requests r where r.campaign_id = p_campaign_id and r.ended_at is null) then
    raise exception 'Somebody already asks for the crown' using errcode = '23505', detail = 'running';
  end if;
  if exists (select 1 from public.campaign_crown_requests r where r.campaign_id = p_campaign_id and r.mailed_at > now() - interval '1 day') then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;

  return query
  insert into public.campaign_crown_requests as r (campaign_id, requester_id, kind, absent_days, due_at)
  values (p_campaign_id, v_caller, v_kind, private.absent_days(v_owner), private.crown_deadline(now(), case when v_kind = 'deputy' then 3 else 7 end))
  returning r.id, v_owner, r.absent_days, r.due_at;
end;
$$;

revoke all on function public.request_campaign_crown(uuid) from public, anon;
grant execute on function public.request_campaign_crown(uuid) to authenticated;

-- Server only: the mail went out (the request counts from now on) or not (it never was)
create or replace function public.start_crown_request(p_request_id uuid, p_mailed boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.campaign_crown_requests;
begin
  if not p_mailed then
    delete from public.campaign_crown_requests r where r.id = p_request_id and r.mailed_at is null;
    return false;
  end if;
  update public.campaign_crown_requests r set mailed_at = now()
   where r.id = p_request_id and r.mailed_at is null and r.ended_at is null
  returning * into v_request;
  if v_request.id is null then
    return false;
  end if;
  perform private.write_crown_log(v_request.campaign_id, 'crown.requested', v_request.requester_id, null);
  return true;
end;
$$;

revoke all on function public.start_crown_request(uuid, boolean) from public, anon, authenticated;
grant execute on function public.start_crown_request(uuid, boolean) to service_role;

-- The requester withdraws, the owner refuses
create or replace function public.end_crown_request(p_campaign_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_request public.campaign_crown_requests;
  v_outcome text;
begin
  select c.owner_id into v_owner from public.campaigns c where c.id = p_campaign_id for update;
  select r.* into v_request from public.campaign_crown_requests r where r.campaign_id = p_campaign_id and r.ended_at is null for update;
  if v_caller is null or v_owner is null or (v_caller <> v_owner and v_caller is distinct from v_request.requester_id) then
    raise exception 'Only the owner and the requester end a request' using errcode = '42501', detail = 'forbidden';
  end if;
  if v_request.id is null then
    raise exception 'Nobody asks for the crown' using errcode = '23514', detail = 'no_request';
  end if;
  v_outcome := case when v_caller = v_owner then 'refused' else 'withdrawn' end;
  update public.campaign_crown_requests r set ended_at = now(), outcome = v_outcome where r.id = v_request.id;
  perform private.write_crown_log(
    p_campaign_id, 'crown.' || v_outcome, v_caller, case when v_outcome = 'refused' then v_request.requester_id end
  );
  return v_outcome;
end;
$$;

revoke all on function public.end_crown_request(uuid) from public, anon;
grant execute on function public.end_crown_request(uuid) to authenticated;

-- Requests whose deadline passed: the crown moves. Hourly for all campaigns,
-- and at once for a campaign somebody looks at.
create or replace function private.settle_crown_requests(p_campaign_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due record;
  v_owner uuid;
  v_request public.campaign_crown_requests;
  v_moved integer := 0;
begin
  for v_due in
    select r.id, r.campaign_id
      from public.campaign_crown_requests r
      join public.campaigns c on c.id = r.campaign_id and not c.is_suspended
     where r.ended_at is null and r.mailed_at is not null and r.due_at <= now()
       and (p_campaign_id is null or r.campaign_id = p_campaign_id)
     order by r.due_at
  loop
    select c.owner_id into v_owner from public.campaigns c where c.id = v_due.campaign_id for update;
    -- Refused or withdrawn while this waited for the lock
    select r.* into v_request from public.campaign_crown_requests r where r.id = v_due.id and r.ended_at is null for update;
    continue when v_owner is null or v_request.id is null;
    begin
      perform private.move_crown(v_due.campaign_id, v_request.requester_id, null, 'taken_over');
      perform private.write_crown_log(v_due.campaign_id, 'crown.taken_over', v_request.requester_id, v_owner);
      v_moved := v_moved + 1;
    exception when sqlstate 'PT413' then
      -- Owns too many campaigns by now
      update public.campaign_crown_requests r set ended_at = now(), outcome = 'dropped' where r.id = v_request.id;
      perform private.write_crown_log(v_due.campaign_id, 'crown.request_ended', null, v_request.requester_id);
    end;
  end loop;
  if p_campaign_id is null then
    delete from public.campaign_crown_requests r where r.ended_at < now() - interval '90 days';
  end if;
  return v_moved;
end;
$$;

revoke all on function private.settle_crown_requests(uuid) from public, anon, authenticated;

select cron.schedule('settle-crown-requests', '7 * * * *', 'select private.settle_crown_requests()');

-- Who carries the crowns; for DM roles also a running request, how long the
-- owner has been gone (from 14 days on) and what the caller may ask for
create or replace function public.campaign_crowns(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_deputy uuid;
  v_dm boolean;
begin
  if v_caller is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  perform private.settle_crown_requests(p_campaign_id);
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy from public.campaigns c where c.id = p_campaign_id;
  v_dm := private.is_campaign_dm(p_campaign_id);
  return jsonb_build_object(
    'ownerId', v_owner,
    'deputyId', v_deputy,
    -- Shorter absences are nobody's business
    'absentDays', case when v_dm and private.absent_days(v_owner) >= 14 then private.absent_days(v_owner) end,
    'mayAsk', private.crown_request_kind(p_campaign_id, v_caller),
    'request', case when v_dm then (
      select jsonb_build_object(
        'requesterId', r.requester_id, 'kind', r.kind, 'absentDays', r.absent_days,
        'askedAt', to_char(r.asked_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'dueAt', to_char(r.due_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      )
      from public.campaign_crown_requests r
      where r.campaign_id = p_campaign_id and r.ended_at is null and r.mailed_at is not null
    ) end
  );
end;
$$;

revoke all on function public.campaign_crowns(uuid) from public, anon;
grant execute on function public.campaign_crowns(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Leaving, losing the DM role, deleting the account
-- ---------------------------------------------------------------------------

-- The owner leaves only when somebody holds the silver crown: it turns gold
create or replace function public.leave_campaign(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_owner uuid;
  v_deputy uuid;
begin
  if v_caller is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501', detail = 'forbidden';
  end if;
  select c.owner_id, c.deputy_owner_id into v_owner, v_deputy from public.campaigns c where c.id = p_campaign_id for update;
  if v_owner = v_caller then
    if v_deputy is null then
      raise exception 'Pass the crown on first' using errcode = '23514', detail = 'owner_must_pass';
    end if;
    perform private.move_crown(p_campaign_id, v_deputy, null, 'dropped');
    perform private.write_crown_log(p_campaign_id, 'crown.inherited', null, v_deputy);
  end if;
  delete from public.campaign_members m where m.campaign_id = p_campaign_id and m.user_id = v_caller;
end;
$$;

revoke all on function public.leave_campaign(uuid) from public, anon;
grant execute on function public.leave_campaign(uuid) to authenticated;

create or replace function private.drop_crowns_of_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.role = 'dm' then
    return null;
  end if;
  update public.campaigns c set deputy_owner_id = null
   where c.id = old.campaign_id and c.deputy_owner_id = old.user_id;
  if found then
    perform private.write_crown_log(old.campaign_id, 'crown.silver_lost', null, old.user_id);
  end if;
  update public.campaign_crown_requests r set ended_at = now(), outcome = 'dropped'
   where r.campaign_id = old.campaign_id and r.requester_id = old.user_id and r.ended_at is null;
  if found then
    perform private.write_crown_log(old.campaign_id, 'crown.request_ended', null, old.user_id);
  end if;
  return null;
end;
$$;

revoke all on function private.drop_crowns_of_member() from public, anon, authenticated;

create trigger drop_crowns_of_member
  after delete or update of role on public.campaign_members
  for each row execute function private.drop_crowns_of_member();

-- Deleting an account deletes its campaigns (cascade), except where a silver
-- crown waits: that one turns gold first, even beyond the holder's limit of
-- owned campaigns, because the campaign would be lost otherwise
create or replace function private.enforce_owned_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_column text := tg_argv[0];
  v_limit_column text := tg_argv[1];
  v_quota text := tg_argv[2];
  v_owner uuid := (to_jsonb(new) ->> v_owner_column)::uuid;
  v_limit integer;
  v_count integer;
begin
  if v_owner is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_owner is not distinct from (to_jsonb(old) ->> v_owner_column)::uuid then
    return new;
  end if;
  if current_setting('realm.crown_inherited', true) = 'on' then
    return new;
  end if;

  v_limit := (to_jsonb(private.current_plan_limits()) ->> v_limit_column)::integer;

  -- Serializes concurrent creates and transfers for the same owner.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || v_owner::text, 0));

  execute format('select count(*) from %I.%I where %I = $1 and id <> $2', tg_table_schema, tg_table_name, v_owner_column)
    into v_count
    using v_owner, new.id;

  if v_count >= v_limit then
    raise exception 'quota_exceeded'
      using errcode = 'PT413',
            detail = case when tg_op = 'UPDATE' then v_quota || '_transfer' else v_quota end;
  end if;

  return new;
end;
$$;

create or replace function private.pass_crowns_of_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
begin
  perform set_config('realm.crown_inherited', 'on', true);
  for v_campaign in
    select c.id, c.deputy_owner_id from public.campaigns c
     where c.owner_id = old.id and c.deputy_owner_id is not null
       for update
  loop
    perform private.move_crown(v_campaign.id, v_campaign.deputy_owner_id, null, 'dropped');
    perform private.write_crown_log(v_campaign.id, 'crown.inherited', null, v_campaign.deputy_owner_id);
  end loop;
  perform set_config('realm.crown_inherited', '', true);
  return old;
end;
$$;

revoke all on function private.pass_crowns_of_account() from public, anon, authenticated;

create trigger pass_crowns_before_deletion
  before delete on auth.users
  for each row execute function private.pass_crowns_of_account();

commit;
