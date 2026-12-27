-- Figures on maps (plan 20261227_plan_map_figures.md, section 5).
--
-- - The head of a board is campaign content of kind 'map_board' (DM roles only), written once: the map and the key of the
--   board. As with drawn maps it never changes, so it tells players nothing about later work.
-- - campaign_map_boards: all figures of a map, for DM roles.
-- - campaign_map_figures: what players see of them, one row per map without fog or per view of a map with fog.
-- - campaign_map_moves: where a player put the figure of their own character, until a DM role's browser has taken it over.
-- - DM roles write only through save_map_board, players only through move_map_figure.
-- Additive: the release before runs on. If it saves fog alone, the group's figures are hidden until a newer page stores
-- them again; it can never leave a figure in sight on a covered place.

-- Kind list as in 20261225090000_map_fog.sql; new: 'map_board'
alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret', 'quest_veil', 'text_fragment', 'quest_settings', 'world_secret', 'language', 'encounter_report',
  'quest_board', 'whereabouts', 'encounter_note', 'text_item_notes',
  'document', 'document_text', 'document_secret', 'document_place',
  'map', 'map_secret', 'map_drawing', 'map_view', 'map_board'
));
alter table public.campaign_content add constraint campaign_content_map_board_gm check (kind <> 'map_board' or visibility = 'gm');

create table public.campaign_map_boards (
  id           uuid primary key,
  campaign_id  uuid not null,
  -- No reference: remove_map_views finds the head by it after the map is gone
  map_id       uuid not null unique,
  revision     integer not null check (revision > 0),
  iv           bytea not null check (octet_length(iv) = 12),
  ciphertext   bytea not null check (octet_length(ciphertext) in (4096, 16384, 65536)),
  author_id    uuid null references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  foreign key (id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);
create index idx_campaign_map_boards_campaign on public.campaign_map_boards (campaign_id);
create index idx_campaign_map_boards_author on public.campaign_map_boards (author_id) where author_id is not null;

create table public.campaign_map_figures (
  -- The map, or the head of the group's view while it has fog
  sheet_id      uuid primary key,
  campaign_id   uuid not null,
  -- Number of the key of the view it is sealed with (ViewHead.first); 0 for a map without fog
  key_number    integer not null default 0 check (key_number between 0 and 99999),
  -- Rises only when players see something else
  revision      integer not null check (revision > 0),
  iv            bytea not null check (octet_length(iv) = 12),
  ciphertext    bytea not null check (octet_length(ciphertext) in (4096, 16384, 65536)),
  updated_at    timestamptz not null default now(),
  -- No column here may change unless players see something else: they read this row
  foreign key (sheet_id, campaign_id) references public.campaign_content (id, campaign_id) on delete cascade
);
create index idx_campaign_map_figures_campaign on public.campaign_map_figures (campaign_id);

-- The fog the copy of this group was made for; null: it has none. Here and not beside the copy, because only DM roles read this table
alter table public.campaign_map_fogs add column figures_revision integer null check (figures_revision > 0);

create table public.campaign_map_moves (
  sheet_id      uuid not null references public.campaign_map_figures (sheet_id) on delete cascade,
  character_id  uuid not null references public.characters (id) on delete cascade,
  campaign_id   uuid not null references public.campaigns (id) on delete cascade,
  -- New with every move: whoever takes one over names it, so a later one stays
  move_id       uuid not null default gen_random_uuid(),
  key_number    integer not null default 0 check (key_number between 0 and 99999),
  iv            bytea not null check (octet_length(iv) = 12),
  ciphertext    bytea not null check (octet_length(ciphertext) in (272, 1024)),
  moved_at      timestamptz not null default now(),
  primary key (sheet_id, character_id)
);
create index idx_campaign_map_moves_character on public.campaign_map_moves (character_id);
create index idx_campaign_map_moves_campaign on public.campaign_map_moves (campaign_id);

create function private.reads_map_figures(p_sheet_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaign_map_figures g
      join public.campaign_content c on c.id = g.sheet_id
     where g.sheet_id = p_sheet_id
       and (private.has_campaign_role(g.campaign_id, array['owner', 'co_owner', 'dm'])
            or (c.kind = 'map' and not exists (select 1 from public.campaign_map_fogs f where f.map_id = c.id)
                and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version))
            or (c.kind = 'map_view' and private.reads_map_view(c.id)
                and exists (select 1 from public.campaign_map_fogs f where f.view_id = c.id and f.revision = f.figures_revision)))
  );
