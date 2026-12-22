-- Past sessions (plan 20261222_plan_assistant_gaps.md, step 6):
-- - DM roles add sessions that were played before the campaign used the app,
--   as ended sessions with their real date. Everything else about sessions
--   stays: the database sets the times of a session that is started, and an
--   ended one never changes. `started_at = ended_at` means that only the day
--   is known.
-- - Sessions stay for good. The hourly job deleted the ones older than 30
--   days beyond the last ten, and with them the place of their reports in the
--   journal. A row holds two times and no content.
-- - A retention "the last n sessions" for chat and log counts only sessions
--   that ran in the app: one added later must never delete messages.

alter table public.campaign_sessions
  add column backfilled boolean not null default false;

comment on column public.campaign_sessions.backfilled is
  'Added afterwards through backfill_campaign_session; doesn''t count for the retention of chat and log.';

create or replace function private.protect_campaign_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.backfilled then
      -- Only backfill_campaign_session (security definer) adds past sessions; it checked rights and times
      if current_user in ('authenticated', 'anon') then
        raise exception 'Past sessions are added through backfill_campaign_session' using errcode = '42501';
      end if;
      return new;
    end if;
    new.started_at := now();
    new.ended_at := null;
    if new.planned_end_at is not null and new.planned_end_at <= now() then
      raise exception 'The planned end lies in the past' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.campaign_id <> old.campaign_id or new.started_at <> old.started_at or new.backfilled <> old.backfilled or old.ended_at is not null then
    raise exception 'Play sessions can only be ended' using errcode = '42501';
  end if;

  if new.ended_at is not null then
    new.ended_at := now();
    new.planned_end_at := old.planned_end_at;
  elsif new.planned_end_at is distinct from old.planned_end_at
        and new.planned_end_at is not null and new.planned_end_at <= now() then
    raise exception 'The planned end lies in the past' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Stores an ended session with past times; returns its id
create or replace function public.backfill_campaign_session(p_campaign_id uuid, p_started_at timestamptz, p_ended_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'dm']) then
    raise exception 'Only DM roles add past sessions' using errcode = '42501';
  end if;
  if p_started_at is null or p_ended_at is null
     or p_started_at < timestamptz '1974-01-01 00:00:00+00'
     or p_ended_at < p_started_at
     or p_ended_at > p_started_at + interval '24 hours'
     or p_ended_at > now() then
    raise exception 'Not the times of a past session' using errcode = '23514', detail = 'session_times';
  end if;

  -- Two calls at once must not both pass the checks below
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('backfill_session:' || p_campaign_id::text, 0));

  if exists (
    select 1 from public.campaign_sessions s
    where s.campaign_id = p_campaign_id
      and s.started_at <= p_ended_at
      and coalesce(s.ended_at, 'infinity'::timestamptz) >= p_started_at
  ) then
    raise exception 'Another session was played at this time' using errcode = '23505', detail = 'session_overlap';
  end if;
  if (select count(*) from public.campaign_sessions s where s.campaign_id = p_campaign_id and s.backfilled) >= 500 then
    raise exception 'Too many past sessions' using errcode = '23514', detail = 'session_limit';
  end if;

  insert into public.campaign_sessions (campaign_id, started_at, ended_at, backfilled)
  values (p_campaign_id, p_started_at, p_ended_at, true)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.backfill_campaign_session(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.backfill_campaign_session(uuid, timestamptz, timestamptz) to authenticated;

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
      where s.campaign_id = c.id and not s.backfilled
      order by s.started_at desc
      offset c.message_retention_sessions - 1
      limit 1
    ), '-infinity'::timestamptz)
  end
  from public.campaigns c
  where c.id = p_campaign_id;
$$;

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
      where s.campaign_id = c.id and not s.backfilled
      order by s.started_at desc
      offset c.log_retention_sessions - 1
      limit 1
    ), '-infinity'::timestamptz)
  end
  from public.campaigns c
  where c.id = p_campaign_id;
$$;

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

  return v_total;
end;
$$;
