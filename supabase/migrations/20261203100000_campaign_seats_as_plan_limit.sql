-- ==============================================================================
-- Migration: 20261203100000_campaign_seats_as_plan_limit.sql
--   Seats per campaign become a platform limit (plan_limits.max_campaign_seats,
--   editable in the admin panel) instead of a per-campaign column. The owner
--   takes a seat.
--   The limit is enforced by a trigger on campaign_members, so it holds for
--   every way a member is added: invite redemption and direct inserts by
--   owner or co-owner (which previously skipped the check).
--   Lowering the limit removes nobody; full campaigns only accept no one new.
-- ==============================================================================

begin;

alter table public.plan_limits
  add column max_campaign_seats integer not null default 6 check (max_campaign_seats between 2 and 100);

-- Every new member row, whoever inserts it
create or replace function private.enforce_campaign_seats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- Lock the campaign, so concurrent joins can't exceed the limit together.
  perform 1 from public.campaigns c where c.id = new.campaign_id for update;

  select count(*) into v_count
  from public.campaign_members m
  where m.campaign_id = new.campaign_id;

  if v_count >= (private.current_plan_limits()).max_campaign_seats then
    raise exception 'invite_campaign_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_campaign_seats() from public;

create trigger enforce_campaign_seats
  before insert on public.campaign_members
  for each row
  execute function private.enforce_campaign_seats();

-- Invite redemption: same check as before, now against the platform limit
create or replace function public.redeem_campaign_invite(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_invite public.campaign_invites%rowtype;
  v_campaign public.campaigns%rowtype;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'invite_unauthenticated' using errcode = '28000';
  end if;

  select * into v_invite
  from public.campaign_invites
  where code = private.normalize_invite_code(p_code)
  for update;

  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  select * into v_campaign
  from public.campaigns
  where id = v_invite.campaign_id
  for update;

  if not found or v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  if v_campaign.owner_id = v_user_id or exists (
    select 1 from public.campaign_members
    where campaign_id = v_campaign.id and user_id = v_user_id
  ) then
    return v_campaign.public_id;
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'invite_used_up' using errcode = 'P0001';
  end if;

  select count(*) into v_member_count
  from public.campaign_members
  where campaign_id = v_campaign.id;

  if v_member_count >= (private.current_plan_limits()).max_campaign_seats then
    raise exception 'invite_campaign_full' using errcode = 'P0001';
  end if;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign.id, v_user_id, v_invite.role);

  update public.campaign_invites
  set use_count = use_count + 1
  where id = v_invite.id;

  return v_campaign.public_id;
end;
$$;

-- Platform columns without max_seats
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
    if new.is_suspended or new.suspension_reason is not null then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

alter table public.campaigns drop column max_seats;

commit;
