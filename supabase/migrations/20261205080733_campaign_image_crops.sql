-- Phase F8: non-destructive crops of the campaign image. The uploaded image
-- stays as it is; each use (banner 21:9, card 16:9) stores a rectangle as
-- fractions of the original: {"banner": {"x":0.1,"y":0,"width":0.8,"height":0.6}}.
-- Missing uses show the image centered, as before.

create or replace function private.valid_image_crops(p_crops jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_crops) = 'object'
    and octet_length(p_crops::text) <= 1024
    and not exists (
      select 1
      from jsonb_each(p_crops) as e(use, crop)
      where e.use not in ('banner', 'card')
        or jsonb_typeof(e.crop) <> 'object'
        or (select count(*) from jsonb_object_keys(e.crop)) <> 4
        or jsonb_typeof(e.crop -> 'x') <> 'number'
        or jsonb_typeof(e.crop -> 'y') <> 'number'
        or jsonb_typeof(e.crop -> 'width') <> 'number'
        or jsonb_typeof(e.crop -> 'height') <> 'number'
        or (e.crop ->> 'x')::numeric < 0
        or (e.crop ->> 'y')::numeric < 0
        or (e.crop ->> 'width')::numeric <= 0
        or (e.crop ->> 'height')::numeric <= 0
        or (e.crop ->> 'x')::numeric + (e.crop ->> 'width')::numeric > 1.0001
        or (e.crop ->> 'y')::numeric + (e.crop ->> 'height')::numeric > 1.0001
    );
$$;

alter table public.campaigns
  add column thumbnail_crops jsonb not null default '{}'::jsonb
  constraint campaigns_thumbnail_crops_valid check (private.valid_image_crops(thumbnail_crops));

comment on column public.campaigns.thumbnail_crops is
  'Crops of thumbnail_url per use (banner, card) as fractions of the original image (phase F8).';

-- The invite page shows the card crop
drop function if exists public.get_campaign_invite(text);

create function public.get_campaign_invite(p_code text)
returns table(
  campaign_title text,
  campaign_thumbnail_url text,
  role text,
  expires_at timestamp with time zone,
  already_member boolean,
  campaign_public_id text,
  campaign_thumbnail_crops jsonb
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
    thumbnail_crops
  from invite
  where is_member
     or (expires_at > now() and (max_uses is null or use_count < max_uses));
$function$;

revoke all on function public.get_campaign_invite(text) from public, anon;
grant execute on function public.get_campaign_invite(text) to authenticated, service_role;
