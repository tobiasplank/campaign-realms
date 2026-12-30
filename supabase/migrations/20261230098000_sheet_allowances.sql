-- What DM roles allow on a character's sheet although the check reports it
-- (documentation/rules/characters.md): campaign content of kind
-- 'sheet_allowance', one row per character under the character's id. DM roles
-- write it, its key goes to them and to the member who plays the character.
-- The server learns that a DM allowed something and when, never what.
-- Additive: the release before leaves the rows alone.

-- The list of kinds as it stands, with 'sheet_allowance': other packages add kinds of their own meanwhile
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
  if 'sheet_allowance' = any (v_kinds) then
    return;
  end if;
  alter table public.campaign_content drop constraint campaign_content_kind_check;
  execute 'alter table public.campaign_content add constraint campaign_content_kind_check check (kind in ('
    || (select string_agg(quote_literal(k), ', ') from unnest(v_kinds || 'sheet_allowance'::text) as k) || '))';
end;
$$;
alter table public.campaign_content add constraint campaign_content_sheet_allowance_selected check (kind <> 'sheet_allowance' or visibility = 'selected');

-- The row stands under the id of a character of the same campaign. The lock
-- lets nobody take the character out while the row is written.
create function private.check_sheet_allowance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.characters ch where ch.id = new.id and ch.campaign_id = new.campaign_id for share;
  if not found then
    raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
  end if;
  return null;
end;
$$;
revoke all on function private.check_sheet_allowance() from public, anon, authenticated;
create trigger check_sheet_allowance
  after insert on public.campaign_content
  for each row when (new.kind = 'sheet_allowance')
  execute function private.check_sheet_allowance();

-- It goes with the character, and with the member who played it: a new owner has no key for it
create function private.remove_sheet_allowance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.campaign_content c where c.id = old.id and c.kind = 'sheet_allowance';
  return null;
end;
$$;
revoke all on function private.remove_sheet_allowance() from public, anon, authenticated;
create trigger remove_sheet_allowance_deleted
  after delete on public.characters
  for each row execute function private.remove_sheet_allowance();
create trigger remove_sheet_allowance_moved
  after update of campaign_id, owner_id on public.characters
  for each row when (old.campaign_id is distinct from new.campaign_id or old.owner_id is distinct from new.owner_id)
  execute function private.remove_sheet_allowance();
