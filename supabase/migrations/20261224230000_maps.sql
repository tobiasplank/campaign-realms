-- Maps (plan documentation/20261221_plan_next_stage/09_maps_core.md, phase 2):
-- campaign content of kind 'map', a bucket for the locked picture files and a
-- storage quota of their own, 200 MB per campaign beside the 100 MB for all
-- other pictures (decision D8). The bucket alone decides which quota a file
-- counts against.
--
-- Additive for the release before: it never asks for this kind, this bucket
-- or these columns, and it still deletes the files of a campaign itself.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret',
  'map'
));

-- ------------------------------------------------------------------------------
-- 1. Bucket: locked bytes only. No read policy for signed-in users, files are
--    served by /api/assets after can_read_media ([SEC-9]).
-- ------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('campaign-maps', 'campaign-maps', false, 10485760, array['application/octet-stream'])
on conflict (id) do nothing;

alter table public.media_objects drop constraint media_objects_bucket_id_check;
alter table public.media_objects add constraint media_objects_bucket_id_check
  check (bucket_id in ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure', 'user-avatars', 'campaign-maps'));

-- A map always belongs to a campaign, never to its uploader
alter table public.media_objects add constraint media_objects_map_subject
  check (bucket_id <> 'campaign-maps' or subject_type = 'campaign');

-- ------------------------------------------------------------------------------
-- 2. Quota
-- ------------------------------------------------------------------------------
alter table public.plan_limits
  add column campaign_map_bytes bigint not null default 209715200 check (campaign_map_bytes > 0);

-- A table of its own: every member reads storage_usage, and a growing number
-- would tell players that a new map was added.
create table public.campaign_map_usage (
  campaign_id  uuid primary key references public.campaigns(id) on delete cascade,
  bytes        bigint not null default 0 check (bytes >= 0),
  updated_at   timestamptz not null default now()
);
alter table public.campaign_map_usage enable row level security;
revoke all on public.campaign_map_usage from anon, authenticated;
grant select on public.campaign_map_usage to authenticated, service_role;
create policy "DM roles see the room maps take"
  on public.campaign_map_usage for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- Like private.charge_storage, for the map files of a campaign: growth is
-- checked against the limit, shrinking is always allowed.
create or replace function private.charge_maps(p_campaign_id uuid, p_delta bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
begin
  if p_campaign_id is null or p_delta = 0 then
    return;
  end if;

  if p_delta < 0 then
    -- No row is created (e.g. while a campaign is deleted)
    update public.campaign_map_usage u
    set bytes = greatest(0, u.bytes + p_delta), updated_at = now()
    where u.campaign_id = p_campaign_id;
    return;
  end if;

  -- The row lock serializes uploads of the same campaign
  insert into public.campaign_map_usage as u (campaign_id, bytes)
  values (p_campaign_id, p_delta)
  on conflict (campaign_id) do update set bytes = u.bytes + excluded.bytes, updated_at = now()
  returning u.bytes into v_used;

  if coalesce(current_setting('campaign_realms.skip_quota_check', true), '') <> 'on'
     and v_used > (private.current_plan_limits()).campaign_map_bytes then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'campaign_maps';
  end if;
end;
$$;

revoke all on function private.charge_maps(uuid, bigint) from public;

create or replace function private.enforce_media_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Give back first, so a file that moves or changes its size never counts twice
  if tg_op <> 'INSERT' then
    if old.bucket_id = 'campaign-maps' then
      perform private.charge_maps(old.subject_id, -old.byte_size);
    elsif tg_op = 'DELETE' or old.subject_type <> new.subject_type or old.subject_id <> new.subject_id then
      perform private.charge_storage(old.subject_type, old.subject_id, 0, -old.byte_size, 0);
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.bucket_id = 'campaign-maps' then
      perform private.charge_maps(new.subject_id, new.byte_size);
    elsif tg_op = 'UPDATE' and new.subject_type = old.subject_type and new.subject_id = old.subject_id then
      perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size - old.byte_size, 0);
    else
      perform private.charge_storage(new.subject_type, new.subject_id, 0, new.byte_size, 0);
    end if;
  end if;
  return null;
end;
$$;

revoke all on function private.enforce_media_quota() from public;

-- ------------------------------------------------------------------------------
-- 3. Files that have to go. A deleted campaign takes its rows along in one
--    step; its files stay on this list until the storage service has deleted
--    them (src/lib/storage/removals.ts), so a failure is tried again.
-- ------------------------------------------------------------------------------
create table public.media_removals (
  bucket_id    text not null,
  object_path  text not null check (char_length(object_path) between 1 and 300),
  queued_at    timestamptz not null default now(),
  primary key (bucket_id, object_path)
);
comment on table public.media_removals is
  'Files without an owner that the server still has to delete from the storage. Service role only.';
create index idx_media_removals_queued_at on public.media_removals (queued_at);
alter table public.media_removals enable row level security;
revoke all on public.media_removals from anon, authenticated;

create or replace function private.drop_storage_subject()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := tg_argv[0];
begin
  if v_type = 'campaign' then
    insert into public.media_removals (bucket_id, object_path)
    select m.bucket_id, m.object_path from public.media_objects m
    where m.subject_type = 'campaign' and m.subject_id = old.id
    on conflict do nothing;
  end if;
  delete from public.media_objects m where m.subject_type = v_type and m.subject_id = old.id;
  delete from public.storage_usage s where s.subject_type = v_type and s.subject_id = old.id;
  return null;
end;
$$;
revoke all on function private.drop_storage_subject() from public;

-- The oldest files on the list; one that belongs to a campaign leaves it instead
create or replace function public.media_to_remove(p_limit integer)
returns table (bucket_id text, object_path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.media_removals r
  using public.media_objects m
  where m.bucket_id = r.bucket_id and m.object_path = r.object_path and m.subject_type = 'campaign';
  return query
    select r.bucket_id, r.object_path from public.media_removals r
    order by r.queued_at, r.bucket_id, r.object_path
    limit least(greatest(p_limit, 1), 1000);
end;
$$;

-- After the storage service deleted them; also entries the nightly check made for the uploader meanwhile
create or replace function public.finish_media_removal(p_bucket_id text, p_object_paths text[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.media_objects m
  where m.bucket_id = p_bucket_id and m.object_path = any (p_object_paths) and m.subject_type = 'user';
  delete from public.media_removals r
  where r.bucket_id = p_bucket_id and r.object_path = any (p_object_paths);
$$;

revoke all on function public.media_to_remove(integer) from public, anon, authenticated;
revoke all on function public.finish_media_removal(text, text[]) from public, anon, authenticated;
grant execute on function public.media_to_remove(integer) to service_role;
grant execute on function public.finish_media_removal(text, text[]) to service_role;

-- ------------------------------------------------------------------------------
-- 4. Who learns of map files: DM roles. Number, size and time of the files
--    would tell players that there is a new hidden map.
-- ------------------------------------------------------------------------------
drop policy "Users see media of their own and of their campaigns" on public.media_objects;
create policy "Users see media of their own and of their campaigns"
  on public.media_objects
  for select
  to authenticated
  using (
    case when bucket_id = 'campaign-maps' then
      private.has_campaign_role(subject_id, array['owner', 'co_owner', 'dm'])
    else
      uploaded_by = (select auth.uid())
      or (subject_type = 'user' and subject_id = (select auth.uid()))
      or (subject_type = 'campaign' and private.is_campaign_member(subject_id))
    end
  );

-- As in 20261222120000_release_notes.sql; new: map files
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
        and case when m.bucket_id = 'campaign-maps' then
          -- Until maps can be shown to players (phase 2, viewer) only DM roles; also not who uploaded one as a DM before
          private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm'])
        else (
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
        ) end
    );
$$;

-- As in 20261203080000_storage_quotas_and_message_retention.sql; new: map files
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
        (m.bucket_id <> 'campaign-maps' and m.uploaded_by = p_user_id)
        or (m.subject_type = 'user' and m.subject_id = p_user_id)
        or (m.subject_type = 'campaign'
            and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm']))
      )
  );
$$;

-- As in 20261224160000_text_items.sql; new: maps someone uploaded as a DM don't count into their pictures as a player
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
  v_count bigint;
  v_bytes bigint;
begin
  if p_object_path is null or split_part(p_object_path, '/', 1) <> p_user_id::text then
    raise exception 'Media paths start with the uploader''s id' using errcode = '22023';
  end if;
  if p_campaign_id is not null
     and not private.user_has_campaign_role(p_campaign_id, p_user_id, array['owner', 'co_owner', 'dm']) then
    if p_bucket_id <> 'campaign-assets-secure'
       or not private.user_has_campaign_role(p_campaign_id, p_user_id, array['player'])
       or coalesce((select c.character_rules ->> 'freeTextItems' from public.campaigns c where c.id = p_campaign_id), 'everyone') = 'dm' then
      raise exception 'Only DM roles add campaign media, players pictures of text items' using errcode = '42501';
    end if;
    if p_byte_size > 1048576 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'member_picture_size';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('member_pictures:' || p_campaign_id::text || ':' || p_user_id::text, 0));
    select count(*), coalesce(sum(m.byte_size), 0) into v_count, v_bytes from public.media_objects m
     where m.subject_type = 'campaign' and m.subject_id = p_campaign_id and m.uploaded_by = p_user_id and m.bucket_id <> 'campaign-maps';
    if v_count >= 200 or v_bytes + p_byte_size > 10485760 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'member_pictures';
    end if;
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

-- ------------------------------------------------------------------------------
-- 5. Nightly check, as in 20261220090000_user_avatars.sql; new: map files are counted
-- apart, and files of maps without an entry wait for their removal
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
  where o.bucket_id in ('campaign-thumbnails', 'character-avatars', 'campaign-assets-secure', 'user-avatars')
    and not exists (select 1 from public.media_objects m where m.bucket_id = o.bucket_id and m.object_path = o.name)
  on conflict (bucket_id, object_path) do nothing;

  -- Map files without an entry: the upload arrived after its reservation was
  -- gone. A day is far longer than an upload takes; every file of a campaign
  -- has an entry, so nothing a map uses is found here.
  insert into public.media_removals (bucket_id, object_path)
  select o.bucket_id, o.name
  from storage.objects o
  where o.bucket_id = 'campaign-maps'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.media_objects m where m.bucket_id = o.bucket_id and m.object_path = o.name)
  on conflict do nothing;

  -- Media totals from the rows (text totals are kept exact by the triggers)
  update public.storage_usage s
  set media_bytes = coalesce(t.total, 0), updated_at = now()
  from (
    select su.subject_type, su.subject_id, sum(m.byte_size) as total
    from public.storage_usage su
    left join public.media_objects m on m.subject_type = su.subject_type and m.subject_id = su.subject_id and m.bucket_id <> 'campaign-maps'
    group by su.subject_type, su.subject_id
  ) t
  where s.subject_type = t.subject_type
    and s.subject_id = t.subject_id
    and s.media_bytes <> coalesce(t.total, 0);

  update public.campaign_map_usage u
  set bytes = t.total, updated_at = now()
  from (
    select mu.campaign_id, coalesce(sum(m.byte_size), 0) as total
    from public.campaign_map_usage mu
    left join public.media_objects m on m.subject_type = 'campaign' and m.subject_id = mu.campaign_id and m.bucket_id = 'campaign-maps'
    group by mu.campaign_id
  ) t
  where u.campaign_id = t.campaign_id
    and u.bytes <> t.total;

  perform set_config('campaign_realms.skip_quota_check', 'off', true);
end;
$$;

revoke all on function private.reconcile_media() from public;
