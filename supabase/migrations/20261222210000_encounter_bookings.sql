-- Deleting past fights needs everyone's confirmation (plan
-- documentation/20261221_plan_next_stage/02_interface_polish.md, phase 3).
--
-- A player's browser books the last hit points of a fight by itself and needs
-- the fight's events for that. Until now a fight could go before that
-- happened (the clean-up after 12 hours).
--
-- - campaign_encounter_bookings: one row per fight and player character, made
--   when the character joins. The owner's browser writes the last event it
--   booked once the play state is stored; a DM role may hand the values over
--   instead (a play request, sealed for the owner, in the same transaction).
--   Ids and numbers only.
-- - campaign_encounters.tracks_bookings: the fight has rows for all its
--   characters. Fights from before this migration have none; nobody can tell
--   whether they were booked, so deleting them counts as forced. The clean-up
--   treats them as before, because no browser books an ended fight without a
--   row.
-- - delete_encounter removes a fight with its events and its report in one
--   step. It is the only way: the delete policy for DM roles goes (no release
--   used it).
-- - prune_encounter_reports leaves out fights with missing confirmations and
--   runs again when the last one arrives.
--
-- Additive for the release before: start_encounter keeps answering calls
-- without the new parameter.

begin;

-- ------------------------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------------------------
alter table public.campaign_encounters add column tracks_bookings boolean not null default false;

