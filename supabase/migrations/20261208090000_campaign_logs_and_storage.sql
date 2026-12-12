-- ==============================================================================
-- Campaign logs, retention and storage per module
-- (documentation/20261208_plan_campaign_logs_and_storage.md, phase L1)
--
-- 1. Retention: chat & rolls and logs each keep 1 to 365 days, the last
--    1 to 10 sessions or everything ('unlimited'); both count toward the
--    campaign's storage quota.
-- 2. campaign_logs: a fixed log of every campaign (not a module). Rows are
--    written by triggers only, so no client can skip them; they hold ids,
--    category, severity and an event code in plaintext. The actor's client
--    may add encrypted details once (public.enrich_campaign_log) and set
--    the severity, never below the event's floor.
-- 3. Notifications: every DM role chooses the severity from which a log
--    entry notifies them (campaign_members.log_notify_level). Unread
--    notifications merge per campaign and severity.
-- 4. Storage: chat & rolls are charged to the campaign (bytes, no rows; the
--    caps of 20 000 rows per table bound the rows). When the quota is full,
--    the oldest rows of the same table make room. A breakdown per module
--    for the settings page.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Retention settings
-- ------------------------------------------------------------------------------
alter table public.campaigns
  drop constraint campaigns_message_retention_days_check,
  drop constraint campaigns_message_retention_mode_check,
  add constraint campaigns_message_retention_days_check check (message_retention_days between 1 and 365),
  add constraint campaigns_message_retention_mode_check check (message_retention_mode in ('days', 'sessions', 'unlimited')),
  add column log_retention_mode text not null default 'days'
    check (log_retention_mode in ('days', 'sessions', 'unlimited')),
  add column log_retention_days smallint not null default 90
    check (log_retention_days between 1 and 365),
  add column log_retention_sessions smallint not null default 10
    check (log_retention_sessions between 1 and 10);

-- Oldest creation time of a message a campaign keeps; -infinity keeps all
create or replace function private.message_retention_cutoff(p_campaign_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case c.message_retention_mode
    when 'unlimited' then '-infinity'::timestamptz
    when 'days' then now() - make_interval(days => c.message_retention_days)
    else coalesce((
      select s.started_at from public.campaign_sessions s
      where s.campaign_id = c.id
      order by s.started_at desc
      offset c.message_retention_sessions - 1
      limit 1
    ), '-infinity'::timestamptz)
  end
  from public.campaigns c
  where c.id = p_campaign_id;
$$;

revoke all on function private.message_retention_cutoff(uuid) from public;

create or replace function private.log_retention_cutoff(p_campaign_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case c.log_retention_mode
    when 'unlimited' then '-infinity'::timestamptz
    when 'days' then now() - make_interval(days => c.log_retention_days)
    else coalesce((
      select s.started_at from public.campaign_sessions s
      where s.campaign_id = c.id
      order by s.started_at desc
      offset c.log_retention_sessions - 1
      limit 1
    ), '-infinity'::timestamptz)
  end
  from public.campaigns c
  where c.id = p_campaign_id;
$$;

revoke all on function private.log_retention_cutoff(uuid) from public;

-- ------------------------------------------------------------------------------
-- 2. Log table
-- ------------------------------------------------------------------------------
create table public.campaign_logs (
  id                 uuid primary key default private.uuid_v7(),
  campaign_id        uuid not null references public.campaigns(id) on delete cascade,
  -- Who did it; null for the platform or a deleted account
  actor_id           uuid null references public.profiles(id) on delete set null,
  -- The member an entry is about (joined, role changed, left)
  subject_user_id    uuid null references public.profiles(id) on delete set null,
  character_id       uuid null references public.characters(id) on delete set null,
  category           text not null check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party')),
  severity           text not null check (severity in ('error', 'warning', 'info')),
  event              text not null check (event in (
    'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
    'approval.granted',
    'proposal.sent', 'proposal.answered',
    'advancement.requested',
    'member.joined', 'member.role_changed', 'member.left',
    'party.requested', 'party.accepted', 'party.left'
  )),
  -- Details encrypted with the campaign key; all three or none
  key_version        integer null check (key_version > 0),
  iv                 text null check (octet_length(iv) <= 64),
  -- 4 KiB of ciphertext as base64
  encrypted_details  text null check (octet_length(encrypted_details) <= 5464),
  created_at         timestamptz not null default now(),
  check ((iv is null) = (encrypted_details is null) and (iv is null) = (key_version is null))
);

comment on table public.campaign_logs is
  'Campaign log (plan 20261208): written by triggers; ids, category, severity and event code in plaintext, details encrypted with the campaign key.';

create index idx_campaign_logs_campaign_created on public.campaign_logs (campaign_id, created_at desc, id desc);
create index idx_campaign_logs_campaign_severity on public.campaign_logs (campaign_id, severity, created_at desc);
create index idx_campaign_logs_campaign_category on public.campaign_logs (campaign_id, category, created_at desc);
create index idx_campaign_logs_actor on public.campaign_logs (actor_id) where actor_id is not null;
create index idx_campaign_logs_subject_user on public.campaign_logs (subject_user_id) where subject_user_id is not null;
create index idx_campaign_logs_character on public.campaign_logs (character_id) where character_id is not null;

alter table public.campaign_logs enable row level security;

-- DM roles read everything; other members what they did, what is about them or their characters
create policy "Members read their campaign log entries"
  on public.campaign_logs
  for select
  to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      private.is_campaign_member(campaign_id)
      and (
        actor_id = (select auth.uid())
        or subject_user_id = (select auth.uid())
        or exists (select 1 from public.characters c where c.id = character_id and c.owner_id = (select auth.uid()))
      )
    )
  );