$$;
revoke all on function private.reads_map_figures(uuid) from public, anon;
grant execute on function private.reads_map_figures(uuid) to authenticated;

alter table public.campaign_map_boards enable row level security;
alter table public.campaign_map_figures enable row level security;
alter table public.campaign_map_moves enable row level security;
revoke all on public.campaign_map_boards, public.campaign_map_figures, public.campaign_map_moves from anon, authenticated;
grant select on public.campaign_map_boards, public.campaign_map_figures, public.campaign_map_moves to authenticated;
create policy campaign_map_boards_select_dm on public.campaign_map_boards for select to authenticated
  using (private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm']));
create policy campaign_map_figures_select_readers on public.campaign_map_figures for select to authenticated
  using (private.reads_map_figures(sheet_id));
create policy campaign_map_moves_select_readers on public.campaign_map_moves for select to authenticated
  using (private.reads_map_figures(sheet_id));

-- They count into the room of maps, never refused for want of it (bounded: one board and at most twelve copies a map,
-- 64 KiB each, one move of at most 1036 bytes per character and copy)
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_boards
  for each row execute function private.charge_map_rows();
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_figures
  for each row execute function private.charge_map_rows();
create trigger charge_map_rows
  after insert or delete or update of iv, ciphertext on public.campaign_map_moves
  for each row execute function private.charge_map_rows();
create or replace function private.map_row_bytes(p_campaign_id uuid)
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
    union all
    select b.iv, b.ciphertext from public.campaign_map_boards b where b.campaign_id = p_campaign_id
    union all
    select g.iv, g.ciphertext from public.campaign_map_figures g where g.campaign_id = p_campaign_id
    union all
    select m.iv, m.ciphertext from public.campaign_map_moves m where m.campaign_id = p_campaign_id
  ) r;
$$;

-- Signals of the head go to DM roles only, as those of a view
drop trigger broadcast_change on public.campaign_content;
create trigger broadcast_change
  after insert or update on public.campaign_content
  for each row when (new.kind not in ('document', 'document_text', 'document_secret', 'document_place', 'map_view', 'map_board'))
  execute function private.broadcast_change();
drop trigger broadcast_removal on public.campaign_content;
create trigger broadcast_removal
  after delete on public.campaign_content
  for each row when (old.kind not in ('document', 'document_text', 'document_secret', 'document_place', 'map_view', 'map_board'))
  execute function private.broadcast_change();
drop trigger announce_document_change on public.campaign_content;
create trigger announce_document_change
  after insert or update on public.campaign_content
  for each row when (new.kind in ('document', 'document_text', 'document_secret', 'document_place', 'map_view', 'map_board'))
  execute function private.announce_document_change();
drop trigger announce_document_removal on public.campaign_content;
create trigger announce_document_removal
  before delete on public.campaign_content
  for each row when (old.kind in ('document', 'document_text', 'document_secret', 'document_place', 'map_view', 'map_board'))
  execute function private.announce_document_change();

