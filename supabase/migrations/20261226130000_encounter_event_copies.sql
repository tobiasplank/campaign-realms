-- ==============================================================================
-- Copies of fight events for members who joined after a key change
--
-- When somebody leaves during a fight the campaign gets a new key. Events from
-- before stay under the old one, which newcomers never receive, so they saw
-- the fight only in part. The browser of a DM role therefore stores a copy of
-- each older event under the current key. The events themselves stay as they
-- are, and whoever holds the old key goes on reading them.
--
--   1. A table of its own. Number, author, time and scope are not in the copy:
--      readers take them from the event.
--   2. copy_encounter_events is the only way in; old_encounter_events names
--      what still lacks a copy.
--   3. Copies count towards the campaign's storage, but only while a reserve
--      stays free: a full storage refuses new events, and copies must never
--      be what stops a running fight.
--
-- Additive: the release before neither reads nor writes any of it.
-- ==============================================================================

begin;

-- 1. Table ---------------------------------------------------------------------------
create table public.campaign_encounter_event_copies (
  id           uuid primary key default private.uuid_v7(),
  event_id     uuid not null references public.campaign_encounter_events(id) on delete cascade,
  encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  key_version  integer not null check (key_version > 0),
  -- Who made the copy, not who wrote the event
  author_id    uuid null references public.profiles(id) on delete set null,
  iv           text null check (octet_length(iv) <= 64),
  -- As large as an event may be
  ciphertext   text null check (octet_length(ciphertext) <= 10924),
  created_at   timestamptz not null default now(),
  -- Without content: "this event can't be opened", so nobody waits for a copy
  check ((iv is null) = (ciphertext is null)),
  unique (event_id, key_version, author_id)
);
comment on table public.campaign_encounter_event_copies is
  'Encounter events sealed again under a newer key for members who lack the older one. Never changed; written only by copy_encounter_events. Number, author, time and scope come from the event.';

create index idx_campaign_encounter_event_copies_encounter on public.campaign_encounter_event_copies (encounter_id);
create index idx_campaign_encounter_event_copies_campaign on public.campaign_encounter_event_copies (campaign_id, created_at desc);
create index idx_campaign_encounter_event_copies_author on public.campaign_encounter_event_copies (author_id) where author_id is not null;

alter table public.campaign_encounter_event_copies enable row level security;
revoke all on public.campaign_encounter_event_copies from anon, authenticated;
grant select on public.campaign_encounter_event_copies to authenticated;