create table public.campaign_encounter_bookings (
  encounter_id   uuid not null references public.campaign_encounters(id) on delete cascade,
  character_id   uuid not null references public.characters(id) on delete cascade,
  campaign_id    uuid not null references public.campaigns(id) on delete cascade,
  -- The last event booked into the character's stored play state
  booked_seq     integer not null default 0 check (booked_seq >= 0),
  -- A DM role handed the values over; request_id is gone once the owner's browser applied them
  handed_over_at timestamptz null,
  request_id     uuid null references public.character_play_requests(id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (encounter_id, character_id)
);

comment on table public.campaign_encounter_bookings is
  'Which player characters took over the result of a fight; written only by start_encounter, register_encounter_characters, confirm_encounter_booking and hand_over_encounter_result.';

create index idx_campaign_encounter_bookings_character on public.campaign_encounter_bookings (character_id);
create index idx_campaign_encounter_bookings_campaign on public.campaign_encounter_bookings (campaign_id);
create index idx_campaign_encounter_bookings_request on public.campaign_encounter_bookings (request_id) where request_id is not null;

alter table public.campaign_encounter_bookings enable row level security;
revoke all on public.campaign_encounter_bookings from anon, authenticated;
grant select on public.campaign_encounter_bookings to authenticated;

create policy "Owners and DM roles read who took over a fight"
  on public.campaign_encounter_bookings
  for select
  to authenticated
  using (
    private.is_campaign_dm(campaign_id)
    or (private.is_campaign_member(campaign_id) and private.character_reader(character_id) = (select auth.uid()))
  );

create trigger broadcast_change
  after insert or update on public.campaign_encounter_bookings
  for each row execute function private.broadcast_change();

-- ------------------------------------------------------------------------------
-- 2. Who is missing
-- ------------------------------------------------------------------------------

/* Characters still in the campaign that neither took over the ended fight nor were handed its values */
create or replace function private.encounter_missing(p_encounter_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.character_id
    from public.campaign_encounter_bookings b
    join public.campaign_encounters e on e.id = b.encounter_id
    join public.characters ch on ch.id = b.character_id and ch.campaign_id = e.campaign_id and ch.kind = 'pc'
   where b.encounter_id = p_encounter_id
     and b.booked_seq < e.last_seq
     and b.handed_over_at is null
$$;
revoke all on function private.encounter_missing(uuid) from public, anon, authenticated;

/* A character that left took nothing with it: coming back, it must not book an ended fight again */
create or replace function private.forget_encounter_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_encounter_bookings b
   using public.campaign_encounters e
   where b.character_id = new.id
     and e.id = b.encounter_id
     and e.status = 'ended';
  if old.campaign_id is not null then
    perform private.prune_encounter_reports(old.campaign_id);
  end if;
  return null;
end;
$$;
revoke all on function private.forget_encounter_bookings() from public, anon, authenticated;

create trigger forget_encounter_bookings
  after update of campaign_id on public.characters
  for each row
  when (old.campaign_id is distinct from new.campaign_id)
  execute function private.forget_encounter_bookings();

-- ------------------------------------------------------------------------------
-- 3. Characters join
-- ------------------------------------------------------------------------------
create or replace function private.add_encounter_characters(p_encounter_id uuid, p_campaign_id uuid, p_character_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.campaign_encounter_bookings (encounter_id, character_id, campaign_id)
  select p_encounter_id, ch.id, p_campaign_id
    from public.characters ch
   where ch.id = any(p_character_ids) and ch.campaign_id = p_campaign_id and ch.kind = 'pc'
  on conflict (encounter_id, character_id) do nothing
$$;
revoke all on function private.add_encounter_characters(uuid, uuid, uuid[]) from public, anon, authenticated;

-- A DM role starts an encounter with its player characters; returns its id
drop function public.start_encounter(uuid);
create function public.start_encounter(p_campaign_id uuid, p_character_ids uuid[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_campaign_dm(p_campaign_id) then
    raise exception 'Only DM roles of the campaign may do this' using errcode = '42501';
  end if;
  if not private.campaign_module_on(p_campaign_id, 'encounters') then
    raise exception 'The encounters module is off' using errcode = '42501', detail = 'module_off';
  end if;
  if exists (select 1 from public.campaign_encounters e where e.campaign_id = p_campaign_id and e.status = 'running') then
    raise exception 'An encounter is already running' using errcode = '23505', detail = 'encounter_running';
  end if;
  -- Without a list (a page of the release before) nobody knows who fights
  insert into public.campaign_encounters (campaign_id, started_by, tracks_bookings)
  values (p_campaign_id, (select auth.uid()), p_character_ids is not null)
  returning id into v_id;
  perform private.add_encounter_characters(v_id, p_campaign_id, p_character_ids);
  return v_id;
end;
$$;
revoke all on function public.start_encounter(uuid, uuid[]) from public, anon;
grant execute on function public.start_encounter(uuid, uuid[]) to authenticated;

-- A DM role adds player characters to the running encounter, before their join event
create or replace function public.register_encounter_characters(p_encounter_id uuid, p_character_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status = 'running' for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles add characters to a running encounter' using errcode = '42501';
  end if;
  perform private.add_encounter_characters(p_encounter_id, v_campaign, p_character_ids);
end;
$$;
revoke all on function public.register_encounter_characters(uuid, uuid[]) from public, anon;
grant execute on function public.register_encounter_characters(uuid, uuid[]) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. The owner confirms, or a DM role hands over
-- ------------------------------------------------------------------------------

/* The owner's browser stored a play state that contains the fight up to p_seq */
create or replace function public.confirm_encounter_booking(p_encounter_id uuid, p_character_id uuid, p_seq integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_last integer;
begin
  select e.campaign_id, e.last_seq into v_campaign, v_last from public.campaign_encounters e where e.id = p_encounter_id and e.status = 'ended' for update;
  if v_campaign is null or not exists (
    select 1 from public.characters ch
     where ch.id = p_character_id and ch.campaign_id = v_campaign and ch.kind = 'pc' and ch.owner_id = (select auth.uid())
  ) or not private.is_campaign_member(v_campaign) then
    raise exception 'Only the owner confirms an ended fight' using errcode = '42501';
  end if;
  if p_seq is null or p_seq < 0 or p_seq > v_last then
    raise exception 'Not an event of this fight' using errcode = '22023';
  end if;
  update public.campaign_encounter_bookings b
     set booked_seq = p_seq
   where b.encounter_id = p_encounter_id and b.character_id = p_character_id and b.booked_seq < p_seq;
  if found then
    -- The last missing confirmation: the clean-up skipped this fight until now
    perform private.prune_encounter_reports(v_campaign);
  end if;
end;
$$;
revoke all on function public.confirm_encounter_booking(uuid, uuid, integer) from public, anon;
grant execute on function public.confirm_encounter_booking(uuid, uuid, integer) to authenticated;

/*
 * A DM role hands a missing character the values after the fight: the sealed
 * play request and the mark go in one step, so the owner's browser never
 * applies the values and books the fight on top.
 */
create or replace function public.hand_over_encounter_result(
  p_encounter_id uuid,
  p_character_id uuid,
  p_request_id uuid,
  p_key_version integer,
  p_iv bytea,
  p_ciphertext bytea
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status = 'ended' for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles hand over the result of an ended fight' using errcode = '42501';
  end if;
  if not exists (select 1 from private.encounter_missing(p_encounter_id) m where m = p_character_id) then
    raise exception 'The character took over the result already' using errcode = '40001', detail = 'encounter_confirmed';
  end if;
  if not exists (
    select 1 from public.characters ch
     where ch.id = p_character_id and ch.status = 'complete' and ch.key_version = p_key_version
  ) then
    raise exception 'key_version_conflict' using errcode = '40001', detail = 'key_version_conflict';
  end if;
  insert into public.character_play_requests (id, campaign_id, character_id, sender_id, kind, key_version, iv, ciphertext)
  values (p_request_id, v_campaign, p_character_id, (select auth.uid()), 'change', p_key_version, p_iv, p_ciphertext);
  update public.campaign_encounter_bookings b
     set handed_over_at = now(), request_id = p_request_id
   where b.encounter_id = p_encounter_id and b.character_id = p_character_id;
  perform private.prune_encounter_reports(v_campaign);
end;
$$;
revoke all on function public.hand_over_encounter_result(uuid, uuid, uuid, integer, bytea, bytea) from public, anon;
grant execute on function public.hand_over_encounter_result(uuid, uuid, uuid, integer, bytea, bytea) to authenticated;

/* DM roles: the ended fights somebody hasn't taken over yet */
create or replace function public.unconfirmed_encounters(p_campaign_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
    from public.campaign_encounters e
   where e.campaign_id = p_campaign_id
     and e.status = 'ended'
     and private.is_campaign_dm(p_campaign_id)
     and exists (select 1 from private.encounter_missing(e.id))
$$;
revoke all on function public.unconfirmed_encounters(uuid) from public, anon;
grant execute on function public.unconfirmed_encounters(uuid) to authenticated;

/* The caller's own characters that still have to take over an ended fight */
create or replace function public.unbooked_encounters(p_campaign_id uuid)
returns table (encounter_id uuid, character_id uuid, started_at timestamptz, ended_at timestamptz, last_seq integer)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, b.character_id, e.started_at, e.ended_at, e.last_seq
    from public.campaign_encounter_bookings b
    join public.campaign_encounters e on e.id = b.encounter_id and e.status = 'ended'
    join public.characters ch on ch.id = b.character_id and ch.campaign_id = e.campaign_id and ch.kind = 'pc'
   where b.campaign_id = p_campaign_id
     and ch.owner_id = (select auth.uid())
     and private.is_campaign_member(p_campaign_id)
     and b.booked_seq < e.last_seq
     and b.handed_over_at is null
   order by e.ended_at
$$;
revoke all on function public.unbooked_encounters(uuid) from public, anon;
grant execute on function public.unbooked_encounters(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Deleting
-- ------------------------------------------------------------------------------
drop policy "DM roles delete ended encounters" on public.campaign_encounters;
revoke delete on public.campaign_encounters from authenticated, anon;

/* Removes an ended fight with its events and its report; p_force: also while confirmations are missing */
create or replace function public.delete_encounter(p_encounter_id uuid, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_status text;
  v_tracks boolean;
begin
  select e.campaign_id, e.status, e.tracks_bookings into v_campaign, v_status, v_tracks
    from public.campaign_encounters e where e.id = p_encounter_id for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles delete a fight' using errcode = '42501';
  end if;
  if v_status <> 'ended' then
    raise exception 'Only ended fights can be deleted' using errcode = '40001', detail = 'encounter_not_ended';
  end if;
  if p_force is not true and (not v_tracks or exists (select 1 from private.encounter_missing(p_encounter_id))) then
    raise exception 'Not everyone took over the result' using errcode = '40001', detail = 'encounter_unconfirmed';
  end if;
  delete from public.campaign_content c where c.id = p_encounter_id and c.campaign_id = v_campaign and c.kind = 'encounter_report';
  delete from public.campaign_encounters e where e.id = p_encounter_id;
end;
$$;
revoke all on function public.delete_encounter(uuid, boolean) from public, anon;
grant execute on function public.delete_encounter(uuid, boolean) to authenticated;

-- ------------------------------------------------------------------------------
-- 6. The clean-up waits for confirmations
-- ------------------------------------------------------------------------------
create or replace function private.prune_encounter_reports(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_setting jsonb;
  v_keep integer;
begin
  select c.module_settings -> 'encounters' -> 'history' into v_setting
    from public.campaigns c
   where c.id = p_campaign_id;
  if v_setting is null or jsonb_typeof(v_setting) <> 'number' then
    return;
  end if;
  v_keep := greatest(0, least(1000, (v_setting #>> '{}')::numeric::integer));

  delete from public.campaign_content c
   where c.campaign_id = p_campaign_id
     and c.kind = 'encounter_report'
     and not exists (select 1 from private.encounter_missing(c.id))
     and c.id not in (
       select r.id from public.campaign_content r
        where r.campaign_id = p_campaign_id
          and r.kind = 'encounter_report'
        order by r.created_at desc, r.id desc
        limit v_keep
     );

  delete from public.campaign_encounters e
   where e.campaign_id = p_campaign_id
     and e.status = 'ended'
     and e.ended_at < now() - interval '12 hours'
     and not exists (select 1 from private.encounter_missing(e.id))
     and e.id not in (
       select k.id from public.campaign_encounters k
        where k.campaign_id = p_campaign_id
          and k.status = 'ended'
        order by k.ended_at desc, k.id desc
        limit v_keep
     );
  -- A report whose fight is gone can't be opened any more
  delete from public.campaign_content c
   where c.campaign_id = p_campaign_id
     and c.kind = 'encounter_report'
     and not exists (select 1 from public.campaign_encounters e where e.id = c.id);
end;
$$;

commit;
