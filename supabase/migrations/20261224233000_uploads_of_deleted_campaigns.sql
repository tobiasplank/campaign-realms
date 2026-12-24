-- Files uploaded while their campaign is deleted
-- (plan 20261221_plan_next_stage/09_maps_core.md, phase 2, after the review).
--
-- The entry of such a file was written after the deletion had collected the
-- campaign's files: it stayed for good and the file with it. Now an upload and
-- a deletion of the same campaign run one after the other, a file that arrives
-- after its entry is gone is put on the list of removals, and the nightly
-- check collects what is left of earlier cases.
--
-- Replaced functions only, with the same arguments and answers: the release
-- before runs on.

-- As in 20261224230000_maps.sql; new: the lock on the campaign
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

-- As in 20261203080000_storage_quotas_and_message_retention.sql; new: a file whose entry is gone
create or replace function public.confirm_media(p_bucket_id text, p_object_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.media_objects m
  set status = 'stored', updated_at = now()
  where m.bucket_id = p_bucket_id and m.object_path = p_object_path;
  -- The campaign was deleted while the file was on its way
  if not found then
    insert into public.media_removals (bucket_id, object_path)
    values (p_bucket_id, p_object_path)
    on conflict do nothing;
  end if;
end;
$$;

-- As in 20261224230000_maps.sql; new: files of campaigns that no longer exist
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
