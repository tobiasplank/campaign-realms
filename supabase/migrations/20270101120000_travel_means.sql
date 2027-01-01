-- Means of travel a campaign makes up itself (plan 10, step 1b): one row each,
-- kind 'travel_means'. DM roles write; a row is 'gm' until a DM lets players
-- choose it, then 'party'. The policies of campaign_content hold as for every
-- kind, so members learn nothing of a 'gm' row, not even that there is one.
-- Taking it back makes it 'gm' again under a new key: save_campaign_content
-- removes the old key and the versions sealed with it. Additive: the release
-- before leaves the rows alone.

-- The list of kinds as it stands, with 'travel_means': other packages add kinds of their own meanwhile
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
  if 'travel_means' = any (v_kinds) then
    return;
  end if;
  alter table public.campaign_content drop constraint campaign_content_kind_check;
  execute 'alter table public.campaign_content add constraint campaign_content_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(v_kinds || 'travel_means'::text) as k) || '))';
end;
$$;

alter table public.campaign_content add constraint campaign_content_travel_means_scope check (kind <> 'travel_means' or visibility in ('party', 'gm'));
