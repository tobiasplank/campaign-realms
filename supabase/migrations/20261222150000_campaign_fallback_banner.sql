-- Plan 20261221_plan_next_stage/02_interface_polish.md, phase 1: the painted
-- banner of a campaign without a cover is stored. Until now every page worked
-- it out from the public id and the number of paintings, so a new painting in
-- the list would have changed the banner of campaigns that already have one.
-- The column names a painting (src/lib/art/catalog.mjs), nothing about the
-- campaign. An older release ignores it, and a campaign created by one gets
-- its banner from the default ([DB-11]).

-- -----------------------------------------------------------------------------
-- 1. The painting a new campaign gets. A later painting is added here; when one
--    is removed, the same migration gives its campaigns another.
-- -----------------------------------------------------------------------------
create function private.random_campaign_banner()
returns text
language sql
volatile
set search_path = ''
as $$
  select (array['banner-forest', 'banner-coast', 'banner-mountains', 'banner-city', 'banner-underdark', 'banner-desert', 'banner-ice'])[1 + floor(random() * 7)::integer];
$$;

revoke all on function private.random_campaign_banner() from public, anon;
grant execute on function private.random_campaign_banner() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. The column. Existing campaigns keep exactly the painting they show today:
--    the same hash as the old `fallbackBanner(public_id)` in src/lib/art
--    (hash = hash * 31 + character code, 32 bit unsigned, modulo 7).
-- -----------------------------------------------------------------------------
alter table public.campaigns
  add column fallback_banner text
  constraint campaigns_fallback_banner_valid check (fallback_banner ~ '^banner-[a-z]{1,40}$');

with recursive hashed(id, public_id, position, hash) as (
  select id, public_id, 0, 0::bigint from public.campaigns
  union all
  select id, public_id, position + 1, (hash * 31 + ascii(substr(public_id, position + 1, 1))) % 4294967296
  from hashed
  where position < length(public_id)
)
update public.campaigns c
set fallback_banner = (array['banner-forest', 'banner-coast', 'banner-mountains', 'banner-city', 'banner-underdark', 'banner-desert', 'banner-ice'])[1 + (h.hash % 7)::integer]
from hashed h
where h.id = c.id and h.position = length(h.public_id);

alter table public.campaigns
  alter column fallback_banner set default private.random_campaign_banner(),
  alter column fallback_banner set not null;

comment on column public.campaigns.fallback_banner is
  'Painted banner (art id) shown while the campaign has no cover; picked once at creation, never changed by itself.';

-- -----------------------------------------------------------------------------
-- 3. The invite shows the banner the member will see inside the campaign
-- -----------------------------------------------------------------------------
drop function if exists public.get_campaign_invite(text);

create function public.get_campaign_invite(p_code text)
returns table(
  campaign_title text,
  campaign_thumbnail_url text,
  role text,
  expires_at timestamp with time zone,
  already_member boolean,
  campaign_public_id text,
  campaign_thumbnail_crops jsonb,
  campaign_fallback_banner text
)
language sql
stable
security definer
set search_path = ''
as $function$
  with invite as (
    select
      i.*,
      c.title,
      c.thumbnail_url,
      c.thumbnail_crops,
      c.fallback_banner,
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
    case when is_member then public_id end,
    thumbnail_crops,
    fallback_banner
  from invite
  where is_member
     or (expires_at > now() and (max_uses is null or use_count < max_uses));
$function$;

revoke all on function public.get_campaign_invite(text) from public, anon;
grant execute on function public.get_campaign_invite(text) to authenticated, service_role;
