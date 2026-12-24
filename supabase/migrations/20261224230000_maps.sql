-- Maps (plan documentation/20261221_plan_next_stage/09_maps_core.md, phase 2):
-- campaign content of kind 'map', a bucket for the locked picture files and a
-- storage quota of their own, 200 MB per campaign beside the 100 MB for all
-- other pictures (decision D8). The bucket alone decides which quota a file
-- counts against.
--
-- Additive for the release before: it never asks for this kind, this bucket
-- or these columns.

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
alter table public.storage_usage
  add column map_bytes bigint not null default 0 check (map_bytes >= 0);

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
    update public.storage_usage u
    set map_bytes = greatest(0, u.map_bytes + p_delta), updated_at = now()
    where u.subject_type = 'campaign' and u.subject_id = p_campaign_id;
    return;
  end if;

  insert into public.storage_usage (subject_type, subject_id)
  values ('campaign', p_campaign_id)
  on conflict do nothing;

  -- The row lock of the update serializes uploads of the same campaign
  update public.storage_usage u
  set map_bytes = u.map_bytes + p_delta, updated_at = now()
  where u.subject_type = 'campaign' and u.subject_id = p_campaign_id
  returning u.map_bytes into v_used;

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

-- Nightly check, as in 20261220090000_user_avatars.sql; new: map files count into map_bytes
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

  -- Media totals from the rows (text totals are kept exact by the triggers)
  update public.storage_usage s
  set media_bytes = t.media, map_bytes = t.maps, updated_at = now()
  from (
    select su.subject_type, su.subject_id,
           coalesce(sum(m.byte_size) filter (where m.bucket_id <> 'campaign-maps'), 0) as media,
           coalesce(sum(m.byte_size) filter (where m.bucket_id = 'campaign-maps'), 0) as maps
    from public.storage_usage su
    left join public.media_objects m on m.subject_type = su.subject_type and m.subject_id = su.subject_id
    group by su.subject_type, su.subject_id
  ) t
  where s.subject_type = t.subject_type
    and s.subject_id = t.subject_id
    and (s.media_bytes <> t.media or s.map_bytes <> t.maps);

  perform set_config('campaign_realms.skip_quota_check', 'off', true);
end;
$$;

revoke all on function private.reconcile_media() from public;
