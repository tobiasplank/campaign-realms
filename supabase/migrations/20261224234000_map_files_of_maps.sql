-- Map files know their map, and what players must not know of a map
-- (plan 20261221_plan_next_stage/09_maps_core.md, phase 2, building plan 1 and 2).
--
-- - A file of a map carries the id its map gets, from the upload on. Whoever
--   may read the map may read its files; the database deletes them with the
--   map and finds what a broken off upload left, without opening a payload.
-- - 'map_secret': one row per map for DM roles with the places and links
--   players must not know. Placing one changes this row only, never the map.
--
-- The release before runs on: no release has uploaded a map yet, and its
-- other uploads call reserve_media without the new value.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret',
  -- The handover of documents (20261225010000) brings this kind; listed here too, so the order of the migrations does not matter
  'document_place',
  'map', 'map_secret'
));
alter table public.campaign_content
  add constraint campaign_content_map_secret_gm check (kind <> 'map_secret' or visibility = 'gm');

-- No reference: the files come before their map
alter table public.media_objects add column content_id uuid;
comment on column public.media_objects.content_id is 'Map (campaign_content) the file belongs to; only files of campaign-maps';
create index idx_media_objects_content on public.media_objects (content_id) where content_id is not null;

-- As in 20261224233000_uploads_of_deleted_campaigns.sql; new: the map of a file.
-- Dropped first: a second function beside the old one would make its calls ambiguous.
drop function public.reserve_media(uuid, text, text, bigint, uuid);
create function public.reserve_media(
  p_user_id uuid,
  p_bucket_id text,
  p_object_path text,
  p_byte_size bigint,
  p_campaign_id uuid default null,
  p_content_id uuid default null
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
  if (p_bucket_id = 'campaign-maps') <> (p_content_id is not null) then
    raise exception 'Files of maps name their map, others none' using errcode = '22023';
  end if;
  -- Waits for a deletion of the campaign that runs, and lets one that starts wait:
  -- either the campaign is gone here, or its deletion finds the new entry
  if p_campaign_id is not null then
    perform 1 from public.campaigns c where c.id = p_campaign_id for key share;
    if not found then
      raise exception 'The campaign does not exist' using errcode = '42501';
    end if;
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

  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size, content_id)
  values (
    p_bucket_id,
    p_object_path,
    case when p_campaign_id is null then 'user' else 'campaign' end,
    coalesce(p_campaign_id, p_user_id),
    p_user_id,
    p_byte_size,
    p_content_id
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.reserve_media(uuid, text, text, bigint, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_media(uuid, text, text, bigint, uuid, uuid) to service_role;

-- As in 20261224230000_maps.sql; new: files of maps for those who read the map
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
          -- DM roles always, also before the map is saved; everyone else what they may read of the map itself
          private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm'])
          or exists (
            select 1 from public.campaign_content c
            where c.id = m.content_id
              and c.campaign_id = m.subject_id
              and c.kind = 'map'
              and private.user_has_campaign_role(c.campaign_id, p_user_id, array['player', 'guest'])
              and (c.visibility = 'party' or (c.visibility = 'selected' and exists (
                select 1 from public.campaign_content_key_grants g
                where g.content_id = c.id
                  and g.key_version = c.key_version
                  and g.recipient_kind = 'user'
                  and g.recipient_id = p_user_id
              )))
          )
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

-- A deleted map takes its files along
create function private.remove_map_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.media_removals (bucket_id, object_path)
  select m.bucket_id, m.object_path from public.media_objects m
  where m.content_id = old.id and m.subject_id = old.campaign_id
  on conflict do nothing;
  delete from public.media_objects m where m.content_id = old.id and m.subject_id = old.campaign_id;
  return null;
end;
$$;
revoke all on function private.remove_map_files() from public;
create trigger remove_map_files
  after delete on public.campaign_content
  for each row when (old.kind = 'map') execute function private.remove_map_files();

-- As in 20261224233000_uploads_of_deleted_campaigns.sql; new: files whose map was never saved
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

  -- Files of campaigns that were deleted during an upload, before reserve_media waited for that
  insert into public.media_removals (bucket_id, object_path)
  select m.bucket_id, m.object_path from public.media_objects m
  where m.subject_type = 'campaign' and not exists (select 1 from public.campaigns c where c.id = m.subject_id)
  on conflict do nothing;
  delete from public.media_objects m
  where m.subject_type = 'campaign' and not exists (select 1 from public.campaigns c where c.id = m.subject_id);
  delete from public.storage_usage s
  where s.subject_type = 'campaign' and not exists (select 1 from public.campaigns c where c.id = s.subject_id);

  -- Files whose map was never saved: an upload that was broken off. After a
  -- day none of them can belong to one that still runs (maps/store.ts gives up earlier).
  insert into public.media_removals (bucket_id, object_path)
  select m.bucket_id, m.object_path from public.media_objects m
  where m.bucket_id = 'campaign-maps'
    and m.created_at < now() - interval '1 day'
    and not exists (select 1 from public.campaign_content c where c.id = m.content_id and c.campaign_id = m.subject_id)
  on conflict do nothing;
  delete from public.media_objects m
  where m.bucket_id = 'campaign-maps'
    and m.created_at < now() - interval '1 day'
    and not exists (select 1 from public.campaign_content c where c.id = m.content_id and c.campaign_id = m.subject_id);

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