-- DM roles hear of every step; a player only of the copies in p_seen, and only who reads them now
create function private.tell_map_board(p_campaign_id uuid, p_seen uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  for v_user in
    select c.owner_id from public.campaigns c where c.id = p_campaign_id
    union
    select m.user_id from public.campaign_members m where m.campaign_id = p_campaign_id and m.role in ('co_owner', 'dm')
  loop
    continue when v_user is null;
    perform realtime.send(jsonb_build_object('table', 'campaign_map_boards', 'op', 'UPDATE', 'campaign', p_campaign_id), 'change', 'user:' || v_user::text, true);
  end loop;
  for v_user in
    select distinct m.user_id
      from public.campaign_members m
      join public.campaign_content c on c.campaign_id = m.campaign_id and c.id = any (p_seen)
     where m.campaign_id = p_campaign_id and m.role in ('player', 'guest')
       and (c.visibility = 'party' or (c.visibility = 'selected' and exists (
         select 1 from public.campaign_content_key_grants g
          where g.content_id = c.id and g.key_version = c.key_version and g.recipient_kind = 'user' and g.recipient_id = m.user_id)))
       and (c.kind = 'map' or exists (select 1 from public.campaign_map_fogs f where f.view_id = c.id and private.plays_in_group(p_campaign_id, m.user_id, f.group_key)))
  loop
    perform realtime.send(jsonb_build_object('table', 'campaign_map_figures', 'op', 'UPDATE', 'campaign', p_campaign_id), 'change', 'user:' || v_user::text, true);
  end loop;
end;
$$;
revoke all on function private.tell_map_board(uuid, uuid[]) from public;

-- The first fog of a map ends the copy of the whole map, whoever stores it (an older page knows nothing of figures).
-- Open moves on it: save_map_board refuses before; with an older page they are lost, the figures are not.
create function private.drop_map_figures() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.campaign_map_figures g where g.sheet_id = new.map_id;
  return null;
end;
$$;
revoke all on function private.drop_map_figures() from public;
create trigger drop_map_figures after insert on public.campaign_map_fogs for each row execute function private.drop_map_figures();

-- One order of locks for everything that saves or lifts fog, with figures or without (also from older pages, which call
-- the same functions): the map, the parties and characters its fog is for, the heads of their views, all copies, the
-- characters with moves on them, each by id. Whoever deletes a party or leaves takes the same way: party or character, heads,
-- copies. A player's move holds its copy for share before it takes its character and writes, so it is through before a save
-- starts or waits until it is done.
create or replace function private.lock_fog_map(p_map_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  -- New: whose fog it is, before anything that goes with them
  perform 1 from public.campaign_content c
   where c.kind = 'party' and c.campaign_id = v_campaign and 'p:' || c.id::text in (select f.group_key from public.campaign_map_fogs f where f.map_id = p_map_id)
   order by c.id for key share;
  perform 1 from public.characters h
   where h.campaign_id = v_campaign and 'c:' || h.id::text in (select f.group_key from public.campaign_map_fogs f where f.map_id = p_map_id)
   order by h.id for share;
  perform 1 from public.campaign_content c
   where c.id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id)
   order by c.id for key share;
  -- New: the copies
  perform 1 from public.campaign_map_figures g
   where g.sheet_id = p_map_id or g.sheet_id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id)
   order by g.sheet_id for update;
  -- New: whose moves lie on them. A character that leaves right now takes its moves along first, or waits: otherwise it
  -- holds a move and waits for the room of maps, while the save holds that and waits for the move
  perform 1 from public.characters h
   where h.id in (select m.character_id from public.campaign_map_moves m
                   where m.sheet_id = p_map_id or m.sheet_id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id))
   order by h.id for share;
  return v_campaign;
end;
$$;

-- Moves of a character that leaves, becomes an NPC or gets another owner
create function private.drop_map_moves() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.campaign_map_moves m where m.character_id = new.id;
  return null;
end;
$$;
revoke all on function private.drop_map_moves() from public;
create trigger drop_map_moves after update of campaign_id, owner_id, kind on public.characters
  for each row when (old.campaign_id is distinct from new.campaign_id or old.owner_id is distinct from new.owner_id or old.kind is distinct from new.kind)
  execute function private.drop_map_moves();

