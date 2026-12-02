-- =============================================================================
-- Invite links: existing members always get through
--
-- A member who opens an invite link again (for example a used-up single-use
-- link or an expired one) is sent to the campaign instead of seeing an error.
-- Revoked or unknown codes still fail for everyone.
-- =============================================================================

create or replace function public.get_campaign_invite(p_code text)
returns table (
  campaign_title text,
  campaign_thumbnail_url text,
  role text,
  expires_at timestamptz,
  already_member boolean,
  campaign_public_id text
)
language sql
stable
security definer
set search_path = ''
as $$
  with invite as (
    select
      i.*,
      c.title,
      c.thumbnail_url,
      c.public_id,
      (c.owner_id = (select auth.uid()) or exists (
        select 1 from public.campaign_members m
        where m.campaign_id = c.id and m.user_id = (select auth.uid())
      )) as is_member
    from public.campaign_invites i
    join public.campaigns c on c.id = i.campaign_id
    where i.code = private.normalize_invite_code(p_code)
      and i.revoked_at is null
      and c.is_suspended = false
      and c.is_archived = false
  )
  select
    title,
    thumbnail_url,
    role,
    expires_at,
    is_member,
    -- Only members learn the campaign URL before joining.
    case when is_member then public_id end
  from invite
  where is_member
     or (expires_at > now() and (max_uses is null or use_count < max_uses));
$$;

create or replace function public.redeem_campaign_invite(p_code text)
returns text
language plpgsql
volatile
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

  -- Lock the invite so concurrent redemptions cannot exceed max_uses.
  select * into v_invite
  from public.campaign_invites
  where code = private.normalize_invite_code(p_code)
  for update;

  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  -- Lock the campaign row so concurrent joins cannot exceed max_seats.
  select * into v_campaign
  from public.campaigns
  where id = v_invite.campaign_id
  for update;

  if not found or v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;

  -- Already in the campaign: succeed without consuming a use, even if the
  -- invite has expired or is used up in the meantime.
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

  if v_member_count >= v_campaign.max_seats then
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

-- create or replace keeps existing grants; restated for clarity.
revoke all on function public.get_campaign_invite(text) from public, anon;
revoke all on function public.redeem_campaign_invite(text) from public, anon;
grant execute on function public.get_campaign_invite(text) to authenticated;
grant execute on function public.redeem_campaign_invite(text) to authenticated;
