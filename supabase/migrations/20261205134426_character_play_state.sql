-- =============================================================================
-- Play state of characters (interactive character sheet)
--
-- A fourth encrypted section `state` holds what changes during play: current
-- and temporary hit points, death saves, expended spell slots, hit dice and
-- feature uses, and the player's own trackers. It is kept apart from `sheet`
-- so playing never changes the sheet a DM approved.
--
-- - Only the owner holds a key for it (no campaign grants yet).
-- - It has no revision history: old play states are worthless and would
--   only fill the revision table.
-- - The rate limit of one save per second per section still applies; clients
--   debounce their saves.
-- =============================================================================

alter table public.character_sections drop constraint character_sections_section_check;
alter table public.character_sections add constraint character_sections_section_check
  check (section = any (array['card', 'sheet', 'story', 'state']));

alter table public.character_key_grants drop constraint character_key_grants_section_check;
alter table public.character_key_grants add constraint character_key_grants_section_check
  check (section = any (array['card', 'sheet', 'story', 'state']));

create or replace function private.prepare_character_section()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_character public.characters;
  v_keep integer;
begin
  select c.* into v_character
  from public.characters c
  where c.id = new.character_id;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;

  if new.key_version <> v_character.key_version then
    raise exception 'Section key version must match the character' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.revision <> 1 then
      raise exception 'A new section starts at revision 1' using errcode = '23514';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.character_id is distinct from old.character_id or new.section is distinct from old.section then
    raise exception 'Sections can''t move' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict'
      using errcode = '40001', detail = 'expected ' || (old.revision + 1);
  end if;
  if old.updated_at > now() - interval '1 second' then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;
  new.updated_at := now();

  -- The play state changes all the time and keeps no history
  if v_character.status = 'complete' and old.section <> 'state' then
    insert into public.character_section_revisions
      (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature, saved_at)
    values
      (old.character_id, old.owner_id, old.section, old.key_version, old.revision, old.iv, old.ciphertext,
       old.owner_signature, old.updated_at);

    v_keep := greatest((private.current_plan_limits()).max_revisions_per_item - 1, 0);
    delete from public.character_section_revisions r
    where r.character_id = old.character_id
      and r.section = old.section
      and r.revision <= new.revision - 1 - v_keep;
  end if;

  return new;
end;
$function$;
