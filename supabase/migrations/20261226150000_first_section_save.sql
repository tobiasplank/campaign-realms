-- The first revision of a character section and its key grant are one step, and so
-- are replacing the grants of an NPC and sealing one of its sections with a new
-- key. All of them lock the character, so saves of two
-- devices come one after the other and the later one gets a conflict instead of
-- leaving a section and a key that don't belong together.

begin;

-- ------------------------------------------------------------------------------
-- 1. The first revision of a section with its key grant
-- ------------------------------------------------------------------------------

/*
 * Player characters grant the key to their owner, NPCs to the DM key
 * (`p_campaign_key_version` names its version). Runs with the caller's
 * rights: the policies say who may write, the triggers check key versions,
 * sizes, quotas and recipients. A section that is there already ends the
 * whole call, its grants stay as they are.
 */
create function public.create_character_section(
  p_character_id uuid,
  p_section text,
  p_key_version integer,
  p_iv bytea,
  p_ciphertext bytea,
  p_signature bytea,
  p_wrapped_key bytea,
  p_campaign_key_version integer default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- First the character, as in re-keys and handovers
  select c.* into v_character
    from public.characters c
   where c.id = p_character_id
     for update;
  if not found then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if (v_character.kind = 'npc') is distinct from (p_campaign_key_version is not null) then
    raise exception 'NPCs grant to the DM key, player characters to their owner' using errcode = '23514';
  end if;
  if exists (select 1 from public.character_sections s where s.character_id = p_character_id and s.section = p_section) then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;

  insert into public.character_sections
    (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
  values
    (p_character_id, v_character.owner_id, p_section, p_key_version, 1, p_iv, p_ciphertext, p_signature);

  -- What an interrupted first save left behind belongs to a key no section uses
  delete from public.character_key_grants g
   where g.character_id = p_character_id
     and g.section = p_section
     and g.key_version = p_key_version;

  insert into public.character_key_grants
    (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
  values
    (p_character_id, v_character.owner_id, p_section, p_key_version,
     case v_character.kind when 'npc' then 'campaign_gm' else 'owner' end,
     case v_character.kind when 'npc' then v_character.campaign_id else v_character.owner_id end,
     p_campaign_key_version, p_wrapped_key);
end;
$$;

revoke all on function public.create_character_section(uuid, text, integer, bytea, bytea, bytea, bytea, integer) from public, anon;
grant execute on function public.create_character_section(uuid, text, integer, bytea, bytea, bytea, bytea, integer) to authenticated;

-- ------------------------------------------------------------------------------
-- 2. The grants of an NPC, replaced per section and kind of recipient
-- ------------------------------------------------------------------------------

/*
 * `p_grants`: [{ section, recipientKind, campaignKeyVersion, wrappedKey }].
 * All of them or none: when a grant is refused (a new campaign key came in
 * between), the old ones stay.
 */
create function public.replace_npc_grants(p_character_id uuid, p_grants jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_character public.characters;
  v_controller uuid;
  v_grant jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_grants) is distinct from 'array' or jsonb_array_length(p_grants) not between 1 and 20 then
    raise exception 'Malformed grants' using errcode = '23514';
  end if;

  select c.* into v_character
    from public.characters c
   where c.id = p_character_id
     and c.kind = 'npc'
     for update;
  if not found or not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles manage the grants of an NPC' using errcode = '42501';
  end if;
  select n.controller_id into v_controller from public.campaign_npcs n where n.character_id = p_character_id;

  for v_grant in select * from jsonb_array_elements(p_grants) loop
    if v_grant->>'recipientKind' = 'controller' and v_controller is null then
      raise exception 'The NPC has no controller' using errcode = '23514';
    end if;
    delete from public.character_key_grants g
     where g.character_id = p_character_id
       and g.section = v_grant->>'section'
       and g.key_version = v_character.key_version
       and g.recipient_kind = v_grant->>'recipientKind';
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values
      (p_character_id, v_character.owner_id, v_grant->>'section', v_character.key_version, v_grant->>'recipientKind',
       case v_grant->>'recipientKind' when 'controller' then v_controller else v_character.campaign_id end,
       (v_grant->>'campaignKeyVersion')::integer, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;
end;
$$;

revoke all on function public.replace_npc_grants(uuid, jsonb) from public, anon;
grant execute on function public.replace_npc_grants(uuid, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. An NPC's section under a new key of the same version (hiding the card)
-- ------------------------------------------------------------------------------

/* The next revision and all grants of its new key; grants of the old key go */
create function public.reseal_npc_section(
  p_character_id uuid,
  p_section text,
  p_key_version integer,
  p_revision integer,
  p_iv bytea,
  p_ciphertext bytea,
  p_signature bytea,
  p_grants jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform 1 from public.characters c where c.id = p_character_id and c.kind = 'npc' for update;
  if not found or not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles seal an NPC anew' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(p_grants) g where g->>'section' is distinct from p_section)
     or not exists (select 1 from jsonb_array_elements(p_grants) g where g->>'recipientKind' = 'campaign_gm') then
    raise exception 'The new key goes to the DM key, and only for this section' using errcode = '23514';
  end if;

  update public.character_sections s
     set key_version = p_key_version, revision = p_revision, iv = p_iv, ciphertext = p_ciphertext, owner_signature = p_signature
   where s.character_id = p_character_id
     and s.section = p_section
     and s.revision = p_revision - 1;
  if not found then
    raise exception 'revision_conflict' using errcode = '40001', detail = 'revision_conflict';
  end if;

  delete from public.character_key_grants g
   where g.character_id = p_character_id
     and g.section = p_section
     and g.key_version = p_key_version;
  perform public.replace_npc_grants(p_character_id, p_grants);
end;
$$;

revoke all on function public.reseal_npc_section(uuid, text, integer, integer, bytea, bytea, bytea, jsonb) from public, anon;
grant execute on function public.reseal_npc_section(uuid, text, integer, integer, bytea, bytea, bytea, jsonb) to authenticated;

commit;
