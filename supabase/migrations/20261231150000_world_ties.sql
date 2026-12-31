-- Places, ranks and memberships of organizations, persons and characters stand
-- in rows of their own beside the entries of the register: kind 'world_ties',
-- at most one an entry for every member and one for DM roles. The server
-- learns neither whose they are nor what they name (the policies of
-- campaign_content hold as for every kind: DM roles write, members read
-- 'party' only). Additive: the release before leaves the rows alone.

-- The list of kinds as it stands, with 'world_ties': other packages add kinds of their own meanwhile
do $$
declare
  v_kinds text[];
begin
  select array_agg(m[1]) into v_kinds
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
   where c.conrelid = 'public.campaign_content'::regclass and c.conname = 'campaign_content_kind_check';
  if coalesce(cardinality(v_kinds), 0) < 43 then
    raise exception 'campaign_content_kind_check not found as expected';
  end if;
  if 'world_ties' = any (v_kinds) then
    return;
  end if;
  alter table public.campaign_content drop constraint campaign_content_kind_check;
  execute 'alter table public.campaign_content add constraint campaign_content_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(v_kinds || 'world_ties'::text) as k) || '))';
end;
$$;

alter table public.campaign_content add constraint campaign_content_world_ties_scope check (kind <> 'world_ties' or visibility in ('party', 'gm'));
