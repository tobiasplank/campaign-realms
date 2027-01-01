-- ==============================================================================
-- Migration: 20270103120000_leave_while_waiting.sql
--   A character handed over and not opened by its new owner since leaves its
--   campaign like any other: when a DM role releases it, when its owner leaves
--   or is removed, and when the campaign is deleted. handover_from stays, so
--   the new owner's browser still knows whose signature it checks; it takes
--   the character over outside of the campaign then (rekey_character).
--
--   An older release reads such a character as before and asks to load the
--   page again; nothing is lost by it.
-- ==============================================================================

begin;

-- As in 20261214180000_character_handover.sql. Inside its campaign a waiting
-- character is taken over by finish_character_handover alone, which keeps it there
create or replace function private.block_rekey_during_handover()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.handover_from is not null and old.campaign_id is not null and new.campaign_id is null
     and new.key_version is distinct from old.key_version then
    raise exception 'The new owner takes the character over first' using errcode = '23514', detail = 'rekey_required';
  end if;
  return new;
end;
$$;

-- As in 20261203130000_character_assignment.sql, and a character that waited is its new owner's then
create or replace function public.rekey_character(p_character_id uuid, p_sections jsonb, p_owner_grants jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_next integer;
  v_section jsonb;
  v_grant jsonb;
  v_existing text[];
  v_supplied text[];
  v_granted text[];
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is null and not v_character.rekey_required then
    raise exception 'Nothing to re-encrypt' using errcode = '23514', detail = 'not_assigned';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_owner_grants) <> 'array' then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_granted
    from jsonb_array_elements(p_owner_grants) e;
  if v_supplied <> v_existing or v_granted <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  v_next := v_character.key_version + 1;
  update public.characters
     set campaign_id = null, key_version = v_next, rekey_required = false, handover_from = null
   where id = p_character_id;

  for v_section in select * from jsonb_array_elements(p_sections) loop
    update public.character_sections
       set key_version = v_next,
           revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where character_id = p_character_id
       and section = v_section->>'section';
  end loop;

  for v_grant in select * from jsonb_array_elements(p_owner_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    values
      (p_character_id, v_user, v_grant->>'section', v_next, 'owner', v_user, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;

  return v_next;
end;
$$;

commit;
