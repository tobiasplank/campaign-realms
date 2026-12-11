-- ==============================================================================
-- Campaign dashboard: "since your last visit"
-- (plan documentation/20261211_plan_campaign_dashboard_modules.md, section 2)
--
-- One row per member and campaign. A visit that starts more than 30 minutes
-- after the last one moves seen_at to previous_seen_at, so reloading the
-- dashboard during a session keeps the same "since your last visit" window.
-- Only plaintext timestamps; no content.
-- ==============================================================================

begin;

create table public.campaign_member_visits (
  campaign_id       uuid not null references public.campaigns(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  seen_at           timestamptz not null default now(),
  previous_seen_at  timestamptz null,
  primary key (campaign_id, user_id)
);

comment on table public.campaign_member_visits is
  'When a member last opened the campaign dashboard; written only by public.mark_campaign_visit.';

create index idx_campaign_member_visits_user on public.campaign_member_visits (user_id);

alter table public.campaign_member_visits enable row level security;

create policy "Members read their own visits"
  on public.campaign_member_visits for select
  to authenticated
  using (user_id = (select auth.uid()));

-- No insert, update or delete policies: writes go through the function below.

/**
 * Records a dashboard visit of the caller and returns the start of the
 * "since your last visit" window (null on the first visit).
 */
create or replace function public.mark_campaign_visit(p_campaign_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.campaign_member_visits;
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

  return v_row.previous_seen_at;
end;
$$;

revoke all on function public.mark_campaign_visit(uuid) from public, anon;
grant execute on function public.mark_campaign_visit(uuid) to authenticated;

-- A member who leaves loses their visit row
create or replace function private.drop_member_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_member_visits where campaign_id = old.campaign_id and user_id = old.user_id;
  return old;
end;
$$;

revoke all on function private.drop_member_visit() from public;

create trigger trg_campaign_members_drop_visit
  after delete on public.campaign_members
  for each row execute function private.drop_member_visit();

commit;
