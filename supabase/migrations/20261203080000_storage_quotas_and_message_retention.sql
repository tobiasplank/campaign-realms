-- ==============================================================================
-- Migration: 20261203080000_storage_quotas_and_message_retention.sql
-- Plan 006, phase 6 (sections 8.1 to 8.8)
--   1. plan_limits / storage_usage: per-user and per-campaign quotas. The
--      server measures what it stores (octet_length, object size); client
--      size claims are never trusted.
--   2. private.enforce_storage_quota(): shared trigger for every table that
--      stores ciphertext. It locks the usage row, so concurrent writes can't
--      exceed a limit together, and fails with quota_exceeded (HTTP 413).
--   3. media_objects: every stored file, reserved by the upload routes before
--      the upload. Direct uploads from the browser are no longer allowed.
--      A nightly pg_cron job reconciles reservations with storage.objects.
--   4. campaigns.storage_bytes_used is replaced by storage_usage; a user owns
--      at most plan_limits.max_owned_campaigns campaigns.
--   5. Message retention: at most 30 days, shorter per campaign (days or
--      sessions), campaign_sessions, hourly purge job, size and rate limits.
-- ==============================================================================

begin;

create extension if not exists pg_cron;

-- ------------------------------------------------------------------------------
-- 1. Limits and usage
-- ------------------------------------------------------------------------------
create table public.plan_limits (
  plan                    text primary key check (plan in ('free')),
  user_text_bytes         bigint not null check (user_text_bytes > 0),
  user_media_bytes        bigint not null check (user_media_bytes > 0),
  campaign_text_bytes     bigint not null check (campaign_text_bytes > 0),
  campaign_media_bytes    bigint not null check (campaign_media_bytes > 0),
  max_rows_per_subject    integer not null check (max_rows_per_subject > 0),
  max_revisions_per_item  integer not null check (max_revisions_per_item > 0),
  max_owned_campaigns     integer not null check (max_owned_campaigns > 0)
);

comment on table public.plan_limits is
  'Quota limits per plan. Only the free plan exists for now; triggers read the limits from here, never from code.';

insert into public.plan_limits values (
  'free',
  5 * 1024 * 1024,     -- 5 MB text per user
  25 * 1024 * 1024,    -- 25 MB media per user
  10 * 1024 * 1024,    -- 10 MB text per campaign
  100 * 1024 * 1024,   -- 100 MB media per campaign
  10000,               -- rows per user or campaign
  5,                   -- revisions per item
  3                    -- owned campaigns per user
);

alter table public.plan_limits enable row level security;

create policy "Signed-in users can read plan limits"
  on public.plan_limits
  for select
  to authenticated
  using (true);

create table public.storage_usage (
  subject_type  text not null check (subject_type in ('user', 'campaign')),
  subject_id    uuid not null,
  text_bytes    bigint not null default 0 check (text_bytes >= 0),
  media_bytes   bigint not null default 0 check (media_bytes >= 0),
  row_count     integer not null default 0 check (row_count >= 0),
  updated_at    timestamptz not null default now(),
  primary key (subject_type, subject_id)
);

comment on table public.storage_usage is
  'Bytes and rows charged to a user or a campaign. Written only by quota triggers and the reconcile job.';

alter table public.storage_usage enable row level security;

-- Read only: own user row, rows of campaigns the user is a member of.
create policy "Users read their own and their campaigns' usage"
  on public.storage_usage
  for select
  to authenticated
  using (
    (subject_type = 'user' and subject_id = (select auth.uid()))
    or (subject_type = 'campaign' and private.is_campaign_member(subject_id))
  );

-- Limits of the single plan (one place to change when plans arrive)
create or replace function private.current_plan_limits()
returns public.plan_limits
language sql
stable
security definer
set search_path = ''
as $$
  select l.* from public.plan_limits l where l.plan = 'free';
$$;

revoke all on function private.current_plan_limits() from public;

