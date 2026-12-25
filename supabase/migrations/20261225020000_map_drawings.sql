-- Drawn maps (plan 20261224_plan_map_drawing.md, step 2): where a drawing is
-- stored, who may read it and how files of a replaced picture go.
--
-- - The head of a drawing is ordinary campaign content of kind 'map_drawing',
--   for DM roles only. It holds the title and the key of the drawing and is
--   seldom written, so grants, key rotation and deleting work as for all content.
-- - Its pieces stand in a table of their own: they change every few seconds,
--   would fill the campaign's 10 MB of texts with their versions and tell
--   players through storage_usage and the live channel that a DM is drawing.
--   They count into campaign_map_usage, which DM roles read alone.
-- - Members write pieces only through the functions below. Those check the
--   role, take the campaign from the stored drawing, never from the caller,
--   and answer the same for a drawing of others as for one that doesn't exist.
--
-- Additive: the release before runs on, it asks for none of this.

-- The list as in 20261225010000_document_handover.sql; new: 'map_drawing'
alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret', 'document_place',
  'map', 'map_secret', 'map_drawing'
));
alter table public.campaign_content
  add constraint campaign_content_map_drawing_gm check (kind <> 'map_drawing' or visibility = 'gm');

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------
create table public.campaign_map_drawings (
  -- The head of the drawing (campaign_content)
  id           uuid primary key,
  campaign_id  uuid not null,
  -- The finished map players see; null while there is none, or no longer
  map_id       uuid null unique,
  created_at   timestamptz not null default now(),
  unique (id, campaign_id),
  foreign key (id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade,
  -- A deleted map leaves its drawing behind as a draft
  foreign key (map_id, campaign_id) references public.campaign_content (id, campaign_id) on delete set null (map_id)
);
comment on table public.campaign_map_drawings is 'Drawn maps and the finished map each one made; the drawing itself is encrypted in campaign_map_pieces.';
create index idx_campaign_map_drawings_campaign on public.campaign_map_drawings (campaign_id);

create table public.campaign_map_pieces (
  drawing_id   uuid not null,
  -- The number of the piece; it also bounds how many there are
  slot         smallint not null check (slot between 0 and 63),
  campaign_id  uuid not null,
  revision     integer not null check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  -- Padded to the tiers of src/lib/crypto/padding.ts up to 64 KiB
  ciphertext   bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536)),
  author_id    uuid null references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (drawing_id, slot),
  foreign key (drawing_id, campaign_id) references public.campaign_map_drawings (id, campaign_id) on delete cascade
);
comment on table public.campaign_map_pieces is 'The parts of a drawn map, sealed with the key in its head. Written only through save_map_pieces.';
create index idx_campaign_map_pieces_campaign on public.campaign_map_pieces (campaign_id);
create index idx_campaign_map_pieces_author on public.campaign_map_pieces (author_id) where author_id is not null;

-- What a drawing was when its map was finished, to go back to; each copy has one row per piece
create table public.campaign_map_copies (
  copy_id      uuid not null,
  slot         smallint not null check (slot between 0 and 63),
  drawing_id   uuid not null,
  campaign_id  uuid not null,
  revision     integer not null check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  ciphertext   bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536)),
  copied_by    uuid null references public.profiles (id) on delete set null,
  copied_at    timestamptz not null default now(),
  primary key (copy_id, slot),
  foreign key (drawing_id, campaign_id) references public.campaign_map_drawings (id, campaign_id) on delete cascade
);
comment on table public.campaign_map_copies is 'The last five finished states of a drawn map. Written only through keep_map_copy.';
create index idx_campaign_map_copies_drawing on public.campaign_map_copies (drawing_id, copied_at desc);
create index idx_campaign_map_copies_campaign on public.campaign_map_copies (campaign_id);
create index idx_campaign_map_copies_copied_by on public.campaign_map_copies (copied_by) where copied_by is not null;

alter table public.campaign_map_drawings enable row level security;
alter table public.campaign_map_pieces enable row level security;
alter table public.campaign_map_copies enable row level security;
revoke all on public.campaign_map_drawings, public.campaign_map_pieces, public.campaign_map_copies from anon, authenticated;
grant select on public.campaign_map_drawings, public.campaign_map_pieces, public.campaign_map_copies to authenticated;
create policy campaign_map_drawings_select_dm on public.campaign_map_drawings for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));
create policy campaign_map_pieces_select_dm on public.campaign_map_pieces for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));
create policy campaign_map_copies_select_dm on public.campaign_map_copies for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));