-- Whoever may read the event may read its copies (the events' own policy decides about the scope)
create policy "Members read copies of the encounter events they may read"
  on public.campaign_encounter_event_copies
  for select
  to authenticated
  using (private.is_campaign_member(campaign_id) and exists (select 1 from public.campaign_encounter_events e where e.id = event_id));

-- 2. Storage ---------------------------------------------------------------------------
create or replace function private.module_row_bytes(p_table text, p_row jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select private.row_overhead_bytes() + case
    when p_table = 'campaign_messages' then coalesce(octet_length(p_row ->> 'encrypted_content'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0)
    when p_table in ('campaign_encounter_events', 'campaign_encounter_event_copies') then coalesce(octet_length(p_row ->> 'ciphertext'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0)
    else coalesce(octet_length(p_row ->> 'event'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0) + coalesce(octet_length(p_row ->> 'encrypted_details'), 0)
  end
$$;

create trigger charge_module_bytes
  after insert or delete on public.campaign_encounter_event_copies
  for each row execute function private.charge_module_bytes();

-- A twentieth of the campaign's text storage stays free for what the table plays
create function private.copies_reserve_bytes()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$ select (private.current_plan_limits()).campaign_text_bytes / 20 $$;
revoke all on function private.copies_reserve_bytes() from public, anon, authenticated;

-- 3. What lacks a copy -----------------------------------------------------------------
-- Fights somebody may still have to read: running, paused, or ended while a character hasn't taken over the result
create function private.encounter_needs_copies(p_encounter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_encounters e
     where e.id = p_encounter_id
       and (e.status in ('running', 'paused') or exists (select 1 from private.encounter_missing(e.id)))
  );
$$;
revoke all on function private.encounter_needs_copies(uuid) from public, anon, authenticated;

/*
 * DM roles: events under an older key that nobody has copied under the current
 * one, in order, after the given place. Those the caller marked as impossible
 * to open are left out.
 */
create function public.old_encounter_events(p_campaign_id uuid, p_after_encounter uuid default null, p_after_seq integer default 0, p_limit integer default 100)
returns table (encounter_id uuid, seq integer, scope text, key_version integer, current_version integer, iv text, ciphertext text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.encounter_id, x.seq, x.scope, x.key_version, v.version, x.iv, x.ciphertext
    from public.campaigns c
    join public.campaign_encounters e on e.campaign_id = c.id
    join public.campaign_encounter_events x on x.encounter_id = e.id
    cross join lateral (select case when x.scope = 'all' then c.campaign_key_version else c.dm_key_version end as version) v
   where c.id = p_campaign_id
     and private.is_campaign_dm(p_campaign_id)
     and private.encounter_needs_copies(e.id)
     and x.key_version < v.version
     and (p_after_encounter is null or (x.encounter_id, x.seq) > (p_after_encounter, p_after_seq))
     and not exists (
       select 1 from public.campaign_encounter_event_copies k
        where k.event_id = x.id and k.key_version = v.version
          and (k.ciphertext is not null or k.author_id = (select auth.uid()))
     )
   order by x.encounter_id, x.seq
   limit least(greatest(p_limit, 1), 200);
$$;
revoke all on function public.old_encounter_events(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.old_encounter_events(uuid, uuid, integer, integer) to authenticated;

-- 4. Storing copies ----------------------------------------------------------------------
/*
 * DM roles: copies of events of one fight and one scope under the current key,
 * as [{ seq, iv, ciphertext }]; iv and ciphertext null say "can't be opened".
 * All or nothing. The scope is the one the browser opened the events under: a
 * DM event must never end up under the key every member holds. Own copies that
 * are there already are skipped. Returns how many were stored.
 */
create function public.copy_encounter_events(p_encounter_id uuid, p_scope text, p_key_version integer, p_copies jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_expected integer;
  v_given integer;
  v_found integer;
  v_stored integer;
begin
  -- In the order of appending: the fight, then the campaign, then its storage
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id for update;
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles copy encounter events' using errcode = '42501';
  end if;
  if not private.encounter_needs_copies(p_encounter_id) then
    raise exception 'Nobody needs copies of this encounter' using errcode = '42501', detail = 'encounter_closed';
  end if;
  if p_scope is null or p_scope not in ('all', 'gm') then
    raise exception 'Unknown scope' using errcode = '22023';
  end if;
  if jsonb_typeof(p_copies) is distinct from 'array' or jsonb_array_length(p_copies) not between 1 and 200 then
    raise exception 'Between 1 and 200 copies' using errcode = '22023';
  end if;

  -- Held until the end, so the key can't change meanwhile
  select case when p_scope = 'all' then c.campaign_key_version else c.dm_key_version end into v_expected
    from public.campaigns c where c.id = v_campaign for share;
  if p_key_version is distinct from v_expected then
    raise exception 'key_version_conflict' using errcode = '40001', detail = 'key_version_conflict';
  end if;

  if (
    select count(*) from public.campaign_encounter_event_copies k
     where k.author_id = v_uid and k.campaign_id = v_campaign and k.created_at > now() - interval '1 minute'
  ) >= 6000 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_encounter_event_copies';
  end if;

  select count(*), count(distinct g.seq) filter (where x.id is not null)
    into v_given, v_found
    from jsonb_to_recordset(p_copies) as g(seq integer, iv text, ciphertext text)
    left join public.campaign_encounter_events x
      on x.encounter_id = p_encounter_id and x.seq = g.seq and x.scope = p_scope and x.key_version < p_key_version;
  if v_given <> v_found then
    raise exception 'Not older events of this scope' using errcode = '22023', detail = 'copy_mismatch';
  end if;

  insert into public.campaign_encounter_event_copies (event_id, encounter_id, campaign_id, key_version, author_id, iv, ciphertext)
    select x.id, p_encounter_id, v_campaign, p_key_version, v_uid, g.iv, g.ciphertext
      from jsonb_to_recordset(p_copies) as g(seq integer, iv text, ciphertext text)
      join public.campaign_encounter_events x on x.encounter_id = p_encounter_id and x.seq = g.seq
     order by g.seq
    on conflict (event_id, key_version, author_id) do nothing;
  get diagnostics v_stored = row_count;
  if v_stored = 0 then
    return 0;
  end if;

  -- Copies for the key before are of no use once the event has one for this key
  delete from public.campaign_encounter_event_copies k
   using public.campaign_encounter_events x
   where k.encounter_id = p_encounter_id and k.key_version < p_key_version
     and x.id = k.event_id and x.scope = p_scope
     and exists (
       select 1 from public.campaign_encounter_event_copies n
        where n.event_id = k.event_id and n.key_version = p_key_version and n.ciphertext is not null
     );

  -- Charging has locked the row, so nobody else counts in between
  if (select u.text_bytes from public.storage_usage u where u.subject_type = 'campaign' and u.subject_id = v_campaign)
     > (private.current_plan_limits()).campaign_text_bytes - private.copies_reserve_bytes() then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'campaign_text';
  end if;

  -- One signal for all of them; pages that wait for copies watch the events
  perform realtime.send(jsonb_build_object('table', 'campaign_encounter_events', 'op', 'INSERT', 'campaign', v_campaign), 'change', 'campaign:' || v_campaign::text, true);
  return v_stored;
end;
$$;
revoke all on function public.copy_encounter_events(uuid, text, integer, jsonb) from public, anon;
grant execute on function public.copy_encounter_events(uuid, text, integer, jsonb) to authenticated;

-- 5. Copies nobody needs any more ----------------------------------------------------------
-- With the next fight, not at the end: the end screen is still being read then
create function private.drop_settled_event_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_encounter_event_copies k
   where k.campaign_id = new.campaign_id
     and k.encounter_id in (
       select e.id from public.campaign_encounters e
        where e.campaign_id = new.campaign_id and not private.encounter_needs_copies(e.id)
     );
  return null;
end;
$$;
revoke all on function private.drop_settled_event_copies() from public, anon, authenticated;

create trigger drop_settled_event_copies
  after insert on public.campaign_encounters
  for each row execute function private.drop_settled_event_copies();

commit;
