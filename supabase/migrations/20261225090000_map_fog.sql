-- Fog on maps (plan
-- 20261225_plan_map_fog.md, sections 3 and 4): where the fog of a group and
-- the view its players get are stored, who may read them and how pictures of
-- areas that were covered again go.
--
-- - The head of a view is campaign content of kind 'map_view': its keys, for
--   DM roles and the players of the group through today's grants. While a map
--   has fog the map itself is visible to DM roles only.
-- - What changes with every stroke stands in tables of its own, as with drawn
--   maps: `campaign_map_fogs` is the fog as DM roles edit it, with the map it
--   belongs to; `campaign_map_views` is what the group's players get. Players
--   can't read the first, so the second names no row they must not know.
-- - Members write only through save_map_fog. It checks the role, takes the
--   campaign from the stored map and stores all groups of a stroke or none.
--   lift_map_fog ends the fog and shows the map in one step.
-- - Players open only the pictures the server has noted for the view in force,
--   whatever a browser forgot to clear away; the nightly run deletes the rest.
-- - A map with fog tells other groups nothing: its signals go only to those
--   who may read the row, its room counts into campaign_map_usage.
--
-- Additive: the release before runs on, it asks for none of this.

-- The list as in 20261225020000_map_drawings.sql; new: 'map_view'
alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret', 'document_place',
  'map', 'map_secret', 'map_drawing', 'map_view'
));
-- A view belongs to one group, never to everyone
alter table public.campaign_content
  add constraint campaign_content_map_view_scope check (kind <> 'map_view' or visibility <> 'party');

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------
create table public.campaign_map_fogs (
  -- The head of the group's view (campaign_content)
  view_id      uuid primary key,
  campaign_id  uuid not null,
  -- No reference: remove_map_views needs it after the map is gone
  map_id       uuid not null,
  -- Whose view it is, as an audience names it: a party or a character. No
  -- reference here either: remove_map_views closes the view with its party
  group_key    text not null check (group_key ~ '^[pc]:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  revision     integer not null check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  -- Padded to the tiers of src/lib/crypto/padding.ts up to 64 KiB
  ciphertext   bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536)),
  -- Pictures of the view in force; whoever reads the view opens these and no others (can_read_media)
  files        text[] not null default '{}' check (cardinality(files) <= 200),
  author_id    uuid null references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  unique (view_id, campaign_id),
  -- Two DMs who uncover for a group at the same moment make one view
  unique (map_id, group_key),
  foreign key (view_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);
comment on table public.campaign_map_fogs is 'What a group has uncovered of a map, as DM roles edit it; sealed. Written only through save_map_fog.';
create index idx_campaign_map_fogs_campaign on public.campaign_map_fogs (campaign_id, group_key);
create index idx_campaign_map_fogs_author on public.campaign_map_fogs (author_id) where author_id is not null;

-- No row while the group sees nothing
create table public.campaign_map_views (
  id           uuid primary key,
  campaign_id  uuid not null,
  -- Rises only when players see something else, so it tells nothing about other work of the DM
  revision     integer not null check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  ciphertext   bytea not null check (octet_length(ciphertext) in (1024, 4096, 16384, 65536)),
  updated_at   timestamptz not null default now(),
  foreign key (id, campaign_id) references public.campaign_map_fogs (view_id, campaign_id) on delete cascade
);
comment on table public.campaign_map_views is 'What the players of a group see of a map with fog, sealed with the key in the head. Written only through save_map_fog.';
create index idx_campaign_map_views_campaign on public.campaign_map_views (campaign_id);

-- Whether the caller may read the head of a view, and with it the view
create function private.reads_map_view(p_view_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_content c
     where c.id = p_view_id and c.kind = 'map_view'
       and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
  );
$$;
revoke all on function private.reads_map_view(uuid) from public, anon;
grant execute on function private.reads_map_view(uuid) to authenticated;

alter table public.campaign_map_fogs enable row level security;
alter table public.campaign_map_views enable row level security;
revoke all on public.campaign_map_fogs, public.campaign_map_views from anon, authenticated;
grant select on public.campaign_map_fogs, public.campaign_map_views to authenticated;
create policy campaign_map_fogs_select_dm on public.campaign_map_fogs for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));
create policy campaign_map_views_select_readers on public.campaign_map_views for select to authenticated
  using (private.reads_map_view(id));

