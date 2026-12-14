-- =============================================================================
-- SRD overlay and SRD images (plan 20261214_plan_content_images_and_srd_editing.md,
-- phase I1)
--
-- Platform admins change SRD entries without touching the seeded rows: an
-- override holds the changed name, description and mechanics and an image.
-- Reads merge it on the server; seeds keep upserting the original rows, so a
-- new seed never loses an admin change, and deleting the override restores
-- the original. Rows are plaintext, like the SRD tables they cover.
--
-- Writes go only through /api/admin/srd (service role after the admin check,
-- each write logged in admin_audit_logs); signed-in users read.
-- =============================================================================

create table public.srd_overrides (
  id          uuid primary key default private.uuid_v7(),
  ruleset     text not null default 'srd-5.2.1',
  kind        text not null check (kind in (
                'class', 'subclass', 'species', 'background', 'feat',
                'spell', 'item', 'language', 'monster'
              )),
  slug        text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 100),
  name        jsonb check (name is null or private.is_localized_text(name)),
  description jsonb check (description is null or private.is_localized_text(description)),
  data        jsonb check (data is null or jsonb_typeof(data) = 'object'),
  image       jsonb check (image is null or jsonb_typeof(image) = 'object'),
  revision    integer not null default 1 check (revision >= 1),
  updated_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (ruleset, kind, slug),
  -- A row without any change is deleted instead
  check (name is not null or description is not null or data is not null or image is not null),
  -- Mechanics stay below the largest seeded entry by a wide margin
  check (octet_length(coalesce(data, '{}'::jsonb)::text) <= 200000),
  check (octet_length(coalesce(description, '{}'::jsonb)::text) <= 100000)
);

comment on table public.srd_overrides is
  'Admin changes above the seeded SRD rows (phase I1): merged on read, reset by deleting the row.';

create trigger srd_overrides_updated_at
  before update on public.srd_overrides
  for each row execute function private.set_updated_at();

alter table public.srd_overrides enable row level security;

create policy "Signed-in users read SRD overrides"
  on public.srd_overrides for select
  to authenticated
  using (true);

-- No insert, update or delete policies: only the service role writes
revoke insert, update, delete on public.srd_overrides from anon, authenticated;
grant select on public.srd_overrides to authenticated;

-- Admin audit log entries may target SRD entries
alter table public.admin_audit_logs drop constraint admin_audit_logs_target_type_check;
alter table public.admin_audit_logs add constraint admin_audit_logs_target_type_check
  check (target_type in ('user', 'campaign', 'system', 'srd'));

-- -----------------------------------------------------------------------------
-- Bucket for SRD images: private, read by signed-in users through the asset
-- proxy, written only by the service role (admin upload route)
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('srd-images', 'srd-images', false, 1048576, array['image/webp', 'image/jpeg'])
    on conflict (id) do update set
      public = false,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp', 'image/jpeg'];

    drop policy if exists "Authenticated users can view SRD images" on storage.objects;
    create policy "Authenticated users can view SRD images"
      on storage.objects for select
      to authenticated
      using (bucket_id = 'srd-images');
  end if;
end $$;

-- SRD images are platform content: every signed-in user reads them
create or replace function public.can_read_media(p_user_id uuid, p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- Thumbnails: any signed-in user, so invite previews show the cover.
    p_bucket_id = 'campaign-thumbnails'
    -- SRD images (phase I1): platform content for every signed-in user
    or p_bucket_id = 'srd-images'
    or exists (
      select 1 from public.media_objects m
      where m.bucket_id = p_bucket_id
        and m.object_path = p_object_path
        and (
          m.uploaded_by = p_user_id
          or (m.subject_type = 'user' and m.subject_id = p_user_id)
          or (m.subject_type = 'campaign'
              and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm', 'player', 'guest']))
          -- Encrypted portraits: readable by members of a campaign one of the
          -- uploader's characters plays in. The key is in the card section.
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1
                from public.characters c
                join public.campaign_members cm on cm.campaign_id = c.campaign_id
                where c.owner_id = m.subject_id
                  and cm.user_id = p_user_id
              ))
        )
    );
$$;