-- Lifting the fog. p_drop_moves: open moves of players go with the views; false: 409 (detail 'open_moves') while there are
-- any, so that they can be taken over first. A page of this release says false once and true at its second try, or
-- somebody who keeps dragging could hold the fog in place. Older pages don't know the question and never fail for it.
-- The old function goes in the same step: two with the same first parameters would leave open which one is meant.
drop function public.lift_map_fog(uuid, uuid, text, integer, integer, bytea, bytea, bytea, jsonb);
create function public.lift_map_fog(p_campaign_id uuid, p_map_id uuid, p_visibility text, p_key_version integer, p_revision integer, p_iv bytea, p_ciphertext bytea, p_signature bytea,
  p_grants jsonb default '[]'::jsonb, p_drop_moves boolean default true)
returns integer language plpgsql security invoker set search_path = '' as $$
begin
  if private.lock_fog_map(p_map_id) is distinct from p_campaign_id then
    raise exception 'Not a map of your campaign' using errcode = '42501';
  end if;
  if p_drop_moves is not true and exists (
    select 1 from public.campaign_map_moves m join public.campaign_map_fogs f on f.view_id = m.sheet_id where f.map_id = p_map_id
  ) then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'open_moves';
  end if;
  perform 1 from public.campaign_content c
   where c.id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id) order by c.id for update;
  delete from public.campaign_content c where c.id in (select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id);
  return public.save_campaign_content(p_campaign_id, p_map_id, 'map', p_visibility, p_key_version, p_revision, p_iv, p_ciphertext, p_signature, p_grants);
end;
$$;
revoke all on function public.lift_map_fog(uuid, uuid, text, integer, integer, bytea, bytea, bytea, jsonb, boolean) from public, anon;
grant execute on function public.lift_map_fog(uuid, uuid, text, integer, integer, bytea, bytea, bytea, jsonb, boolean) to authenticated;
-- A deleted map takes the head of its board along. Function as in 20261225090000_map_fog.sql, with the last statement new
create or replace function private.remove_map_views()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_content c
   where c.kind = 'map_view' and c.campaign_id = old.campaign_id
     and c.id in (select f.view_id from public.campaign_map_fogs f where f.campaign_id = old.campaign_id and (f.map_id = old.id or f.group_key = 'p:' || old.id::text));
  delete from public.campaign_content c
   where c.kind = 'map_board' and c.campaign_id = old.campaign_id
     and c.id in (select b.id from public.campaign_map_boards b where b.campaign_id = old.campaign_id and b.map_id = old.id);
  return null;
end;
$$;