-- They count into the room of maps, as pieces of drawings do
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_fogs
  for each row execute function private.charge_map_rows();
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_views
  for each row execute function private.charge_map_rows();

-- ------------------------------------------------------------------------------
-- 2. A map takes its views along, so do a party and a character, and a view
--    its pictures
-- ------------------------------------------------------------------------------

-- Deleting a map or a party counts its room before its views go. Whoever
-- deletes one of the views at the same moment locks them the other way round,
-- so the heads are taken first, in the order of lock_fog_map.
create function private.lock_map_views()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.campaign_content c
   where c.id in (select f.view_id from public.campaign_map_fogs f where f.campaign_id = old.campaign_id and (f.map_id = old.id or f.group_key = 'p:' || old.id::text))
   order by c.id for update;
  return old;
end;
$$;
revoke all on function private.lock_map_views() from public;
create trigger lock_map_views
  before delete on public.campaign_content
  for each row when (old.kind in ('map', 'party')) execute function private.lock_map_views();

-- After, not before: a deleted campaign removes map and views in one statement,
-- and a row that is already being deleted must not be deleted again here
create function private.remove_map_views()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_content c
   where c.kind = 'map_view' and c.campaign_id = old.campaign_id
     and c.id in (select f.view_id from public.campaign_map_fogs f where f.campaign_id = old.campaign_id and (f.map_id = old.id or f.group_key = 'p:' || old.id::text));
  return null;
end;
$$;
revoke all on function private.remove_map_views() from public;
create trigger remove_map_views
  after delete on public.campaign_content
  for each row when (old.kind in ('map', 'party')) execute function private.remove_map_views();

-- The same for characters that are deleted or leave the campaign. Someone who
-- leaves with several takes all their views at once, so the heads are locked in
-- the one order here too.
create function private.remove_character_map_views()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_views uuid[];
begin
  v_views := array(
    select f.view_id from public.campaign_map_fogs f
     where f.campaign_id = old.campaign_id and f.group_key like 'c:%'
       and not exists (select 1 from public.characters h where h.campaign_id = old.campaign_id and 'c:' || h.id::text = f.group_key)
  );
  if cardinality(v_views) > 0 then
    perform 1 from public.campaign_content c where c.id = any (v_views) order by c.id for update;
    delete from public.campaign_content c where c.id = any (v_views);
  end if;
  return null;
end;
$$;
revoke all on function private.remove_character_map_views() from public;
create trigger remove_character_map_views
  after delete on public.characters
  for each row when (old.campaign_id is not null) execute function private.remove_character_map_views();
-- Triggers run in the order of their names. This one comes before
-- drop_character_parties and log_character_campaign: those write to the log and
-- hold the campaign's room, and the heads have to be locked before the room,
-- as in lock_map_views.
create trigger close_left_character_map_views
  after update of campaign_id on public.characters
  for each row when (old.campaign_id is not null and old.campaign_id is distinct from new.campaign_id) execute function private.remove_character_map_views();

drop trigger remove_map_files on public.campaign_content;
create trigger remove_map_files
  after delete on public.campaign_content
  for each row when (old.kind in ('map', 'map_view')) execute function private.remove_map_files();

-- Two things a browser must not get wrong. A map with fog stays with DM roles
-- until lift_map_fog. And the head of a view stays with them until its group
-- sees something: a head alone would tell that there is a map. Once shown it
-- may stay so while everything is covered again, those players know the map.
create function private.guard_map_fog()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'map' then
    if exists (select 1 from public.campaign_map_fogs f where f.map_id = new.id) then
      raise exception 'The map has fog' using errcode = '23514', detail = 'map_fog';
    end if;
  elsif not exists (select 1 from public.campaign_map_views w where w.id = new.id) then
    raise exception 'The group sees nothing yet' using errcode = '23514', detail = 'map_view_empty';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_map_fog() from public;
create trigger guard_map_fog
  before update on public.campaign_content
  for each row when (new.kind in ('map', 'map_view') and old.visibility = 'gm' and new.visibility <> 'gm')
  execute function private.guard_map_fog();
-- A new head has no view yet
create trigger guard_new_map_view
  before insert on public.campaign_content
  for each row when (new.kind = 'map_view' and new.visibility <> 'gm')
  execute function private.guard_map_fog();