-- Every head has its drawing from the start. Only DM roles may insert this kind (campaign_content_insert_dm).
create function private.add_map_drawing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.campaign_map_drawings (id, campaign_id) values (new.id, new.campaign_id);
  return null;
end;
$$;
revoke all on function private.add_map_drawing() from public;
create trigger add_map_drawing
  after insert on public.campaign_content
  for each row when (new.kind = 'map_drawing') execute function private.add_map_drawing();

-- ------------------------------------------------------------------------------
-- 2. Room: the campaign's quota for maps
-- ------------------------------------------------------------------------------
create function private.charge_map_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    perform private.charge_maps(old.campaign_id, -(octet_length(old.iv) + octet_length(old.ciphertext)));
  end if;
  if tg_op <> 'DELETE' then
    perform private.charge_maps(new.campaign_id, octet_length(new.iv) + octet_length(new.ciphertext));
  end if;
  return null;
end;
$$;
revoke all on function private.charge_map_rows() from public;
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_pieces
  for each row execute function private.charge_map_rows();
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_copies
  for each row execute function private.charge_map_rows();

-- ------------------------------------------------------------------------------
-- 3. Helpers of the functions
-- ------------------------------------------------------------------------------
create table private.map_action_counts (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('pieces', 'link', 'copy', 'tidy')),
  since timestamptz not null default now(),
  amount integer not null,
  primary key (campaign_id, user_id, action)
);
create index map_action_counts_user_idx on private.map_action_counts (user_id);
alter table private.map_action_counts enable row level security;
revoke all on private.map_action_counts from public, anon, authenticated;

