-- ==============================================================================
-- Campaign dashboard: read state of "since your last visit"
-- (plan documentation/20261211_plan_campaign_dashboard_modules.md, section 2)
--
-- - read_at: "mark all as read". Everything up to it counts as read.
-- - read_log_ids: log entries marked read one by one after the window start;
--   ids at or before the window start are pruned on every visit.
-- - Presence: every campaign page calls mark_campaign_visit on load and every
--   few minutes, so seen_at is the last moment the member was online and the
--   window starts where they left, not at their last dashboard visit.
--
-- Only plaintext ids and timestamps; no content.
-- ==============================================================================

begin;

alter table public.campaign_member_visits
  add column read_at timestamptz null,
  add column read_log_ids uuid[] not null default '{}'
    constraint campaign_member_visits_read_log_ids_size check (cardinality(read_log_ids) <= 500);

comment on table public.campaign_member_visits is
  'When a member was last online in a campaign and what they marked read on the dashboard; written only by the security-definer functions below.';
comment on column public.campaign_member_visits.read_at is 'Everything in the log up to this time counts as read ("mark all as read").';
comment on column public.campaign_member_visits.read_log_ids is 'Log entries after the window start that the member marked read one by one.';

/** Start of the "since your last visit" window of a visit row */
create or replace function private.visit_window(p_row public.campaign_member_visits)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select greatest(p_row.previous_seen_at, p_row.read_at);
$$;

revoke all on function private.visit_window(public.campaign_member_visits) from public;

drop function if exists public.mark_campaign_visit(uuid);

/**
 * Records that the caller is online in the campaign (dashboard and every
 * other campaign page). A visit more than 30 minutes after the last moves
 * seen_at to previous_seen_at. Returns the start of the window (null on the
 * first visit) and the entries marked read after it.
 */
create function public.mark_campaign_visit(p_campaign_id uuid)
returns table(since timestamptz, read_log_ids uuid[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.campaign_member_visits;
  v_since timestamptz;
begin
  if v_user is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;

  insert into public.campaign_member_visits as v (campaign_id, user_id, seen_at, previous_seen_at)
  values (p_campaign_id, v_user, now(), null)
  on conflict (campaign_id, user_id) do update
    set previous_seen_at = case when v.seen_at < now() - interval '30 minutes' then v.seen_at else v.previous_seen_at end,
        seen_at = now()
  returning * into v_row;

  v_since := private.visit_window(v_row);

  -- Entries at or before the window start are read anyway
  if cardinality(v_row.read_log_ids) > 0 and v_since is not null then
    update public.campaign_member_visits v
    set read_log_ids = coalesce(array(
      select l.id from public.campaign_logs l
      where l.id = any(v.read_log_ids) and l.campaign_id = p_campaign_id and l.created_at > v_since
    ), '{}')
    where v.campaign_id = p_campaign_id and v.user_id = v_user
    returning * into v_row;
  end if;

  return query select v_since, v_row.read_log_ids;
end;
$$;

revoke all on function public.mark_campaign_visit(uuid) from public, anon;
grant execute on function public.mark_campaign_visit(uuid) to authenticated;

/**
 * Marks log entries of the campaign read for the caller, or with p_all
 * everything up to now. Only ids of the campaign's log count; the newest
 * 500 are kept.
 */
create or replace function public.mark_campaign_logs_read(p_campaign_id uuid, p_log_ids uuid[], p_all boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  if cardinality(coalesce(p_log_ids, '{}')) > 200 then
    raise exception 'Too many entries' using errcode = '22023';
  end if;

  insert into public.campaign_member_visits as v (campaign_id, user_id)
  values (p_campaign_id, v_user)
  on conflict (campaign_id, user_id) do nothing;

  if p_all then
    update public.campaign_member_visits
    set read_at = now(), read_log_ids = '{}'
    where campaign_id = p_campaign_id and user_id = v_user;
    return;
  end if;

  update public.campaign_member_visits v
  set read_log_ids = coalesce(array(
    select l.id from public.campaign_logs l
    where l.campaign_id = p_campaign_id and (l.id = any(v.read_log_ids) or l.id = any(p_log_ids))
    order by l.created_at desc
    limit 500
  ), '{}')
  where v.campaign_id = p_campaign_id and v.user_id = v_user;
end;
$$;

revoke all on function public.mark_campaign_logs_read(uuid, uuid[], boolean) from public, anon;
grant execute on function public.mark_campaign_logs_read(uuid, uuid[], boolean) to authenticated;

commit;
