-- Encounters (plan 20261211_plan_campaign_dashboard_modules.md section 5,
-- phase P5b).
--
-- - Prepared encounters are campaign content of kind 'encounter', always
--   DM-only ('gm').
-- - campaign_encounters: a running or ended encounter; at most one runs per
--   campaign. Started and ended by DM roles through RPCs.
-- - campaign_encounter_events: append-only events of an encounter, numbered
--   by the server (seq). Scope 'all' is encrypted with the campaign key and
--   read by every member, scope 'gm' with the DM key and read by DM roles
--   only. The state of an encounter is derived from its events in the
--   browser; the server sees author, scope, sizes and times only.
-- - The module flag campaigns.modules.encounters (default on) gates starting
--   encounters and appending events.
-- - Event bytes count toward the campaign's text quota. Events are never
--   evicted; an encounter takes at most 5000 events.

-- ------------------------------------------------------------------------------
-- 1. Prepared encounters
-- ------------------------------------------------------------------------------
alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter'
));

alter table public.campaign_content add constraint campaign_content_encounter_gm
  check (kind <> 'encounter' or visibility = 'gm');

-- ------------------------------------------------------------------------------
-- 2. Helpers
-- ------------------------------------------------------------------------------
create or replace function private.campaign_module_on(p_campaign_id uuid, p_module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (c.modules ->> p_module)::boolean from public.campaigns c where c.id = p_campaign_id), true)
$$;

revoke all on function private.campaign_module_on(uuid, text) from public;

create or replace function private.is_campaign_dm(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm'])
$$;

revoke all on function private.is_campaign_dm(uuid) from public;
grant execute on function private.is_campaign_dm(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Tables
-- ------------------------------------------------------------------------------
create table public.campaign_encounters (
  id          uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'ended')),
  -- Last event number handed out; at most 5000 events per encounter
  last_seq    integer not null default 0 check (last_seq between 0 and 5000),
  started_by  uuid null references public.profiles(id) on delete set null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz null,
  check ((status = 'ended') = (ended_at is not null))
);

comment on table public.campaign_encounters is
  'Running and ended encounters (phase P5); state lives in encrypted campaign_encounter_events.';

create unique index uq_campaign_encounters_running on public.campaign_encounters (campaign_id) where status = 'running';
create index idx_campaign_encounters_campaign_started on public.campaign_encounters (campaign_id, started_at desc);
create index idx_campaign_encounters_started_by on public.campaign_encounters (started_by) where started_by is not null;

create table public.campaign_encounter_events (
  id           uuid primary key default private.uuid_v7(),
  encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  seq          integer not null check (seq > 0),
  author_id    uuid null references public.profiles(id) on delete set null,
  scope        text not null check (scope in ('all', 'gm')),
  key_version  integer not null check (key_version > 0),
  iv           text not null check (octet_length(iv) <= 64),
  -- 8 KiB of ciphertext as base64
  ciphertext   text not null check (octet_length(ciphertext) <= 10924),
  created_at   timestamptz not null default now(),
  unique (encounter_id, seq)
);

comment on table public.campaign_encounter_events is
  'Append-only encounter events (phase P5): scope all under the campaign key, gm under the DM key.';

create index idx_campaign_encounter_events_campaign on public.campaign_encounter_events (campaign_id, created_at desc);
create index idx_campaign_encounter_events_author on public.campaign_encounter_events (author_id) where author_id is not null;

alter table public.campaign_encounters enable row level security;
alter table public.campaign_encounter_events enable row level security;

create policy "Members read the campaign's encounters"
  on public.campaign_encounters
  for select
  to authenticated
  using (private.is_campaign_member(campaign_id));

create policy "DM roles delete ended encounters"
  on public.campaign_encounters
  for delete
  to authenticated
  using (status = 'ended' and private.is_campaign_dm(campaign_id));

create policy "Members read encounter events of their scope"
  on public.campaign_encounter_events
  for select
  to authenticated
  using (private.is_campaign_member(campaign_id) and (scope = 'all' or private.is_campaign_dm(campaign_id)));

-- Writes go through the functions below only
revoke insert, update on public.campaign_encounters from authenticated, anon;
revoke insert, update, delete on public.campaign_encounter_events from authenticated, anon;

-- ------------------------------------------------------------------------------
-- 4. Realtime and quota
-- ------------------------------------------------------------------------------
create trigger broadcast_change
  after insert or update or delete on public.campaign_encounters
  for each row execute function private.broadcast_change();

create trigger broadcast_change
  after insert on public.campaign_encounter_events
  for each row execute function private.broadcast_change();

create or replace function private.module_row_bytes(p_table text, p_row jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select private.row_overhead_bytes() + case p_table
    when 'campaign_messages' then coalesce(octet_length(p_row ->> 'encrypted_content'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0)
    when 'campaign_encounter_events' then coalesce(octet_length(p_row ->> 'ciphertext'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0)
    else coalesce(octet_length(p_row ->> 'event'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0) + coalesce(octet_length(p_row ->> 'encrypted_details'), 0)
  end
$$;

create trigger charge_module_bytes
  after insert or delete on public.campaign_encounter_events
  for each row execute function private.charge_module_bytes();

-- ------------------------------------------------------------------------------
-- 5. Functions
-- ------------------------------------------------------------------------------

-- A DM role starts an encounter; returns its id
create or replace function public.start_encounter(p_campaign_id uuid)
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
  insert into public.campaign_encounters (campaign_id, started_by)
  values (p_campaign_id, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.start_encounter(uuid) from public, anon;
grant execute on function public.start_encounter(uuid) to authenticated;

-- A DM role ends the running encounter
create or replace function public.end_encounter(p_encounter_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status = 'running';
  if v_campaign is null or not private.is_campaign_dm(v_campaign) then
    raise exception 'Only DM roles end a running encounter' using errcode = '42501';
  end if;
  update public.campaign_encounters set status = 'ended', ended_at = now() where id = p_encounter_id;
end;
$$;

revoke all on function public.end_encounter(uuid) from public, anon;
grant execute on function public.end_encounter(uuid) to authenticated;

/*
 * Appends an event to the running encounter. Members write scope 'all'
 * under the current campaign key; DM roles may also write scope 'gm' under
 * the current DM key. Numbers are handed out in order under a row lock.
 * At most 60 events per member and minute.
 */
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
  v_seq integer;
  v_expected integer;
begin
  select e.campaign_id into v_campaign from public.campaign_encounters e where e.id = p_encounter_id and e.status = 'running' for update;
  if v_campaign is null or not private.is_campaign_member(v_campaign) then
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

revoke all on function public.append_encounter_event(uuid, text, integer, text, text) from public, anon;
grant execute on function public.append_encounter_event(uuid, text, integer, text, text) to authenticated;