-- Severity order: info < warning < error
create or replace function private.log_severity_rank(p_severity text)
returns integer
language sql
immutable
set search_path = ''
as $$ select case p_severity when 'error' then 3 when 'warning' then 2 when 'info' then 1 else 0 end $$;

revoke all on function private.log_severity_rank(text) from public;

-- The lowest severity an event can have
create or replace function private.log_severity_floor(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('character.sheet_changed', 'character.submitted', 'advancement.requested') then 'warning'
    else 'info'
  end
$$;

revoke all on function private.log_severity_floor(text) from public;

/*
 * Writes a log entry. Saves of the same event by the same actor for the
 * same character and member within two minutes merge into one entry: its
 * time moves on, its details and severity start over (the actor's client
 * enriches it again).
 */
create or replace function private.write_campaign_log(
  p_campaign_id uuid,
  p_category text,
  p_event text,
  p_character_id uuid default null,
  p_subject_user_id uuid default null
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
    and l.created_at > now() - interval '2 minutes'
  order by l.created_at desc
  limit 1
  for update;

  if v_id is not null then
    update public.campaign_logs
       set created_at = now(), severity = v_floor, key_version = null, iv = null, encrypted_details = null
     where id = v_id;
  else
    insert into public.campaign_logs (campaign_id, actor_id, subject_user_id, character_id, category, severity, event)
    values (p_campaign_id, v_actor, p_subject_user_id, p_character_id, p_category, v_floor, p_event);
  end if;
end;
$$;

revoke all on function private.write_campaign_log(uuid, text, text, uuid, uuid) from public;

-- ------------------------------------------------------------------------------
-- 3. Sources of log entries
-- ------------------------------------------------------------------------------

-- Saved sections of a complete campaign character; re-encryption (rekey,
-- reshare) changes the key version and isn't a change; the play state isn't logged
create or replace function private.log_character_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  if new.section not in ('sheet', 'story', 'card') then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.key_version <> old.key_version then
    return null;
  end if;
  select c.campaign_id into v_campaign
  from public.characters c
  where c.id = new.character_id and c.status = 'complete' and c.campaign_id is not null;
  if v_campaign is null then
    return null;
  end if;
  perform private.write_campaign_log(
    v_campaign, 'character',
    case new.section when 'sheet' then 'character.sheet_changed' when 'story' then 'character.story_changed' else 'character.card_changed' end,
    new.character_id
  );
  return null;
end;
$$;

revoke all on function private.log_character_section() from public;

create trigger log_character_section
  after insert or update on public.character_sections
  for each row execute function private.log_character_section();

-- A complete character arrives in or leaves a campaign
create or replace function private.log_character_campaign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id and old.status = 'complete' then
    perform private.write_campaign_log(old.campaign_id, 'character', 'character.left', new.id);
  end if;
  if new.status = 'complete' and new.campaign_id is not null
     and (tg_op = 'INSERT' or old.status <> 'complete' or old.campaign_id is distinct from new.campaign_id) then
    perform private.write_campaign_log(new.campaign_id, 'character', 'character.submitted', new.id);
  end if;
  return null;
end;
$$;

revoke all on function private.log_character_campaign() from public;

create trigger log_character_campaign
  after insert or update of status, campaign_id on public.characters
  for each row execute function private.log_character_campaign();

create or replace function private.log_character_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.write_campaign_log(new.campaign_id, 'approval', 'approval.granted', new.character_id);
  return null;
end;
$$;

revoke all on function private.log_character_approval() from public;

create trigger log_character_approval
  after insert on public.character_approvals
  for each row execute function private.log_character_approval();

create or replace function private.log_character_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status <> 'sent') then
    perform private.write_campaign_log(new.campaign_id, 'proposal', 'proposal.sent', new.character_id);
  elsif new.status = 'answered' and tg_op = 'UPDATE' and old.status <> 'answered' then
    perform private.write_campaign_log(new.campaign_id, 'proposal', 'proposal.answered', new.character_id);
  end if;
  return null;
end;
$$;

revoke all on function private.log_character_proposal() from public;

create trigger log_character_proposal
  after insert or update of status on public.character_proposals
  for each row execute function private.log_character_proposal();

create or replace function private.log_advancement_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.message_type = 'advancement' then
    perform private.write_campaign_log(new.campaign_id, 'advancement', 'advancement.requested');
  end if;
  return null;
end;
$$;

revoke all on function private.log_advancement_request() from public;

create trigger log_advancement_request
  after insert on public.campaign_messages
  for each row execute function private.log_advancement_request();

create or replace function private.log_campaign_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_campaign_log(new.campaign_id, 'membership', 'member.joined', null, new.user_id);
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      perform private.write_campaign_log(new.campaign_id, 'membership', 'member.role_changed', null, new.user_id);
    end if;
  else
    perform private.write_campaign_log(old.campaign_id, 'membership', 'member.left', null, old.user_id);
  end if;
  return null;
end;
$$;

revoke all on function private.log_campaign_member() from public;

create trigger log_campaign_member
  after insert or update of role or delete on public.campaign_members
  for each row execute function private.log_campaign_member();

create or replace function private.log_party_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.write_campaign_log(old.campaign_id, 'party', 'party.left', old.character_id);
  elsif new.status = 'requested' and tg_op = 'INSERT' then
    perform private.write_campaign_log(new.campaign_id, 'party', 'party.requested', new.character_id);
  elsif new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    perform private.write_campaign_log(new.campaign_id, 'party', 'party.accepted', new.character_id);
  end if;
  return null;
end;
$$;

revoke all on function private.log_party_member() from public;

create trigger log_party_member
  after insert or update of status or delete on public.campaign_party_members
  for each row execute function private.log_party_member();

-- ------------------------------------------------------------------------------
-- 4. Enrichment by the actor's client
-- ------------------------------------------------------------------------------
create or replace function public.enrich_campaign_log(
  p_log_id uuid,
  p_severity text,
  p_key_version integer,
  p_iv text,
  p_details text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_log public.campaign_logs;
begin
  select l.* into v_log from public.campaign_logs l where l.id = p_log_id for update;
  if not found or v_log.actor_id is distinct from (select auth.uid()) then
    raise exception 'Only the actor enriches a log entry' using errcode = '42501';
  end if;
  if v_log.encrypted_details is not null then
    raise exception 'The log entry already has details' using errcode = '22023', detail = 'log_enriched';
  end if;
  if v_log.created_at < now() - interval '10 minutes' then
    raise exception 'The log entry is too old to enrich' using errcode = '22023', detail = 'log_expired';
  end if;
  if private.log_severity_rank(p_severity) < private.log_severity_rank(private.log_severity_floor(v_log.event)) then
    raise exception 'Severity below the event floor' using errcode = '22023', detail = 'log_severity';
  end if;
  if p_key_version is distinct from (select c.campaign_key_version from public.campaigns c where c.id = v_log.campaign_id) then
    raise exception 'key_version_conflict' using errcode = '40001', detail = 'key_version_conflict';
  end if;
  update public.campaign_logs
     set severity = p_severity, key_version = p_key_version, iv = p_iv, encrypted_details = p_details
   where id = p_log_id;
end;
$$;

revoke all on function public.enrich_campaign_log(uuid, text, integer, text, text) from public, anon;
grant execute on function public.enrich_campaign_log(uuid, text, integer, text, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Notifications from log entries
-- ------------------------------------------------------------------------------
alter table public.campaign_members
  add column log_notify_level text not null default 'error'
    check (log_notify_level in ('error', 'warning', 'info', 'none'));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('member_joined', 'character_submitted', 'character_approved', 'party_requested',
                  'party_accepted', 'proposal_received', 'proposal_answered',
                  'xp_awarded', 'level_granted', 'character_leveled', 'advancement_requested',
                  'campaign_log'));

-- Each member sets their own threshold (only DM roles receive log notifications)
create or replace function public.set_log_notify_level(p_campaign_id uuid, p_level text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_level not in ('error', 'warning', 'info', 'none') then
    raise exception 'Unknown notification level' using errcode = '22023';
  end if;
  update public.campaign_members
     set log_notify_level = p_level
   where campaign_id = p_campaign_id and user_id = (select auth.uid());
  if not found then
    raise exception 'Not a member of the campaign' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.set_log_notify_level(uuid, text) from public, anon;
grant execute on function public.set_log_notify_level(uuid, text) to authenticated;

create or replace function private.notify_campaign_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_users uuid[];
begin
  if tg_op = 'UPDATE' and new.severity = old.severity and new.created_at = old.created_at then
    return null;
  end if;
  select coalesce(array_agg(m.user_id), '{}') into v_users
  from public.campaign_members m
  where m.campaign_id = new.campaign_id
    and m.role in ('owner', 'co_owner', 'dm')
    and m.log_notify_level <> 'none'
    and private.log_severity_rank(new.severity) >= private.log_severity_rank(m.log_notify_level)
    and m.user_id is distinct from new.actor_id;
  if cardinality(v_users) > 0 then
    perform private.notify(v_users, 'campaign_log', new.campaign_id, null, 'log:' || new.campaign_id::text || ':' || new.severity);
  end if;
  return null;
end;
$$;

revoke all on function private.notify_campaign_log() from public;

create trigger notify_campaign_log
  after insert or update of severity, created_at on public.campaign_logs
  for each row execute function private.notify_campaign_log();

-- Live updates: the change signal only, never row data; purges don't signal
create trigger broadcast_change
  after insert or update on public.campaign_logs
  for each row execute function private.broadcast_change();

-- ------------------------------------------------------------------------------
-- 6. Storage: bytes of chat & rolls and logs count toward the campaign quota
-- ------------------------------------------------------------------------------

-- Bytes of a message or log row, as charged
create or replace function private.module_row_bytes(p_table text, p_row jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select private.row_overhead_bytes() + case p_table
    when 'campaign_messages' then coalesce(octet_length(p_row ->> 'encrypted_content'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0)
    else coalesce(octet_length(p_row ->> 'event'), 0) + coalesce(octet_length(p_row ->> 'iv'), 0) + coalesce(octet_length(p_row ->> 'encrypted_details'), 0)
  end
$$;

revoke all on function private.module_row_bytes(text, jsonb) from public;

-- Charges bytes, not rows: the caps of 20 000 rows per table bound those
create or replace function private.charge_module_bytes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new bigint := case when tg_op = 'DELETE' then 0 else private.module_row_bytes(tg_table_name, to_jsonb(new)) end;
  v_old bigint := case when tg_op = 'INSERT' then 0 else private.module_row_bytes(tg_table_name, to_jsonb(old)) end;
begin
  perform private.charge_storage('campaign', coalesce(new.campaign_id, old.campaign_id), v_new - v_old, 0, 0);
  return null;
end;
$$;

revoke all on function private.charge_module_bytes() from public;

/*
 * Before a message or log entry is stored: when the campaign's text quota
 * can't take it, the oldest rows of the same table go first (at most 500),
 * so a full quota never stops the game. If that isn't enough, charging
 * fails with quota_exceeded as before.
 */
create or replace function private.make_room_for_module_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_needed bigint := private.module_row_bytes(tg_table_name, to_jsonb(new));
  v_limit bigint := (private.current_plan_limits()).campaign_text_bytes;
  v_deficit bigint;
begin
  select coalesce(max(u.text_bytes), 0) + v_needed - v_limit into v_deficit
  from public.storage_usage u
  where u.subject_type = 'campaign' and u.subject_id = new.campaign_id;
  if v_deficit <= 0 then
    return new;
  end if;
  -- The oldest rows whose bytes together cover the deficit
  if tg_table_name = 'campaign_messages' then
    delete from public.campaign_messages m
    where m.id in (
      select k.id from (
        select x.id, sum(private.module_row_bytes('campaign_messages', to_jsonb(x))) over (order by x.created_at, x.id) as total,
               private.module_row_bytes('campaign_messages', to_jsonb(x)) as bytes
        from (select * from public.campaign_messages y where y.campaign_id = new.campaign_id order by y.created_at, y.id limit 500) x
      ) k
      where k.total - k.bytes < v_deficit
    );
  else
    delete from public.campaign_logs l
    where l.id in (
      select k.id from (
        select x.id, sum(private.module_row_bytes('campaign_logs', to_jsonb(x))) over (order by x.created_at, x.id) as total,
               private.module_row_bytes('campaign_logs', to_jsonb(x)) as bytes
        from (select * from public.campaign_logs y where y.campaign_id = new.campaign_id order by y.created_at, y.id limit 500) x
      ) k
      where k.total - k.bytes < v_deficit
    );
  end if;
  return new;
end;
$$;

revoke all on function private.make_room_for_module_row() from public;

create trigger make_room_for_module_row
  before insert on public.campaign_messages
  for each row execute function private.make_room_for_module_row();

create trigger charge_module_bytes
  after insert or update or delete on public.campaign_messages
  for each row execute function private.charge_module_bytes();

create trigger make_room_for_module_row
  before insert on public.campaign_logs
  for each row execute function private.make_room_for_module_row();

create trigger charge_module_bytes
  after insert or update or delete on public.campaign_logs
  for each row execute function private.charge_module_bytes();

-- Existing messages are charged once, without checking the limit
set local campaign_realms.skip_quota_check = 'on';
select private.charge_storage('campaign', m.campaign_id, sum(private.module_row_bytes('campaign_messages', to_jsonb(m)))::bigint, 0, 0)
from public.campaign_messages m
group by m.campaign_id;
set local campaign_realms.skip_quota_check = 'off';

-- At most 20 000 log entries per campaign: the oldest go first
create or replace function private.cap_campaign_logs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_logs l
  where l.id in (
    select x.id from public.campaign_logs x
    where x.campaign_id = new.campaign_id
    order by x.created_at desc, x.id desc
    offset 20000
  );
  return null;
end;
$$;

revoke all on function private.cap_campaign_logs() from public;

create trigger cap_campaign_logs
  after insert on public.campaign_logs
  for each row execute function private.cap_campaign_logs();

-- Bytes and rows per module of a campaign; the rest of the quota is 'other'
create or replace function public.campaign_storage_breakdown(p_campaign_id uuid)
returns table (module text, text_bytes bigint, row_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of the campaign' using errcode = '42501';
  end if;
  return query
    select 'chat'::text, coalesce(sum(private.module_row_bytes('campaign_messages', to_jsonb(m))), 0)::bigint, count(*)
    from public.campaign_messages m where m.campaign_id = p_campaign_id
    union all
    select 'logs'::text, coalesce(sum(private.module_row_bytes('campaign_logs', to_jsonb(l))), 0)::bigint, count(*)
    from public.campaign_logs l where l.campaign_id = p_campaign_id
    union all
    select 'content'::text,
      (select coalesce(sum(private.row_overhead_bytes() + octet_length(c.iv) + octet_length(c.ciphertext) + octet_length(c.signature)), 0) from public.campaign_content c where c.campaign_id = p_campaign_id)::bigint
      + (select coalesce(sum(private.row_overhead_bytes() + octet_length(r.iv) + octet_length(r.ciphertext) + octet_length(r.signature)), 0) from public.campaign_content_revisions r where r.campaign_id = p_campaign_id)::bigint
      + (select coalesce(sum(private.row_overhead_bytes() + octet_length(g.wrapped_key)), 0) from public.campaign_content_key_grants g where g.campaign_id = p_campaign_id)::bigint,
      (select count(*) from public.campaign_content c where c.campaign_id = p_campaign_id)
      + (select count(*) from public.campaign_content_revisions r where r.campaign_id = p_campaign_id);
end;
$$;

revoke all on function public.campaign_storage_breakdown(uuid) from public, anon;
grant execute on function public.campaign_storage_breakdown(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 7. Purge job: messages and logs past their retention; sessions are kept
--    while a retention by sessions may need them (the last ten)
-- ------------------------------------------------------------------------------
create or replace function private.purge_expired_messages(p_batch integer default 5000, p_max_batches integer default 20)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
  v_total integer := 0;
begin
  for i in 1..p_max_batches loop
    delete from public.campaign_messages m
    where m.id in (
      select x.id
      from public.campaigns c
      cross join lateral (select private.message_retention_cutoff(c.id) as cutoff) r
      join public.campaign_messages x on x.campaign_id = c.id and x.created_at < r.cutoff
      limit p_batch
    );
    get diagnostics v_deleted = row_count;
    v_total := v_total + v_deleted;
    exit when v_deleted < p_batch;
  end loop;

  for i in 1..p_max_batches loop
    delete from public.campaign_logs l
    where l.id in (
      select x.id
      from public.campaigns c
      cross join lateral (select private.log_retention_cutoff(c.id) as cutoff) r
      join public.campaign_logs x on x.campaign_id = c.id and x.created_at < r.cutoff
      limit p_batch
    );
    get diagnostics v_deleted = row_count;
    v_total := v_total + v_deleted;
    exit when v_deleted < p_batch;
  end loop;

  delete from public.campaign_sessions s
  where s.ended_at is not null
    and s.ended_at < now() - interval '30 days'
    and s.id not in (
      select k.id from (
        select x.id, row_number() over (partition by x.campaign_id order by x.started_at desc) as n
        from public.campaign_sessions x
      ) k
      where k.n <= 10
    );

  return v_total;
end;
$$;

revoke all on function private.purge_expired_messages(integer, integer) from public;

commit;