-- ------------------------------------------------------------------------------
-- 3. Signals: only to those who may read the row. As in
--    20261225010000_document_handover.sql; new in all four: 'map_view'
-- ------------------------------------------------------------------------------
drop trigger broadcast_change on public.campaign_content;
create trigger broadcast_change
  after insert or update on public.campaign_content
  for each row when (new.kind not in ('document', 'document_text', 'document_secret', 'document_place', 'map_view'))
  execute function private.broadcast_change();
drop trigger broadcast_removal on public.campaign_content;
create trigger broadcast_removal
  after delete on public.campaign_content
  for each row when (old.kind not in ('document', 'document_text', 'document_secret', 'document_place', 'map_view'))
  execute function private.broadcast_change();
drop trigger announce_document_change on public.campaign_content;
create trigger announce_document_change
  after insert or update on public.campaign_content
  for each row when (new.kind in ('document', 'document_text', 'document_secret', 'document_place', 'map_view'))
  execute function private.announce_document_change();
drop trigger announce_document_removal on public.campaign_content;
create trigger announce_document_removal
  before delete on public.campaign_content
  for each row when (old.kind in ('document', 'document_text', 'document_secret', 'document_place', 'map_view'))
  execute function private.announce_document_change();

-- DM roles hear of the fog; a player only of views they may read, and only when their own view is another one now
create function private.tell_map_fog(p_campaign_id uuid, p_seen uuid[])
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
    perform realtime.send(jsonb_build_object('table', 'campaign_map_fogs', 'op', 'UPDATE', 'campaign', p_campaign_id), 'change', 'user:' || v_user::text, true);
  end loop;
  for v_user in
    select distinct g.recipient_id
      from public.campaign_content c
      join public.campaign_content_key_grants g on g.content_id = c.id and g.key_version = c.key_version and g.recipient_kind = 'user'
     where c.id = any (p_seen) and c.visibility = 'selected'
  loop
    perform realtime.send(jsonb_build_object('table', 'campaign_map_views', 'op', 'UPDATE', 'campaign', p_campaign_id), 'change', 'user:' || v_user::text, true);
  end loop;
end;
$$;
revoke all on function private.tell_map_fog(uuid, uuid[]) from public;

-- ------------------------------------------------------------------------------
-- 4. What DM roles call
-- ------------------------------------------------------------------------------
alter table private.map_action_counts drop constraint map_action_counts_action_check;
alter table private.map_action_counts add constraint map_action_counts_action_check check (action in ('pieces', 'link', 'copy', 'tidy', 'fog'));

