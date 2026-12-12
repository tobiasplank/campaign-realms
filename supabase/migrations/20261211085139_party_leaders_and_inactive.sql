-- ==============================================================================
-- Player management, phase P2a
-- (plan documentation/20261211_plan_campaign_dashboard_modules.md, section 3)
--
-- 1. Inactive characters and parties: only tidies up the choices of other
--    modules (encounters, unlocks, wiki permissions). Nothing is deleted, no
--    key is withdrawn, no membership ends; reactivating restores everything.
-- 2. Party leaders: DM roles appoint, members elect. One vote per character
--    of the party; a candidate needs more than half of all eligible
--    characters, and more than half voting for someone else (or for "no
--    leader") ends a leadership, also an appointed one. Eligible are active
--    (accepted) members whose character isn't inactive.
--
-- Only ids and timestamps in plaintext. All writes go through security
-- definer functions; the tables are read-only for members.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Inactive characters
-- ------------------------------------------------------------------------------
create table public.campaign_inactive_characters (
  character_id  uuid primary key references public.characters(id) on delete cascade,
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  since         timestamptz not null default now()
);

comment on table public.campaign_inactive_characters is
  'Characters a DM role set inactive in their campaign; they are left out of choices in other modules. Written by public.set_character_inactive.';

create index idx_campaign_inactive_characters_campaign on public.campaign_inactive_characters (campaign_id);

alter table public.campaign_inactive_characters enable row level security;

create policy campaign_inactive_characters_select on public.campaign_inactive_characters
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

grant select on public.campaign_inactive_characters to authenticated;

-- ------------------------------------------------------------------------------
-- 2. Party settings: inactive and leader
-- ------------------------------------------------------------------------------
create table public.campaign_party_settings (
  party_id             uuid primary key,
  campaign_id          uuid not null references public.campaigns(id) on delete cascade,
  inactive_since       timestamptz null,
  leader_character_id  uuid null references public.characters(id) on delete set null,
  leader_source        text null check (leader_source in ('dm', 'vote')),
  leader_since         timestamptz null,
  updated_at           timestamptz not null default now(),
  foreign key (party_id, campaign_id) references public.campaign_content(id, campaign_id) on delete cascade,
  check ((leader_character_id is null) = (leader_source is null) and (leader_source is null) = (leader_since is null))
);

comment on table public.campaign_party_settings is
  'Inactive state and leader of an adventuring party. Written by the party functions and the vote count.';

create index idx_campaign_party_settings_campaign on public.campaign_party_settings (campaign_id);
create index idx_campaign_party_settings_leader on public.campaign_party_settings (leader_character_id);

alter table public.campaign_party_settings enable row level security;

create policy campaign_party_settings_select on public.campaign_party_settings
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

grant select on public.campaign_party_settings to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Votes: one per character of the party; null means "no leader"
-- ------------------------------------------------------------------------------
create table public.campaign_party_votes (
  party_id             uuid not null,
  voter_character_id   uuid not null,
  campaign_id          uuid not null references public.campaigns(id) on delete cascade,
  choice_character_id  uuid null,
  updated_at           timestamptz not null default now(),
  primary key (party_id, voter_character_id),
  -- A vote ends with the voter's or the candidate's membership
  foreign key (party_id, voter_character_id) references public.campaign_party_members(party_id, character_id) on delete cascade,
  foreign key (party_id, choice_character_id) references public.campaign_party_members(party_id, character_id) on delete cascade
);

comment on table public.campaign_party_votes is
  'Leader votes: one per character of a party, null for "no leader". Written by public.cast_party_vote.';

create index idx_campaign_party_votes_campaign on public.campaign_party_votes (campaign_id);
create index idx_campaign_party_votes_choice on public.campaign_party_votes (party_id, choice_character_id);

alter table public.campaign_party_votes enable row level security;

create policy campaign_party_votes_select on public.campaign_party_votes
  for select to authenticated
  using (private.is_campaign_member(campaign_id));

grant select on public.campaign_party_votes to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Log events
-- ------------------------------------------------------------------------------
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
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed'
));

-- ------------------------------------------------------------------------------
-- 5. Counting
-- ------------------------------------------------------------------------------

