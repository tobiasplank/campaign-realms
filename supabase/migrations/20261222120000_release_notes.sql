-- =============================================================================
-- Release notes written in the admin console (plan
-- documentation/20261221_plan_next_stage/01_versioning.md, phase 3)
--
-- The build brings proposals (src/data/releases/). A row holds what a platform
-- admin made of one, or a note of their own: the draft only admins see, and
-- the published text members read. Members never read the table: the server
-- hands out published notes for their role. Plaintext, no user content.
--
-- Read and written only by the server with the service role (/api/admin/releases
-- after the admin check, each write logged in admin_audit_logs).
-- =============================================================================

create table public.release_notes (
  -- `<YYYYMMDD>-<slug>`, the name of the proposal's file or made from the title
  id           text primary key check (id ~ '^\d{8}-[a-z0-9]+(-[a-z0-9]+)*$' and length(id) <= 80),
  draft        jsonb check (draft is null or (jsonb_typeof(draft) = 'object' and octet_length(draft::text) <= 16000)),
  published    jsonb check (published is null or (jsonb_typeof(published) = 'object' and octet_length(published::text) <= 16000)),
  published_at timestamptz,
  revision     integer not null default 1 check (revision >= 1),
  updated_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (draft is not null or published is not null),
  check ((published is null) = (published_at is null))
);

comment on table public.release_notes is
  'Release notes as platform admins wrote them (plan 01, phase 3): draft for admins, published for members.';

create trigger release_notes_updated_at
  before update on public.release_notes
  for each row execute function private.set_updated_at();

create index release_notes_updated_by_idx on public.release_notes (updated_by);

alter table public.release_notes enable row level security;
-- No policies: only the service role reads and writes
revoke all on public.release_notes from anon, authenticated;

-- Screenshots of the notes: private, read by signed-in users through the asset
-- proxy, written only by the admin route
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('release-images', 'release-images', false, 1048576, array['image/webp', 'image/jpeg'])
    on conflict (id) do update set
      public = false,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp', 'image/jpeg'];
  end if;
end $$;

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
    -- Profile pictures: public like the profile's name, for every signed-in user
    or p_bucket_id = 'user-avatars'
    -- Screenshots of the release notes: platform content for every signed-in user
    or p_bucket_id = 'release-images'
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
          -- A handed-over character's portrait: its new owner copies it while re-encrypting
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1 from public.characters c
                where c.owner_id = p_user_id and c.handover_from = m.subject_id
              ))
        )
    );
$$;