-- ------------------------------------------------------------------------------
-- 2. Charging
--    Growth is checked against the limit; shrinking is always allowed, so
--    nobody is locked out of deleting or reducing their data. The reconcile
--    job sets campaign_realms.skip_quota_check to count without checking.
-- ------------------------------------------------------------------------------
create or replace function private.charge_storage(
  p_subject_type text,
  p_subject_id uuid,
  p_text_delta bigint,
  p_media_delta bigint,
  p_row_delta integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usage public.storage_usage;
  v_limits public.plan_limits;
  v_text_limit bigint;
  v_media_limit bigint;
begin
  if p_subject_id is null or (p_text_delta = 0 and p_media_delta = 0 and p_row_delta = 0) then
    return;
  end if;

  if p_text_delta <= 0 and p_media_delta <= 0 and p_row_delta <= 0 then
    -- Shrinking: no row is created (e.g. while a campaign is deleted).
    update public.storage_usage u
    set text_bytes = greatest(0, u.text_bytes + p_text_delta),
        media_bytes = greatest(0, u.media_bytes + p_media_delta),
        row_count = greatest(0, u.row_count + p_row_delta),
        updated_at = now()
    where u.subject_type = p_subject_type
      and u.subject_id = p_subject_id;
    return;
  end if;

  insert into public.storage_usage (subject_type, subject_id)
  values (p_subject_type, p_subject_id)
  on conflict do nothing;

  -- Serializes concurrent writes of the same user or campaign.
  select u.* into v_usage
  from public.storage_usage u
  where u.subject_type = p_subject_type
    and u.subject_id = p_subject_id
  for update;

  v_usage.text_bytes := greatest(0, v_usage.text_bytes + p_text_delta);
  v_usage.media_bytes := greatest(0, v_usage.media_bytes + p_media_delta);
  v_usage.row_count := greatest(0, v_usage.row_count + p_row_delta);

  if coalesce(current_setting('campaign_realms.skip_quota_check', true), '') <> 'on' then
    v_limits := private.current_plan_limits();
    v_text_limit := case p_subject_type when 'user' then v_limits.user_text_bytes else v_limits.campaign_text_bytes end;
    v_media_limit := case p_subject_type when 'user' then v_limits.user_media_bytes else v_limits.campaign_media_bytes end;

    -- PT413: PostgREST answers with HTTP 413; detail names the quota.
    if p_text_delta > 0 and v_usage.text_bytes > v_text_limit then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = p_subject_type || '_text';
    end if;
    if p_media_delta > 0 and v_usage.media_bytes > v_media_limit then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = p_subject_type || '_media';
    end if;
    if p_row_delta > 0 and v_usage.row_count > v_limits.max_rows_per_subject then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = p_subject_type || '_rows';
    end if;
  end if;

  update public.storage_usage u
  set text_bytes = v_usage.text_bytes,
      media_bytes = v_usage.media_bytes,
      row_count = v_usage.row_count,
      updated_at = now()
  where u.subject_type = p_subject_type
    and u.subject_id = p_subject_id;
end;
$$;

revoke all on function private.charge_storage(text, uuid, bigint, bigint, integer) from public;

-- Fixed overhead per row, so millions of tiny rows aren't free
create or replace function private.row_overhead_bytes()
returns integer
language sql
immutable
set search_path = ''
as $$ select 256 $$;

-- Byte length of the listed text columns of a row
create or replace function private.row_text_bytes(p_row jsonb, p_columns text[])
returns bigint
language sql
immutable
set search_path = ''
as $$
  select coalesce(sum(octet_length(e.value)), 0)::bigint
  from jsonb_each_text(p_row) e
  where e.key = any (p_columns);
$$;

/*
 * Shared quota trigger for tables with ciphertext (AFTER INSERT OR UPDATE OR
 * DELETE, FOR EACH ROW). Arguments:
 *   TG_ARGV[0]  subject type: 'user' or 'campaign'
 *   TG_ARGV[1]  column holding the subject id (user_id, campaign_id, ...)
 *   TG_ARGV[2+] text columns whose bytes are charged
 * Example:
 *   create trigger enforce_storage_quota after insert or update or delete
 *     on public.x for each row execute function
 *     private.enforce_storage_quota('campaign', 'campaign_id', 'ciphertext', 'iv');
 */
create or replace function private.enforce_storage_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subject_type text := tg_argv[0];
  v_subject_column text := tg_argv[1];
  v_columns text[] := tg_argv[2:];
  v_new jsonb;
  v_old jsonb;
  v_new_subject uuid;
  v_old_subject uuid;
  v_new_bytes bigint := 0;
  v_old_bytes bigint := 0;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
    v_new_subject := (v_new ->> v_subject_column)::uuid;
    v_new_bytes := private.row_text_bytes(v_new, v_columns) + private.row_overhead_bytes();
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
    v_old_subject := (v_old ->> v_subject_column)::uuid;
    v_old_bytes := private.row_text_bytes(v_old, v_columns) + private.row_overhead_bytes();
  end if;

  if tg_op = 'INSERT' then
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes, 0, 1);
  elsif tg_op = 'DELETE' then
    perform private.charge_storage(v_subject_type, v_old_subject, -v_old_bytes, 0, -1);
  elsif v_new_subject is not distinct from v_old_subject then
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes - v_old_bytes, 0, 0);
  else
    -- Refund first, so moving a row never fails because of the old owner.
    perform private.charge_storage(v_subject_type, v_old_subject, -v_old_bytes, 0, -1);
    perform private.charge_storage(v_subject_type, v_new_subject, v_new_bytes, 0, 1);
  end if;

  return null;