-- Nightly run as in 20261225090000_map_fog.sql, new: heads of boards that never got one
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
  -- The same for boards that lost against another DM's first figure
  delete from public.campaign_content c
  where c.id in (
    select h.id from public.campaign_content h
    where h.kind = 'map_board' and h.created_at < now() - interval '1 day'
      and not exists (select 1 from public.campaign_map_boards b where b.id = h.id)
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

-- New: 'board' (DM roles, 240 a minute) and 'move' (players, 60 a minute)
alter table private.map_action_counts drop constraint map_action_counts_action_check;
alter table private.map_action_counts add constraint map_action_counts_action_check check (action in ('pieces', 'link', 'copy', 'tidy', 'fog', 'board', 'move'));

-- p_board  { id, revision, iv, ciphertext }  the next state of all figures, `revision` one above the one it was made from.
--          Every save brings one, also a stroke of the fog: whoever made a copy from older figures or cards gets a 409
-- p_copies [{ sheet, fog, seen }]            every view of the map, or the map itself without fog; one missing: 409.
--          `fog`: revision of the group's fog after this step, null on a map without fog;
--          `seen`: null as before (there has to be one), {} none, whether there was one or not,
--                  { key, iv, ciphertext } new
-- p_taken  [{ sheet, character, move }]      moves of players this state holds or refuses; one of them gone: 409, because
--          somebody else took it over, and a later one may be in the state already. Never null
-- p_drop_moves  true: moves that hang on a copy this step takes away go with it; false: 409 (detail 'open_moves').
--          The browser says true from its second try on, so nobody can hold up covering a map by dragging
-- p_fog    null or what save_map_fog takes: stroke and figures in one step
create function public.save_map_board(p_map_id uuid, p_board jsonb, p_copies jsonb, p_taken jsonb default '[]', p_fog jsonb default null, p_drop_moves boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_campaign uuid := private.lock_fog_map(p_map_id);
  v_board uuid;
  v_revision integer;
  v_copy jsonb;
  v_sheet uuid;
  v_changed uuid[] := '{}';
  v_sheets uuid[];
  v_skip text := coalesce(current_setting('campaign_realms.skip_quota_check', true), '');
  c_id constant text := '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
begin
  if p_board is null or jsonb_typeof(p_board) <> 'object' or (select count(*) from jsonb_object_keys(p_board)) <> 4
     or coalesce(jsonb_typeof(p_board -> 'id'), '') <> 'string' or coalesce(jsonb_typeof(p_board -> 'revision'), '') <> 'number'
     or coalesce(jsonb_typeof(p_board -> 'iv'), '') <> 'string' or coalesce(jsonb_typeof(p_board -> 'ciphertext'), '') <> 'string'
     or (p_board ->> 'id') !~ c_id or (p_board ->> 'revision') !~ '^[1-9][0-9]{0,8}$' then
    raise exception 'Not a board' using errcode = '22023';
  end if;
  if p_copies is null or jsonb_typeof(p_copies) <> 'array' or jsonb_array_length(p_copies) not between 1 and 12 then
    raise exception 'One to twelve copies' using errcode = '22023';
  end if;
  for v_copy in select value from jsonb_array_elements(p_copies) loop
    if jsonb_typeof(v_copy) <> 'object' or (select count(*) from jsonb_object_keys(v_copy)) <> 3
       or coalesce(jsonb_typeof(v_copy -> 'sheet'), '') <> 'string' or coalesce(jsonb_typeof(v_copy -> 'fog'), '') not in ('null', 'number')
       or coalesce(jsonb_typeof(v_copy -> 'seen'), '') not in ('null', 'object')
       or (v_copy ->> 'sheet') !~ c_id or coalesce(v_copy ->> 'fog', '1') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'Not a copy' using errcode = '22023';
    end if;
    continue when v_copy -> 'seen' in ('null', '{}');
    if (select count(*) from jsonb_object_keys(v_copy -> 'seen')) <> 3
       or coalesce(jsonb_typeof(v_copy -> 'seen' -> 'key'), '') <> 'number' or coalesce(jsonb_typeof(v_copy -> 'seen' -> 'iv'), '') <> 'string'
       or coalesce(jsonb_typeof(v_copy -> 'seen' -> 'ciphertext'), '') <> 'string' or (v_copy -> 'seen' ->> 'key') !~ '^(0|[1-9][0-9]{0,4})$' then
      raise exception 'Not what players see' using errcode = '22023';
    end if;
  end loop;
  -- Null too: without the moves it names, a state would silently undo them
  if p_taken is null or jsonb_typeof(p_taken) <> 'array' or jsonb_array_length(p_taken) > 500 then
    raise exception 'Not a list of moves' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_taken) t
     where case when jsonb_typeof(t.value) = 'object' then (select count(*) from jsonb_object_keys(t.value)) <> 3
       or coalesce(t.value ->> 'sheet', '') !~ c_id or coalesce(t.value ->> 'character', '') !~ c_id or coalesce(t.value ->> 'move', '') !~ c_id else true end
  ) then
    raise exception 'Not a move' using errcode = '22023';
  end if;
  perform private.count_map_action(v_campaign, 'board', 1, 240);
  -- lock_fog_map holds all copies and the characters with moves, so no move comes or goes from here on
  if (select count(*) from jsonb_array_elements(p_taken) t join public.campaign_map_moves m
        on m.campaign_id = v_campaign and m.sheet_id = (t.value ->> 'sheet')::uuid and m.character_id = (t.value ->> 'character')::uuid and m.move_id = (t.value ->> 'move')::uuid
      where m.sheet_id = p_map_id or exists (select 1 from public.campaign_map_fogs f where f.view_id = m.sheet_id and f.map_id = p_map_id)) <> jsonb_array_length(p_taken) then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'moves_changed';
  end if;
  -- The first fog ends the copy of the whole map (trigger), and its moves with it
  if p_fog is not null then
    if p_drop_moves is not true and exists (
      select 1 from public.campaign_map_moves m where m.sheet_id = p_map_id
        and not exists (select 1 from jsonb_array_elements(p_taken) t where (t.value ->> 'move')::uuid = m.move_id)
    ) then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'open_moves';
    end if;
    -- Locks the characters of its groups, so nothing may be counted before
    perform public.save_map_fog(p_map_id, p_fog);
  end if;
  -- A later move of the same character has another id and stays
  delete from public.campaign_map_moves m using jsonb_array_elements(p_taken) t
   where m.campaign_id = v_campaign and m.sheet_id = (t.value ->> 'sheet')::uuid
     and m.character_id = (t.value ->> 'character')::uuid and m.move_id = (t.value ->> 'move')::uuid
     and (m.sheet_id = p_map_id or exists (select 1 from public.campaign_map_fogs f where f.view_id = m.sheet_id and f.map_id = p_map_id));
  v_board := (p_board ->> 'id')::uuid;
  v_revision := (p_board ->> 'revision')::integer;
  perform set_config('campaign_realms.skip_quota_check', 'on', true);
  if v_revision = 1 then
    perform 1 from public.campaign_content c where c.id = v_board and c.campaign_id = v_campaign and c.kind = 'map_board';
    if not found then raise exception 'Not a board of this campaign' using errcode = '22023'; end if;
    insert into public.campaign_map_boards (id, campaign_id, map_id, revision, iv, ciphertext, author_id)
    values (v_board, v_campaign, p_map_id, 1, decode(p_board ->> 'iv', 'base64'), decode(p_board ->> 'ciphertext', 'base64'), (select auth.uid()))
    on conflict do nothing;
  else
    update public.campaign_map_boards b
       set revision = v_revision, iv = decode(p_board ->> 'iv', 'base64'), ciphertext = decode(p_board ->> 'ciphertext', 'base64'),
           author_id = (select auth.uid()), updated_at = now()
     where b.id = v_board and b.map_id = p_map_id and b.revision = v_revision - 1;
  end if;
  if not found then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;

  -- After the fog of this step: a group another DM role added in the meantime must not keep what is taken from the others.
  -- lock_fog_map lets one save of a map through at a time, so the list can't grow below.
  v_sheets := array(select f.view_id from public.campaign_map_fogs f where f.map_id = p_map_id);
  if cardinality(v_sheets) = 0 then v_sheets := array[p_map_id]; end if;
  if (select array_agg((e.value ->> 'sheet')::uuid order by (e.value ->> 'sheet')::uuid) from jsonb_array_elements(p_copies) e)
     is distinct from (select array_agg(s.id order by s.id) from unnest(v_sheets) as s(id)) then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;

  for v_copy in select value from jsonb_array_elements(p_copies) order by value ->> 'sheet' loop
    v_sheet := (v_copy ->> 'sheet')::uuid;
    if v_sheet = p_map_id then
      if v_copy ->> 'fog' is not null then raise exception 'Not a copy' using errcode = '22023'; end if;
    elsif not exists (select 1 from public.campaign_map_fogs f where f.view_id = v_sheet and f.revision = (v_copy ->> 'fog')::integer) then
      raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
    end if;
    if jsonb_typeof(v_copy -> 'seen') = 'null' then
      -- The players' row stays untouched, down to its xmin
      perform 1 from public.campaign_map_figures g where g.sheet_id = v_sheet;
      if not found then raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict'; end if;
    elsif v_copy -> 'seen' ? 'iv' then
      insert into public.campaign_map_figures as g (sheet_id, campaign_id, key_number, revision, iv, ciphertext)
      values (v_sheet, v_campaign, (v_copy -> 'seen' ->> 'key')::integer, 1, decode(v_copy -> 'seen' ->> 'iv', 'base64'), decode(v_copy -> 'seen' ->> 'ciphertext', 'base64'))
      on conflict (sheet_id) do update
        set key_number = excluded.key_number, revision = g.revision + 1, iv = excluded.iv, ciphertext = excluded.ciphertext, updated_at = now();
      v_changed := v_changed || v_sheet;
    else
      perform 1 from public.campaign_map_figures g where g.sheet_id = v_sheet;
      if found then
        if p_drop_moves is not true and exists (select 1 from public.campaign_map_moves m where m.sheet_id = v_sheet) then
          raise exception 'revision_conflict' using errcode = '40001', detail = 'open_moves';
        end if;
        delete from public.campaign_map_figures g where g.sheet_id = v_sheet;
        v_changed := v_changed || v_sheet;
      end if;
    end if;
    if v_sheet <> p_map_id then
      update public.campaign_map_fogs f
         set figures_revision = case when jsonb_typeof(v_copy -> 'seen') = 'null' or v_copy -> 'seen' ? 'iv' then f.revision end
       where f.view_id = v_sheet;
    end if;
  end loop;

  perform set_config('campaign_realms.skip_quota_check', v_skip, true);
  -- DM roles always; players only of the copies in v_changed, on their own topics, and only who reads them now
  perform private.tell_map_board(v_campaign, v_changed);