-- Everything that writes fog locks in one order, so no two of them wait for
-- each other: the campaign, the map, new groups, then heads by id. Returns the campaign;
-- one answer for all others, so nobody learns whether a map exists.
create function private.lock_fog_map(p_map_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
begin
  select c.campaign_id into v_campaign from public.campaign_content c
   where c.id = p_map_id and c.kind = 'map' and private.has_campaign_role(c.campaign_id, array['owner', 'co_owner', 'dm']);
  if v_campaign is null then
    raise exception 'Not a map of your campaign' using errcode = '42501';
  end if;
  perform 1 from public.campaigns c where c.id = v_campaign for key share;
  -- Gone while this waited: without its lock nothing below would be in order
  if not found then
    raise exception 'Not a map of your campaign' using errcode = '42501';
  end if;
  -- One save of a map at a time: a deletion waits, or the map is gone here
  perform 1 from public.campaign_content c where c.id = p_map_id for no key update;
  if not found then
    raise exception 'Not a map of your campaign' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = v_campaign and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  return v_campaign;
end;
$$;
revoke all on function private.lock_fog_map(uuid) from public, anon;
grant execute on function private.lock_fog_map(uuid) to authenticated;

-- Stores one step of the fog for up to twelve groups of a map, all or none.
-- [{ view, group, revision, iv, ciphertext, seen }], bytes as base64,
-- `revision` one above the version the step was made from, `group` with the
-- first one only and null afterwards. `seen` is what players get now:
--   null                         as before
--   { "files": [] }              nothing any more
--   { "iv", "ciphertext", "files" }  a new view and all its pictures
-- The server can't read which pictures a view uses, so it remembers `files`:
-- players open those and no others, and what was among them before goes at
-- once. A picture the browser forgot to name is shut, never open.
create function public.save_map_fog(p_map_id uuid, p_groups jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid := private.lock_fog_map(p_map_id);
  v_group jsonb;
  v_seen jsonb;
  v_view uuid;
  v_views uuid[] := '{}';
  v_changed uuid[] := '{}';
  v_revision integer;
  v_before text[];
  v_files text[];
  v_skip text := coalesce(current_setting('campaign_realms.skip_quota_check', true), '');
begin
  if exists (select 1 from public.campaign_content c where c.id = p_map_id and c.visibility <> 'gm') then
    raise exception 'Players can still open the whole map' using errcode = '23514', detail = 'map_visible';
  end if;
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) not between 1 and 12 then
    raise exception 'One to twelve groups' using errcode = '22023';
  end if;
  -- A party being deleted or a character being deleted or leaving right now takes its view along, or is gone here
  perform 1 from public.campaign_content c
   where c.kind = 'party' and c.campaign_id = v_campaign and 'p:' || c.id::text in (select e.value ->> 'group' from jsonb_array_elements(p_groups) e)
   order by c.id for key share;
  perform 1 from public.characters h
   where h.campaign_id = v_campaign and 'c:' || h.id::text in (select e.value ->> 'group' from jsonb_array_elements(p_groups) e)
   order by h.id for share;
  -- As text: what is no id fails below, not here
  perform 1 from public.campaign_content c
   where c.kind = 'map_view' and c.campaign_id = v_campaign and c.id::text in (select e.value ->> 'view' from jsonb_array_elements(p_groups) e)
   order by c.id for key share;
  perform private.count_map_action(v_campaign, 'fog', jsonb_array_length(p_groups), 240);

  -- These rows are counted but never refused for want of room: covering a place
  -- must work in a full campaign too. They stay small (twelve groups a map, two
  -- rows of at most 64 KiB each); pictures are checked when they are uploaded.
  perform set_config('campaign_realms.skip_quota_check', 'on', true);

  for v_group in select value from jsonb_array_elements(p_groups) loop
    if jsonb_typeof(v_group) <> 'object'
       or (select count(*) from jsonb_object_keys(v_group)) <> 6
       or coalesce(jsonb_typeof(v_group -> 'view'), '') <> 'string' or coalesce(jsonb_typeof(v_group -> 'revision'), '') <> 'number'
       or coalesce(jsonb_typeof(v_group -> 'iv'), '') <> 'string' or coalesce(jsonb_typeof(v_group -> 'ciphertext'), '') <> 'string'
       or coalesce(jsonb_typeof(v_group -> 'seen'), '') not in ('null', 'object')
       or (v_group ->> 'view') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or (v_group ->> 'revision') !~ '^[1-9][0-9]{0,8}$'
       or coalesce(jsonb_typeof(v_group -> 'group'), '') <> (case when v_group ->> 'revision' = '1' then 'string' else 'null' end) then
      raise exception 'Not a group' using errcode = '22023';
    end if;
    v_view := (v_group ->> 'view')::uuid;
    v_revision := (v_group ->> 'revision')::integer;
    if v_view = any (v_views) then
      raise exception 'Not a group' using errcode = '22023';
    end if;
    v_views := v_views || v_view;

    if v_revision = 1 then
      perform 1 from public.campaign_content c where c.id = v_view and c.campaign_id = v_campaign and c.kind = 'map_view';
      if not found then
        raise exception 'Not a view of this campaign' using errcode = '22023';
      end if;
      if not exists (select 1 from public.campaign_content c where c.kind = 'party' and c.campaign_id = v_campaign and 'p:' || c.id::text = v_group ->> 'group')
         and not exists (select 1 from public.characters h where h.campaign_id = v_campaign and 'c:' || h.id::text = v_group ->> 'group') then
        raise exception 'Not a group of this campaign' using errcode = '23514', detail = 'map_group_gone';
      end if;
      if (select count(*) from public.campaign_map_fogs f where f.map_id = p_map_id) >= 12 then
        raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'map_groups';
      end if;
      insert into public.campaign_map_fogs (view_id, campaign_id, map_id, group_key, revision, iv, ciphertext, author_id)
      values (v_view, v_campaign, p_map_id, v_group ->> 'group', 1, decode(v_group ->> 'iv', 'base64'), decode(v_group ->> 'ciphertext', 'base64'), (select auth.uid()))
      on conflict do nothing;
    else
      update public.campaign_map_fogs f
         set revision = v_revision, iv = decode(v_group ->> 'iv', 'base64'), ciphertext = decode(v_group ->> 'ciphertext', 'base64'),
             author_id = (select auth.uid()), updated_at = now()
       where f.view_id = v_view and f.map_id = p_map_id and f.revision = v_revision - 1;
    end if;
    if not found then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;

    v_seen := v_group -> 'seen';
    continue when jsonb_typeof(v_seen) = 'null';
    if coalesce(jsonb_typeof(v_seen -> 'files'), '') <> 'array' or jsonb_array_length(v_seen -> 'files') > 200
       or exists (select 1 from jsonb_array_elements(v_seen -> 'files') e where jsonb_typeof(e.value) <> 'string') then
      raise exception 'Not what players see' using errcode = '22023';
    end if;
    v_files := array(select jsonb_array_elements_text(v_seen -> 'files'));
    -- A view must not name pictures its players can't open
    if exists (
      select 1 from unnest(v_files) as k(path)
       where not exists (
         select 1 from public.media_objects m
          where m.bucket_id = 'campaign-maps' and m.object_path = k.path and m.content_id = v_view
            and m.subject_type = 'campaign' and m.subject_id = v_campaign
       )
    ) then
      raise exception 'Not the files of this view' using errcode = '22023';
    end if;
    if v_seen ? 'iv' then
      if (select count(*) from jsonb_object_keys(v_seen)) <> 3
         or coalesce(jsonb_typeof(v_seen -> 'iv'), '') <> 'string' or coalesce(jsonb_typeof(v_seen -> 'ciphertext'), '') <> 'string'
         or cardinality(v_files) = 0 then
        raise exception 'Not what players see' using errcode = '22023';
      end if;
      insert into public.campaign_map_views as w (id, campaign_id, revision, iv, ciphertext)
      values (v_view, v_campaign, 1, decode(v_seen ->> 'iv', 'base64'), decode(v_seen ->> 'ciphertext', 'base64'))
      on conflict (id) do update set revision = w.revision + 1, iv = excluded.iv, ciphertext = excluded.ciphertext, updated_at = now();
    else
      if (select count(*) from jsonb_object_keys(v_seen)) <> 1 or cardinality(v_files) > 0 then
        raise exception 'Not what players see' using errcode = '22023';
      end if;
      delete from public.campaign_map_views w where w.id = v_view;
    end if;
    v_changed := v_changed || v_view;
    select f.files into v_before from public.campaign_map_fogs f where f.view_id = v_view;
    update public.campaign_map_fogs f set files = v_files where f.view_id = v_view;
    with gone as (
      delete from public.media_objects m
       where m.bucket_id = 'campaign-maps' and m.content_id = v_view and m.subject_type = 'campaign' and m.subject_id = v_campaign
         and m.object_path = any (v_before) and m.object_path <> all (v_files)
      returning m.bucket_id, m.object_path
    )
    insert into public.media_removals (bucket_id, object_path) select g.bucket_id, g.object_path from gone g on conflict do nothing;
  end loop;
  perform set_config('campaign_realms.skip_quota_check', v_skip, true);
  perform private.tell_map_fog(v_campaign, v_changed);
end;
$$;
revoke all on function public.save_map_fog(uuid, jsonb) from public, anon;
grant execute on function public.save_map_fog(uuid, jsonb) to authenticated;

-- Takes back pictures of views the caller uploaded for a save that failed, and
-- never one in force: a save whose answer got lost may still run. It holds the
-- heads (key share), so this waits for it and then sees what it named. A save
-- that comes after this finds its pictures gone and is refused.
create function public.take_back_view_files(p_campaign_id uuid, p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_campaign_id is null or not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Not a campaign of yours' using errcode = '42501';
  end if;
  if p_paths is null or cardinality(p_paths) not between 1 and 200 then
    raise exception 'One to 200 files' using errcode = '22023';
  end if;
  perform 1 from public.campaigns c where c.id = p_campaign_id for key share;
  perform 1 from public.campaign_content c
   where c.kind = 'map_view' and c.campaign_id = p_campaign_id
     and c.id in (select m.content_id from public.media_objects m where m.bucket_id = 'campaign-maps' and m.object_path = any (p_paths))
   order by c.id for update;
  -- A statement of its own: it sees what was saved while this waited
  with gone as (
    delete from public.media_objects m
     using public.campaign_content c
     where m.bucket_id = 'campaign-maps' and m.object_path = any (p_paths) and m.uploaded_by = (select auth.uid())
       and m.subject_type = 'campaign' and m.subject_id = p_campaign_id
       and c.id = m.content_id and c.campaign_id = p_campaign_id and c.kind = 'map_view'
       and not exists (select 1 from public.campaign_map_fogs f where f.view_id = c.id and m.object_path = any (f.files))
    returning m.bucket_id, m.object_path
  )
  insert into public.media_removals (bucket_id, object_path) select g.bucket_id, g.object_path from gone g on conflict do nothing;
end;
$$;
revoke all on function public.take_back_view_files(uuid, text[]) from public, anon;
grant execute on function public.take_back_view_files(uuid, text[]) to authenticated;

-- Lifts the fog for all groups and stores the map with the visibility it gets
-- instead, in one step: nobody stands before an empty page, and no view stays
-- behind. The rest as in save_campaign_content, with the caller's rights.
create function public.lift_map_fog(
  p_campaign_id uuid,
  p_map_id uuid,
  p_visibility text,
  p_key_version integer,
  p_revision integer,
  p_iv bytea,
  p_ciphertext bytea,
  p_signature bytea,
  p_grants jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if private.lock_fog_map(p_map_id) is distinct from p_campaign_id then
    raise exception 'Not a map of your campaign' using errcode = '42501';
  end if;
  perform 1 from public.campaign_content c
   where c.id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id) order by c.id for update;
  delete from public.campaign_content c where c.id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id);
  return public.save_campaign_content(p_campaign_id, p_map_id, 'map', p_visibility, p_key_version, p_revision, p_iv, p_ciphertext, p_signature, p_grants);
end;
$$;
revoke all on function public.lift_map_fog(uuid, uuid, text, integer, integer, bytea, bytea, bytea, jsonb) from public, anon;
grant execute on function public.lift_map_fog(uuid, uuid, text, integer, integer, bytea, bytea, bytea, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Files: as in 20261224234000_map_files_of_maps.sql; new: those of a view
--    for whoever may read the view
-- ------------------------------------------------------------------------------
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
              and c.kind in ('map', 'map_view')
              -- Of a view only what is uncovered now, also when a picture was left behind
              and (c.kind = 'map' or exists (select 1 from public.campaign_map_fogs f where f.view_id = c.id and m.object_path = any (f.files)))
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

-- ------------------------------------------------------------------------------
-- 6. Nightly check, as in 20261225020000_map_drawings.sql; new: fog and views
--    count into the room of maps, the sum through a function of its own, so
--    the next table changes only that; and what a broken save of a view left
--    behind goes after a day
-- ------------------------------------------------------------------------------
create function private.map_row_bytes(p_campaign_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(octet_length(r.iv) + octet_length(r.ciphertext)), 0)::bigint from (
    select p.iv, p.ciphertext from public.campaign_map_pieces p where p.campaign_id = p_campaign_id
    union all
    select k.iv, k.ciphertext from public.campaign_map_copies k where k.campaign_id = p_campaign_id
    union all
    select f.iv, f.ciphertext from public.campaign_map_fogs f where f.campaign_id = p_campaign_id
    union all
    select w.iv, w.ciphertext from public.campaign_map_views w where w.campaign_id = p_campaign_id
  ) r;
$$;
revoke all on function private.map_row_bytes(uuid) from public;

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

  -- Heads of views whose fog was never saved. Rows a save holds right now wait for the next night.
  delete from public.campaign_content c
  where c.id in (
    select h.id from public.campaign_content h
    where h.kind = 'map_view' and h.created_at < now() - interval '1 day'
      and not exists (select 1 from public.campaign_map_fogs f where f.view_id = h.id)
    order by h.id for update skip locked
  );

  -- Pictures of a view that are not in force: a save that was broken off, or lost against another DM
  with gone as (
    delete from public.media_objects m
    using public.campaign_map_fogs f
    where m.bucket_id = 'campaign-maps' and m.content_id = f.view_id and m.subject_id = f.campaign_id
      and m.created_at < now() - interval '1 day' and m.object_path <> all (f.files)
    returning m.bucket_id, m.object_path
  )
  insert into public.media_removals (bucket_id, object_path) select g.bucket_id, g.object_path from gone g on conflict do nothing;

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
           + private.map_row_bytes(mu.campaign_id) as total
    from public.campaign_map_usage mu
  ) t
  where u.campaign_id = t.campaign_id
    and u.bytes <> t.total;

  perform set_config('campaign_realms.skip_quota_check', 'off', true);
end;
$$;
revoke all on function private.reconcile_media() from public;