end;
$$;

revoke all on function private.enforce_storage_quota() from public;

-- campaign_secrets stores ciphertext (until campaign_content replaces it in phase 10)
create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_secrets
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'title', 'encrypted_content', 'iv');

-- ------------------------------------------------------------------------------
-- 3. Media objects
-- ------------------------------------------------------------------------------
create table public.media_objects (
  id            uuid primary key default private.uuid_v7(),
  bucket_id     text not null check (bucket_id in ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure')),
  object_path   text not null check (char_length(object_path) between 1 and 300),
  subject_type  text not null check (subject_type in ('user', 'campaign')),
  subject_id    uuid not null,
  uploaded_by   uuid null references auth.users(id) on delete set null,
  byte_size     bigint not null check (byte_size > 0),
  status        text not null default 'reserved' check (status in ('reserved', 'stored')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (bucket_id, object_path)
);

comment on table public.media_objects is
  'Every stored file with its size and the user or campaign it is charged to. Written by upload routes (service role) and the reconcile job.';

create index idx_media_objects_subject on public.media_objects (subject_type, subject_id);
create index idx_media_objects_uploaded_by on public.media_objects (uploaded_by);

alter table public.media_objects enable row level security;

create policy "Users see media of their own and of their campaigns"
  on public.media_objects
  for select
  to authenticated
  using (
    uploaded_by = (select auth.uid())
    or (subject_type = 'user' and subject_id = (select auth.uid()))
    or (subject_type = 'campaign' and private.is_campaign_member(subject_id))
  );

create or replace function private.enforce_media_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size, 0);
  elsif tg_op = 'DELETE' then
    perform private.charge_storage(old.subject_type, old.subject_id, 0, -old.byte_size, 0);
  elsif new.subject_type = old.subject_type and new.subject_id = old.subject_id then
    perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size - old.byte_size, 0);
  else
    perform private.charge_storage(old.subject_type, old.subject_id, 0, -old.byte_size, 0);
    perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size, 0);
  end if;
  return null;
end;
$$;

revoke all on function private.enforce_media_quota() from public;

create trigger enforce_media_quota
  after insert or update of subject_type, subject_id, byte_size or delete on public.media_objects
  for each row
  execute function private.enforce_media_quota();