end;
$$;
revoke all on function public.save_map_board(uuid, jsonb, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_map_board(uuid, jsonb, jsonb, jsonb, jsonb, boolean) to authenticated;

-- A player puts the figure of their own character somewhere. One answer for everything that isn't theirs, so nobody
-- learns whether a map, a copy or a character exists. Whether the figure is on this copy and the spot is open only the
-- readers can see (playerMayMove); the server can't.
create function public.move_map_figure(p_sheet_id uuid, p_character_id uuid, p_key_number integer, p_iv bytea, p_ciphertext bytea)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_campaign uuid;
  v_move uuid := gen_random_uuid();
  v_skip text := coalesce(current_setting('campaign_realms.skip_quota_check', true), '');
begin
  -- First the copy, as every save does; then the character. `for share`, not `for key share`: leaving, becoming an NPC
  -- and a new owner change no key and would pass it. They wait now, and their trigger finds this move.
  select g.campaign_id into v_campaign from public.campaign_map_figures g where g.sheet_id = p_sheet_id for share;
  perform 1 from public.characters h
   where h.id = p_character_id and h.campaign_id = v_campaign and h.kind = 'pc' and h.owner_id = (select auth.uid()) for share;
  -- Asked after both locks: what changed while this waited counts
  if not found or not private.reads_map_figures(p_sheet_id) then
    raise exception 'Not a figure of yours' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = v_campaign and (c.is_suspended or c.is_archived)) then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  perform private.count_map_action(v_campaign, 'move', 1, 60);
  -- Counted, never refused for want of room, as in save_map_board
  perform set_config('campaign_realms.skip_quota_check', 'on', true);
  insert into public.campaign_map_moves as m (sheet_id, character_id, campaign_id, move_id, key_number, iv, ciphertext)
  values (p_sheet_id, p_character_id, v_campaign, v_move, p_key_number, p_iv, p_ciphertext)
  on conflict (sheet_id, character_id) do update set move_id = excluded.move_id, key_number = excluded.key_number, iv = excluded.iv, ciphertext = excluded.ciphertext, moved_at = now();
  perform set_config('campaign_realms.skip_quota_check', v_skip, true);
  -- To DM roles and whoever reads this copy now
  perform private.tell_map_board(v_campaign, array[p_sheet_id]);
  return v_move;
end;
$$;
revoke all on function public.move_map_figure(uuid, uuid, integer, bytea, bytea) from public, anon;
grant execute on function public.move_map_figure(uuid, uuid, integer, bytea, bytea) to authenticated;