/** Characters of a party that may vote and lead: accepted and not inactive */
create or replace function private.party_eligible(p_party_id uuid)
returns table (character_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.character_id
    from public.campaign_party_members m
   where m.party_id = p_party_id
     and m.status = 'active'
     and not exists (select 1 from public.campaign_inactive_characters i where i.character_id = m.character_id);
$$;

revoke all on function private.party_eligible(uuid) from public, anon, authenticated;

/**
 * Applies the votes of a party: elects a candidate with more than half of
 * the eligible characters, ends a leadership when more than half vote
 * against it, and drops a leader who left the party. An inactive leader
 * stays leader, so reactivating restores the party as it was.
 */
create or replace function private.recount_party_leader(p_party_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_settings public.campaign_party_settings;
  v_eligible integer;
  v_winner uuid;
  v_against integer;
begin
  select c.campaign_id into v_campaign from public.campaign_content c where c.id = p_party_id and c.kind = 'party';
  if v_campaign is null then
    return;
  end if;

  select * into v_settings from public.campaign_party_settings s where s.party_id = p_party_id for update;
  select count(*) into v_eligible from private.party_eligible(p_party_id);

  -- Votes count only from and for eligible characters
  select v.choice_character_id into v_winner
    from public.campaign_party_votes v
   where v.party_id = p_party_id
     and v.choice_character_id is not null
     and v.voter_character_id in (select e.character_id from private.party_eligible(p_party_id) e)
     and v.choice_character_id in (select e.character_id from private.party_eligible(p_party_id) e)
   group by v.choice_character_id
  having count(*) * 2 > v_eligible
   limit 1;

  if v_winner is not null then
    if v_settings.leader_character_id is distinct from v_winner then
      insert into public.campaign_party_settings as s (party_id, campaign_id, leader_character_id, leader_source, leader_since)
      values (p_party_id, v_campaign, v_winner, 'vote', now())
      on conflict (party_id) do update
        set leader_character_id = excluded.leader_character_id, leader_source = 'vote', leader_since = now(), updated_at = now();
      perform private.write_campaign_log(v_campaign, 'party', 'party.leader_elected', v_winner);
    end if;
    return;
  end if;

  if v_settings.leader_character_id is null then
    return;
  end if;

  select count(*) into v_against
    from public.campaign_party_votes v
   where v.party_id = p_party_id
     and v.choice_character_id is distinct from v_settings.leader_character_id
     and v.voter_character_id in (select e.character_id from private.party_eligible(p_party_id) e);

  -- Inactivity keeps a leadership (reactivating restores everything); leaving the party ends it
  if v_against * 2 > v_eligible
     or not exists (
       select 1 from public.campaign_party_members m
        where m.party_id = p_party_id and m.character_id = v_settings.leader_character_id and m.status = 'active'
     ) then
    update public.campaign_party_settings
       set leader_character_id = null, leader_source = null, leader_since = null, updated_at = now()
     where party_id = p_party_id;
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_removed', v_settings.leader_character_id);
  end if;
end;
$$;

revoke all on function private.recount_party_leader(uuid) from public, anon, authenticated;

-- Recount after votes and memberships change
create or replace function private.recount_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform private.recount_party_leader(old.party_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.party_id is distinct from old.party_id) then
    perform private.recount_party_leader(new.party_id);
  end if;
  return null;
end;
$$;

revoke all on function private.recount_after_change() from public, anon, authenticated;

create trigger recount_party_leader
  after insert or update or delete on public.campaign_party_votes
  for each row execute function private.recount_after_change();

create trigger recount_party_leader
  after insert or update of status or delete on public.campaign_party_members
  for each row execute function private.recount_after_change();

-- Recount every party of a character that became (in)active
create or replace function private.recount_after_inactive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character uuid := coalesce(new.character_id, old.character_id);
  v_party uuid;
begin
  for v_party in select m.party_id from public.campaign_party_members m where m.character_id = v_character loop
    perform private.recount_party_leader(v_party);
  end loop;
  return null;
end;
$$;

revoke all on function private.recount_after_inactive() from public, anon, authenticated;

create trigger recount_party_leader
  after insert or delete on public.campaign_inactive_characters
  for each row execute function private.recount_after_inactive();

-- A character that leaves its campaign is no longer inactive there
create or replace function private.drop_character_inactive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_inactive_characters i
   where i.character_id = new.id and i.campaign_id is distinct from new.campaign_id;
  return null;
end;
$$;

revoke all on function private.drop_character_inactive() from public, anon, authenticated;

create trigger drop_character_inactive
  after update of campaign_id on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id)
  execute function private.drop_character_inactive();

-- ------------------------------------------------------------------------------
-- 6. Functions for the client
-- ------------------------------------------------------------------------------

/** DM roles set a character of their campaign inactive or active again */
create or replace function public.set_character_inactive(p_character_id uuid, p_inactive boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select ch.campaign_id into v_campaign from public.characters ch where ch.id = p_character_id;
  if v_campaign is null or not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles of the campaign may do this' using errcode = '42501';
  end if;

  if p_inactive then
    insert into public.campaign_inactive_characters (character_id, campaign_id)
    values (p_character_id, v_campaign)
    on conflict (character_id) do nothing;
    if found then
      perform private.write_campaign_log(v_campaign, 'character', 'character.deactivated', p_character_id);
    end if;
  else
    delete from public.campaign_inactive_characters where character_id = p_character_id;
    if found then
      perform private.write_campaign_log(v_campaign, 'character', 'character.reactivated', p_character_id);
    end if;
  end if;
end;
$$;

revoke all on function public.set_character_inactive(uuid, boolean) from public, anon;
grant execute on function public.set_character_inactive(uuid, boolean) to authenticated;

/** DM roles set a party inactive or active again */
create or replace function public.set_party_inactive(p_party_id uuid, p_inactive boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_since timestamptz;
begin
  select c.campaign_id into v_campaign from public.campaign_content c where c.id = p_party_id and c.kind = 'party';
  if v_campaign is null or not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles of the campaign may do this' using errcode = '42501';
  end if;

  select s.inactive_since into v_since from public.campaign_party_settings s where s.party_id = p_party_id;
  if p_inactive = (v_since is not null) then
    return;
  end if;

  insert into public.campaign_party_settings as s (party_id, campaign_id, inactive_since)
  values (p_party_id, v_campaign, case when p_inactive then now() end)
  on conflict (party_id) do update
    set inactive_since = case when p_inactive then now() end, updated_at = now();
  perform private.write_campaign_log(v_campaign, 'party', case when p_inactive then 'party.deactivated' else 'party.reactivated' end);
end;
$$;

revoke all on function public.set_party_inactive(uuid, boolean) from public, anon;
grant execute on function public.set_party_inactive(uuid, boolean) to authenticated;

/**
 * DM roles appoint a leader (or none). The appointment resets the party's
 * votes; members can vote the leader out again afterwards.
 */
create or replace function public.appoint_party_leader(p_party_id uuid, p_character_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_previous uuid;
begin
  select c.campaign_id into v_campaign from public.campaign_content c where c.id = p_party_id and c.kind = 'party';
  if v_campaign is null or not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles of the campaign may do this' using errcode = '42501';
  end if;
  if p_character_id is not null and p_character_id not in (select e.character_id from private.party_eligible(p_party_id) e) then
    raise exception 'The leader must be an active member of the party' using errcode = '23514', detail = 'leader_not_eligible';
  end if;

  select s.leader_character_id into v_previous from public.campaign_party_settings s where s.party_id = p_party_id;
  delete from public.campaign_party_votes where party_id = p_party_id;

  insert into public.campaign_party_settings as s (party_id, campaign_id, leader_character_id, leader_source, leader_since)
  values (p_party_id, v_campaign, p_character_id, case when p_character_id is not null then 'dm' end, case when p_character_id is not null then now() end)
  on conflict (party_id) do update
    set leader_character_id = excluded.leader_character_id,
        leader_source = excluded.leader_source,
        leader_since = excluded.leader_since,
        updated_at = now();

  if p_character_id is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_appointed', p_character_id);
  elsif v_previous is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_removed', v_previous);
  end if;
end;
$$;

revoke all on function public.appoint_party_leader(uuid, uuid) from public, anon;
grant execute on function public.appoint_party_leader(uuid, uuid) to authenticated;

/**
 * The owner of a character votes in one of its parties: a candidate of the
 * same party, or null for "no leader". p_withdraw removes the vote.
 */
create or replace function public.cast_party_vote(p_party_id uuid, p_voter_character_id uuid, p_choice_character_id uuid default null, p_withdraw boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select m.campaign_id into v_campaign
    from public.campaign_party_members m
    join public.characters ch on ch.id = m.character_id
   where m.party_id = p_party_id and m.character_id = p_voter_character_id and ch.owner_id = (select auth.uid());
  if v_campaign is null then
    raise exception 'Only the owner of a party member may vote for it' using errcode = '42501';
  end if;
  if p_voter_character_id not in (select e.character_id from private.party_eligible(p_party_id) e) then
    raise exception 'The character may not vote in this party' using errcode = '23514', detail = 'voter_not_eligible';
  end if;
  if exists (select 1 from public.campaign_party_settings s where s.party_id = p_party_id and s.inactive_since is not null) then
    raise exception 'The party is inactive' using errcode = '23514', detail = 'party_inactive';
  end if;

  if p_withdraw then
    delete from public.campaign_party_votes where party_id = p_party_id and voter_character_id = p_voter_character_id;
    return;
  end if;

  if p_choice_character_id is not null and p_choice_character_id not in (select e.character_id from private.party_eligible(p_party_id) e) then
    raise exception 'The candidate must be an active member of the party' using errcode = '23514', detail = 'candidate_not_eligible';
  end if;

  insert into public.campaign_party_votes as v (party_id, voter_character_id, campaign_id, choice_character_id)
  values (p_party_id, p_voter_character_id, v_campaign, p_choice_character_id)
  on conflict (party_id, voter_character_id) do update
    set choice_character_id = excluded.choice_character_id, updated_at = now();
end;
$$;

revoke all on function public.cast_party_vote(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.cast_party_vote(uuid, uuid, uuid, boolean) to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Realtime
-- ------------------------------------------------------------------------------
create trigger broadcast_change
  after insert or update or delete on public.campaign_inactive_characters
  for each row execute function private.broadcast_change();

create trigger broadcast_change
  after insert or update or delete on public.campaign_party_settings
  for each row execute function private.broadcast_change();

create trigger broadcast_change
  after insert or update or delete on public.campaign_party_votes
  for each row execute function private.broadcast_change();

commit;