-- At most `p_max` within a minute. The row of the count is the lock, so
-- parallel calls count one after the other.
create function private.count_map_action(p_campaign_id uuid, p_action text, p_amount integer, p_max integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount integer;
begin
  insert into private.map_action_counts as n (campaign_id, user_id, action, amount)
  values (p_campaign_id, (select auth.uid()), p_action, p_amount)
  on conflict (campaign_id, user_id, action) do update
    set amount = case when n.since < now() - interval '1 minute' then excluded.amount else n.amount + excluded.amount end,
        since = case when n.since < now() - interval '1 minute' then now() else n.since end
  returning n.amount into v_amount;
  if v_amount > p_max then
    raise exception 'rate_limited' using errcode = 'PT429', detail = 'map_' || p_action;
  end if;
end;
$$;
revoke all on function private.count_map_action(uuid, text, integer, integer) from public;

-- Locks a drawing for a DM role of its campaign and returns the campaign. One
-- answer for all others, so nobody learns whether a drawing exists. Archived
-- and suspended campaigns take nothing new, as in protect_campaign_content.
create function private.lock_map_drawing(p_drawing_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select d.campaign_id into v_campaign from public.campaign_map_drawings d
   where d.id = p_drawing_id and private.has_campaign_role(d.campaign_id, array['owner', 'co_owner', 'dm']);
  if v_campaign is null then
    raise exception 'Not a drawing of your campaign' using errcode = '42501';
  end if;
  perform 1 from public.campaign_map_drawings d where d.id = p_drawing_id for update;
  if not found then
    raise exception 'Not a drawing of your campaign' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = v_campaign and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  return v_campaign;
end;
$$;
revoke all on function private.lock_map_drawing(uuid) from public;

-- On the topics of the DM roles alone: on the campaign's topic players would see that a map is being drawn
create function private.tell_map_drawing(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in
    select c.owner_id from public.campaigns c where c.id = p_campaign_id
    union
    select m.user_id from public.campaign_members m where m.campaign_id = p_campaign_id and m.role in ('co_owner', 'dm')
  loop
    continue when v_user is null;
    perform realtime.send(jsonb_build_object('table', 'campaign_map_drawings', 'op', 'UPDATE', 'campaign', p_campaign_id), 'change', 'user:' || v_user::text, true);
  end loop;
end;
$$;
revoke all on function private.tell_map_drawing(uuid) from public;

-- ------------------------------------------------------------------------------
-- 4. What DM roles call
-- ------------------------------------------------------------------------------

-- Stores pieces of one drawing, all or none: [{ slot, revision, iv, ciphertext }],
-- bytes as base64, `revision` one above the version the piece was made from.
create function public.save_map_pieces(p_drawing_id uuid, p_pieces jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid := private.lock_map_drawing(p_drawing_id);
  v_piece jsonb;
  v_slots integer[] := '{}';
  v_slot integer;
  v_revision integer;
begin
  if p_pieces is null or jsonb_typeof(p_pieces) <> 'array' or jsonb_array_length(p_pieces) not between 1 and 64 then
    raise exception 'One to 64 pieces' using errcode = '22023';
  end if;
  perform private.count_map_action(v_campaign, 'pieces', jsonb_array_length(p_pieces), 320);
  for v_piece in select value from jsonb_array_elements(p_pieces) loop
    if jsonb_typeof(v_piece) <> 'object'
       or (select count(*) from jsonb_object_keys(v_piece)) <> 4
       or coalesce(jsonb_typeof(v_piece -> 'slot'), '') <> 'number' or coalesce(jsonb_typeof(v_piece -> 'revision'), '') <> 'number'
       or coalesce(jsonb_typeof(v_piece -> 'iv'), '') <> 'string' or coalesce(jsonb_typeof(v_piece -> 'ciphertext'), '') <> 'string'
       or (v_piece ->> 'slot') !~ '^[0-9]{1,2}$' or (v_piece ->> 'revision') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'Not a piece' using errcode = '22023';
    end if;
    v_slot := (v_piece ->> 'slot')::integer;
    v_revision := (v_piece ->> 'revision')::integer;
    if v_slot > 63 or v_slot = any (v_slots) then
      raise exception 'Not a piece' using errcode = '22023';
    end if;
    v_slots := v_slots || v_slot;
    if v_revision = 1 then
      insert into public.campaign_map_pieces (drawing_id, slot, campaign_id, revision, iv, ciphertext, author_id)
      values (p_drawing_id, v_slot, v_campaign, 1, decode(v_piece ->> 'iv', 'base64'), decode(v_piece ->> 'ciphertext', 'base64'), (select auth.uid()))
      on conflict (drawing_id, slot) do nothing;
    else
      update public.campaign_map_pieces p
         set revision = v_revision, iv = decode(v_piece ->> 'iv', 'base64'), ciphertext = decode(v_piece ->> 'ciphertext', 'base64'),
             author_id = (select auth.uid()), updated_at = now()
       where p.drawing_id = p_drawing_id and p.slot = v_slot and p.revision = v_revision - 1;
    end if;
    if not found then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;
  end loop;
  perform private.tell_map_drawing(v_campaign);
end;
$$;

-- Names the finished map of a drawing, once its first picture is stored
create function public.link_map_drawing(p_drawing_id uuid, p_map_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid := private.lock_map_drawing(p_drawing_id);
begin
  perform private.count_map_action(v_campaign, 'link', 1, 20);
  perform 1 from public.campaign_content c where c.id = p_map_id and c.campaign_id = v_campaign and c.kind = 'map' for key share;
  if not found then
    raise exception 'Not a map of this campaign' using errcode = '22023';
  end if;
  update public.campaign_map_drawings d set map_id = p_map_id
   where d.id = p_drawing_id and (d.map_id is null or d.map_id = p_map_id);
  if not found then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  perform private.tell_map_drawing(v_campaign);
end;
$$;

-- Keeps the stored pieces as they are now; the last five copies stay.
-- Returns the copy, or the last one when nothing changed since.
create function public.keep_map_copy(p_drawing_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid := private.lock_map_drawing(p_drawing_id);
  v_last uuid;
  v_copy uuid := gen_random_uuid();
begin
  perform private.count_map_action(v_campaign, 'copy', 1, 10);
  select k.copy_id into v_last from public.campaign_map_copies k where k.drawing_id = p_drawing_id order by k.copied_at desc, k.copy_id desc limit 1;
  if v_last is not null and not exists (
    select 1 from (select p.slot, p.revision from public.campaign_map_pieces p where p.drawing_id = p_drawing_id) p
    full join (select k.slot, k.revision from public.campaign_map_copies k where k.copy_id = v_last) k using (slot, revision)
    where p.slot is null or k.slot is null
  ) then
    return v_last;
  end if;
  insert into public.campaign_map_copies (copy_id, slot, drawing_id, campaign_id, revision, iv, ciphertext, copied_by, copied_at)
  select v_copy, p.slot, p.drawing_id, p.campaign_id, p.revision, p.iv, p.ciphertext, (select auth.uid()), clock_timestamp()
    from (select * from public.campaign_map_pieces where drawing_id = p_drawing_id) p;
  if not found then
    raise exception 'Nothing is drawn yet' using errcode = '22023';
  end if;
  delete from public.campaign_map_copies k
   where k.drawing_id = p_drawing_id and k.copy_id not in (
     select o.copy_id from public.campaign_map_copies o where o.drawing_id = p_drawing_id
      group by o.copy_id order by max(o.copied_at) desc, o.copy_id desc limit 5
   );
  return v_copy;
end;
$$;

-- After a drawing got a new picture: older versions of the map's row go, and
-- with them the files no longer named. The server can't read which files a
-- map uses, so the browser names those of the current version (`p_keep`), and
-- those it replaced itself (`p_replaced`). Every other file goes only after a
-- day: it may belong to an upload of another DM that still runs.
-- Only for maps with a drawing: pictures members uploaded are never touched.
create function public.tidy_map_files(p_map_id uuid, p_revision integer, p_keep text[], p_replaced text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_drawing uuid;
  v_revision integer;
  v_gone integer;
begin
  select d.id into v_drawing from public.campaign_map_drawings d where d.map_id = p_map_id;
  v_campaign := private.lock_map_drawing(v_drawing);
  perform private.count_map_action(v_campaign, 'tidy', 1, 20);
  -- No other version can be stored until this is done
  select c.revision into v_revision from public.campaign_content c where c.id = p_map_id and c.campaign_id = v_campaign and c.kind = 'map' for update;
  if v_revision is distinct from p_revision then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;
  if p_keep is null or cardinality(p_keep) not between 1 and 1000 or p_replaced is null or cardinality(p_replaced) > 1000 or p_keep && p_replaced
     -- A wrong list would delete the picture players see
     or exists (
       select 1 from unnest(p_keep) as k(path)
        where not exists (
          select 1 from public.media_objects m
           where m.bucket_id = 'campaign-maps' and m.object_path = k.path and m.content_id = p_map_id
             and m.subject_type = 'campaign' and m.subject_id = v_campaign
        )
     ) then
    raise exception 'Not the files of this map' using errcode = '22023';
  end if;
  -- They name files that go now
  delete from public.campaign_content_revisions r where r.content_id = p_map_id and r.revision < p_revision;
  with gone as (
    delete from public.media_objects m
     where m.bucket_id = 'campaign-maps' and m.content_id = p_map_id and m.subject_type = 'campaign' and m.subject_id = v_campaign
       and m.object_path <> all (p_keep)
       and (m.object_path = any (p_replaced) or m.created_at < now() - interval '1 day')
    returning m.bucket_id, m.object_path
  ), queued as (
    insert into public.media_removals (bucket_id, object_path) select g.bucket_id, g.object_path from gone g on conflict do nothing
  )
  select count(*) into v_gone from gone;
  return v_gone;
end;
$$;

revoke all on function public.save_map_pieces(uuid, jsonb) from public, anon;
revoke all on function public.link_map_drawing(uuid, uuid) from public, anon;
revoke all on function public.keep_map_copy(uuid) from public, anon;
revoke all on function public.tidy_map_files(uuid, integer, text[], text[]) from public, anon;
grant execute on function public.save_map_pieces(uuid, jsonb) to authenticated;
grant execute on function public.link_map_drawing(uuid, uuid) to authenticated;
grant execute on function public.keep_map_copy(uuid) to authenticated;
grant execute on function public.tidy_map_files(uuid, integer, text[], text[]) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Nightly check, as in 20261224234000_map_files_of_maps.sql; new: pieces and
--    copies of drawings count into the room of maps
-- ------------------------------------------------------------------------------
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
    select mu.campaign_id,
           coalesce((select sum(m.byte_size) from public.media_objects m
                      where m.subject_type = 'campaign' and m.subject_id = mu.campaign_id and m.bucket_id = 'campaign-maps'), 0)
           + coalesce((select sum(octet_length(p.iv) + octet_length(p.ciphertext)) from public.campaign_map_pieces p where p.campaign_id = mu.campaign_id), 0)
           + coalesce((select sum(octet_length(k.iv) + octet_length(k.ciphertext)) from public.campaign_map_copies k where k.campaign_id = mu.campaign_id), 0) as total
    from public.campaign_map_usage mu
  ) t
  where u.campaign_id = t.campaign_id
    and u.bytes <> t.total;

  perform set_config('campaign_realms.skip_quota_check', 'off', true);
end;
$$;
revoke all on function private.reconcile_media() from public;
