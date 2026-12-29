-- Albums of the DM's pictures (documentation/20261229_plan_picture_albums.md,
-- step 2): one more kind of campaign content, sealed for DM roles, one row per
-- campaign like the queue. The server learns kind, size and time of the row,
-- never names or which picture is where. Releases before this one don't know
-- the kind and leave it alone.

-- The kind joins whatever list is in force, so the order of merges doesn't matter
do $$
declare
  v_kinds text[];
begin
  select array_agg(m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.campaign_content'::regclass and c.conname = 'campaign_content_kind_check';
  if coalesce(cardinality(v_kinds), 0) < 44 then
    raise exception 'campaign_content_kind_check not found as expected';
  end if;
  if not 'picture_albums' = any (v_kinds) then
    alter table public.campaign_content drop constraint campaign_content_kind_check;
    execute 'alter table public.campaign_content add constraint campaign_content_kind_check check (kind in ('
      || (select string_agg(quote_literal(k), ', ') from unnest(v_kinds || 'picture_albums'::text) as k) || '))';
  end if;
end;
$$;

-- Like pictures and queue: DM roles only
alter table public.campaign_content drop constraint if exists campaign_content_albums_scope;
alter table public.campaign_content
  add constraint campaign_content_albums_scope check (kind <> 'picture_albums' or visibility = 'gm');

-- One row per campaign: of two DMs who create it at the same moment the second reads the first's
create unique index if not exists campaign_content_one_albums on public.campaign_content (campaign_id) where kind = 'picture_albums';