-- Upload routes: reserve before uploading. Campaign media needs a DM role.
create or replace function public.reserve_media(
  p_user_id uuid,
  p_bucket_id text,
  p_object_path text,
  p_byte_size bigint,
  p_campaign_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_object_path is null or split_part(p_object_path, '/', 1) <> p_user_id::text then
    raise exception 'Media paths start with the uploader''s id' using errcode = '22023';
  end if;
  if p_campaign_id is not null
     and not private.user_has_campaign_role(p_campaign_id, p_user_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only owner, co-owner and DM add campaign media' using errcode = '42501';
  end if;

  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size)
  values (
    p_bucket_id,
    p_object_path,
    case when p_campaign_id is null then 'user' else 'campaign' end,
    coalesce(p_campaign_id, p_user_id),
    p_user_id,
    p_byte_size
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- After a successful upload
create or replace function public.confirm_media(p_bucket_id text, p_object_path text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.media_objects m
  set status = 'stored', updated_at = now()
  where m.bucket_id = p_bucket_id and m.object_path = p_object_path;
$$;

-- After a failed upload or once the file is deleted
create or replace function public.release_media(p_bucket_id text, p_object_path text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.media_objects m
  where m.bucket_id = p_bucket_id and m.object_path = p_object_path;
$$;

/*
 * Moves a file the user uploaded to a campaign (thumbnail chosen while the
 * campaign was being created). Includes the preview variant `<stem>-thumb.*`.
 * Returns false when the file isn't the user's or isn't charged to the user
 * or this campaign.
 */
create or replace function public.assign_media_to_campaign(
  p_user_id uuid,
  p_bucket_id text,
  p_object_path text,
  p_campaign_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stem text := regexp_replace(p_object_path, '\.[a-z0-9]+$', '');
  v_main public.media_objects;
begin
  if not private.user_has_campaign_role(p_campaign_id, p_user_id, array['owner', 'co_owner', 'dm']) then
    return false;
  end if;

  select m.* into v_main
  from public.media_objects m
  where m.bucket_id = p_bucket_id and m.object_path = p_object_path;

  if v_main.id is null
     or not (
       (v_main.subject_type = 'campaign' and v_main.subject_id = p_campaign_id)
       or (v_main.subject_type = 'user' and v_main.subject_id = p_user_id)
     ) then
    return false;
  end if;

  update public.media_objects m
  set subject_type = 'campaign', subject_id = p_campaign_id, updated_at = now()
  where m.bucket_id = p_bucket_id
    and m.subject_type = 'user'
    and m.subject_id = p_user_id
    and (m.object_path = p_object_path or m.object_path like v_stem || '-thumb.%');
  return true;
end;
$$;

-- Who may read a file through the asset proxy (and the storage policies)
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
    or exists (
      select 1 from public.media_objects m
      where m.bucket_id = p_bucket_id
        and m.object_path = p_object_path
        and (
          m.uploaded_by = p_user_id
          or (m.subject_type = 'user' and m.subject_id = p_user_id)
          or (m.subject_type = 'campaign'
              and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm', 'player', 'guest']))
        )
    );
$$;

-- Who may delete a file: uploader, owning user, or a DM role of the owning campaign
create or replace function public.can_delete_media(p_user_id uuid, p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.media_objects m
    where m.bucket_id = p_bucket_id
      and m.object_path = p_object_path
      and (
        m.uploaded_by = p_user_id
        or (m.subject_type = 'user' and m.subject_id = p_user_id)
        or (m.subject_type = 'campaign'
            and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm']))
      )
  );
$$;

revoke all on function public.reserve_media(uuid, text, text, bigint, uuid) from public, anon, authenticated;
revoke all on function public.confirm_media(text, text) from public, anon, authenticated;
revoke all on function public.release_media(text, text) from public, anon, authenticated;
revoke all on function public.assign_media_to_campaign(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.can_read_media(uuid, text, text) from public, anon, authenticated;
revoke all on function public.can_delete_media(uuid, text, text) from public, anon, authenticated;
grant execute on function public.reserve_media(uuid, text, text, bigint, uuid) to service_role;
grant execute on function public.confirm_media(text, text) to service_role;
grant execute on function public.release_media(text, text) to service_role;
grant execute on function public.assign_media_to_campaign(uuid, text, text, uuid) to service_role;
grant execute on function public.can_read_media(uuid, text, text) to service_role;
grant execute on function public.can_delete_media(uuid, text, text) to service_role;

-- Storage policy helper (current user)
create or replace function private.can_read_own_media(p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_read_media((select auth.uid()), p_bucket_id, p_object_path);
$$;

revoke all on function private.can_read_own_media(text, text) from public;
grant execute on function private.can_read_own_media(text, text) to authenticated;

/*
 * Storage policies: uploads, changes and deletions only through the API
 * (service role), which reserves and releases quota. Reading follows
 * can_read_media.
 */
drop policy if exists "Authenticated users can upload campaign thumbnails" on storage.objects;
drop policy if exists "Authenticated users can upload character avatars" on storage.objects;
drop policy if exists "Authenticated users can upload secure assets" on storage.objects;
drop policy if exists "Users can update their uploaded thumbnails" on storage.objects;
drop policy if exists "Users can update their character avatars" on storage.objects;
drop policy if exists "Users can update their secure assets" on storage.objects;
drop policy if exists "Users can delete their uploaded thumbnails" on storage.objects;
drop policy if exists "Users can delete their character avatars" on storage.objects;
drop policy if exists "Users can delete their secure assets" on storage.objects;
drop policy if exists "Authenticated users can view character avatars" on storage.objects;
drop policy if exists "Authenticated read access for secure assets" on storage.objects;

create policy "Members read character avatars and secure assets"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id in ('character-avatars', 'campaign-assets-secure')
    and private.can_read_own_media(bucket_id, name)
  );

-- Encrypted portraits are opaque bytes (plan section 8.5)
update storage.buckets
set allowed_mime_types = array['image/webp', 'image/jpeg', 'application/octet-stream']
where id = 'character-avatars';

-- Existing files: charge them to the campaign that uses them as thumbnail,
-- otherwise to the uploader (first folder of the path).
select set_config('campaign_realms.skip_quota_check', 'on', true);

insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size, status, created_at)
select
  o.bucket_id,
  o.name,
  case when c.id is null then 'user' else 'campaign' end,
  coalesce(c.id, (storage.foldername(o.name))[1]::uuid),
  (storage.foldername(o.name))[1]::uuid,
  greatest(coalesce((o.metadata ->> 'size')::bigint, 1), 1),
  'stored',
  o.created_at
from storage.objects o
join auth.users u on u.id::text = (storage.foldername(o.name))[1]
left join lateral (
  select c.id from public.campaigns c
  where c.thumbnail_url is not null
    and (
      c.thumbnail_url = '/api/assets/' || o.bucket_id || '/' || o.name
      or replace(c.thumbnail_url, '.', '-thumb.') = '/api/assets/' || o.bucket_id || '/' || o.name
    )
  limit 1
) c on true
where o.bucket_id in ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure')
on conflict (bucket_id, object_path) do nothing;

select set_config('campaign_realms.skip_quota_check', 'off', true);

/*
 * Nightly reconcile: sizes from storage.objects win, stale reservations go,
 * files without a row are charged to their uploader (never rejected).
 */
create or replace function private.reconcile_media()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('campaign_realms.skip_quota_check', 'on', true);

  update public.media_objects m
  set byte_size = greatest((o.metadata ->> 'size')::bigint, 1),
      status = 'stored',
      updated_at = now()
  from storage.objects o
  where o.bucket_id = m.bucket_id
    and o.name = m.object_path
    and (m.status <> 'stored' or m.byte_size <> greatest(coalesce((o.metadata ->> 'size')::bigint, 1), 1));

  -- Reservations whose upload never arrived, rows whose file is gone
  delete from public.media_objects m
  where not exists (select 1 from storage.objects o where o.bucket_id = m.bucket_id and o.name = m.object_path)
    and (m.status = 'stored' or m.created_at < now() - interval '1 hour');

  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size, status)
  select o.bucket_id, o.name, 'user', u.id, u.id, greatest(coalesce((o.metadata ->> 'size')::bigint, 1), 1), 'stored'
  from storage.objects o
  join auth.users u on u.id::text = (storage.foldername(o.name))[1]
  where o.bucket_id in ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure')
    and not exists (select 1 from public.media_objects m where m.bucket_id = o.bucket_id and m.object_path = o.name)
  on conflict (bucket_id, object_path) do nothing;

  -- Media totals from the rows (text totals are kept exact by the triggers)
  update public.storage_usage s
  set media_bytes = coalesce(t.total, 0), updated_at = now()
  from (
    select su.subject_type, su.subject_id, sum(m.byte_size) as total
    from public.storage_usage su
    left join public.media_objects m on m.subject_type = su.subject_type and m.subject_id = su.subject_id
    group by su.subject_type, su.subject_id
  ) t
  where s.subject_type = t.subject_type
    and s.subject_id = t.subject_id
    and s.media_bytes <> coalesce(t.total, 0);

  perform set_config('campaign_realms.skip_quota_check', 'off', true);
end;
$$;

revoke all on function private.reconcile_media() from public;

-- ------------------------------------------------------------------------------
-- 4. Campaigns: usage moves to storage_usage, owned-campaign limit
-- ------------------------------------------------------------------------------
alter table public.campaigns drop column storage_bytes_used;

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
    if new.is_suspended or new.suspension_reason is not null or new.max_seats <> 6 then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason
     or new.max_seats is distinct from old.max_seats then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Applies to every caller, including the server's create route.
create or replace function private.enforce_owned_campaign_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := (private.current_plan_limits()).max_owned_campaigns;
begin
  -- Serializes concurrent creates of the same user.
  perform pg_advisory_xact_lock(hashtextextended('owned_campaigns:' || new.owner_id::text, 0));
  if (select count(*) from public.campaigns c where c.owner_id = new.owner_id and c.id <> new.id) >= v_limit then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'owned_campaigns';
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_owned_campaign_limit() from public;

create trigger enforce_owned_campaign_limit
  before insert or update of owner_id on public.campaigns
  for each row
  execute function private.enforce_owned_campaign_limit();

-- Usage rows of deleted campaigns and users; files are removed by the API
create or replace function private.drop_storage_subject()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := tg_argv[0];
begin
  delete from public.media_objects m where m.subject_type = v_type and m.subject_id = old.id;
  delete from public.storage_usage s where s.subject_type = v_type and s.subject_id = old.id;
  return null;
end;
$$;

revoke all on function private.drop_storage_subject() from public;

create trigger drop_storage_subject
  after delete on public.campaigns
  for each row
  execute function private.drop_storage_subject('campaign');

create trigger drop_storage_subject
  after delete on public.profiles
  for each row
  execute function private.drop_storage_subject('user');

-- Usage of existing campaign_secrets
select set_config('campaign_realms.skip_quota_check', 'on', true);
select private.charge_storage(
  'campaign',
  s.campaign_id,
  sum(private.row_text_bytes(to_jsonb(s), array['title', 'encrypted_content', 'iv']) + private.row_overhead_bytes())::bigint,
  0,
  count(*)::integer
)
from public.campaign_secrets s
group by s.campaign_id;
select set_config('campaign_realms.skip_quota_check', 'off', true);

-- ------------------------------------------------------------------------------
-- 5. Message retention (section 8.8)
-- ------------------------------------------------------------------------------
alter table public.campaigns
  add column message_retention_mode text not null default 'days'
    check (message_retention_mode in ('days', 'sessions')),
  add column message_retention_days smallint not null default 30
    check (message_retention_days between 1 and 30),
  add column message_retention_sessions smallint not null default 3
    check (message_retention_sessions between 1 and 10);

create table public.campaign_sessions (
  id           uuid primary key default private.uuid_v7(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  started_at   timestamptz not null default now(),
  ended_at     timestamptz null,
  check (ended_at is null or ended_at >= started_at)
);

comment on table public.campaign_sessions is
  'Play sessions (start and end time only; titles and notes belong in encrypted campaign content).';

create index idx_campaign_sessions_campaign_started on public.campaign_sessions (campaign_id, started_at desc);
-- At most one running session per campaign
create unique index campaign_sessions_one_running on public.campaign_sessions (campaign_id) where ended_at is null;

alter table public.campaign_sessions enable row level security;

create policy "Members see play sessions"
  on public.campaign_sessions
  for select
  to authenticated
  using (private.is_campaign_member(campaign_id));

create policy "DM roles start play sessions"
  on public.campaign_sessions
  for insert
  to authenticated
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

create policy "DM roles end play sessions"
  on public.campaign_sessions
  for update
  to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']))
  with check (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- Sessions keep their start; only the end can be set (once).
create or replace function private.protect_campaign_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.started_at := now();
    new.ended_at := null;
  else
    if new.campaign_id <> old.campaign_id or new.started_at <> old.started_at or old.ended_at is not null then
      raise exception 'Play sessions can only be ended' using errcode = '42501';
    end if;
    new.ended_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.protect_campaign_session() from public;

create trigger protect_campaign_session
  before insert or update on public.campaign_sessions
  for each row
  execute function private.protect_campaign_session();

alter table public.campaign_messages
  add column session_id uuid null references public.campaign_sessions(id) on delete set null,
  -- 16 KiB of ciphertext as base64 (4 * ceil(16384 / 3) characters)
  add constraint campaign_messages_content_size check (octet_length(encrypted_content) <= 21848),
  add constraint campaign_messages_iv_size check (octet_length(iv) <= 64);

create index idx_campaign_messages_session_id on public.campaign_messages (session_id);
create index idx_campaign_messages_sender_campaign_created on public.campaign_messages (sender_id, campaign_id, created_at desc);
-- Covered by the index above (sender_id is its first column)
drop index if exists public.idx_campaign_messages_sender_id;

/*
 * New messages: server time, the running session, at most 30 per minute and
 * sender in one campaign.
 */
create or replace function private.prepare_campaign_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  new.session_id := (
    select s.id from public.campaign_sessions s
    where s.campaign_id = new.campaign_id and s.ended_at is null
  );

  if (
    select count(*) from public.campaign_messages m
    where m.sender_id = new.sender_id
      and m.campaign_id = new.campaign_id
      and m.created_at > now() - interval '1 minute'
  ) >= 30 then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'campaign_messages';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_campaign_message() from public;

create trigger prepare_campaign_message
  before insert on public.campaign_messages
  for each row
  execute function private.prepare_campaign_message();

-- At most 20 000 messages per campaign: the oldest go first, a running
-- session is never interrupted by an error.
create or replace function private.cap_campaign_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_messages m
  where m.id in (
    select x.id from public.campaign_messages x
    where x.campaign_id = new.campaign_id
    order by x.created_at desc, x.id desc
    offset 20000
  );
  return null;
end;
$$;

revoke all on function private.cap_campaign_messages() from public;

create trigger cap_campaign_messages
  after insert on public.campaign_messages
  for each row
  execute function private.cap_campaign_messages();

-- Oldest message creation time a campaign keeps
create or replace function private.message_retention_cutoff(p_campaign_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    now() - interval '30 days',
    case c.message_retention_mode
      when 'days' then now() - make_interval(days => c.message_retention_days)
      else coalesce((
        select s.started_at from public.campaign_sessions s
        where s.campaign_id = c.id
        order by s.started_at desc
        offset c.message_retention_sessions - 1
        limit 1
      ), '-infinity'::timestamptz)
    end
  )
  from public.campaigns c
  where c.id = p_campaign_id;
$$;

revoke all on function private.message_retention_cutoff(uuid) from public;

-- Hourly: deletes expired messages in batches, then sessions past 30 days.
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

  delete from public.campaign_sessions s
  where s.ended_at is not null and s.ended_at < now() - interval '30 days';

  return v_total;
end;
$$;

revoke all on function private.purge_expired_messages(integer, integer) from public;

-- ------------------------------------------------------------------------------
-- 6. Jobs (minutes chosen off the full hour)
-- ------------------------------------------------------------------------------
select cron.schedule('purge-campaign-messages', '17 * * * *', 'select private.purge_expired_messages()');
select cron.schedule('reconcile-media', '43 3 * * *', 'select private.reconcile_media()');

commit;
