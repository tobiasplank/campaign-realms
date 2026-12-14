-- ==============================================================================
-- Migration: 20261213232000_keep_owner_grants_on_reshare.sql
--   Re-sharing a character (switching a share off) re-encrypts its sections
--   with a new key version and dropped every grant of older key versions,
--   including the owner's own. Stored older versions (character_section_
--   revisions) keep their old key version, so the owner could no longer open
--   them in the version history. Campaign grants of older key versions are
--   still removed; the owner keeps the keys to their own history.
-- ==============================================================================

begin;

CREATE OR REPLACE FUNCTION public.reshare_character(p_character_id uuid, p_sections jsonb, p_grants jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_next integer;
  v_section jsonb;
  v_grant jsonb;
  v_existing text[];
  v_supplied text[];
  v_owned text[];
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is null then
    raise exception 'The character is not in a campaign' using errcode = '23514', detail = 'not_assigned';
  end if;
  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_grants) <> 'array' then
    raise exception 'Malformed request' using errcode = '22023';
  end if;
  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_owned
    from jsonb_array_elements(p_grants) e where e->>'recipientKind' = 'owner';
  if v_supplied <> v_existing or v_owned <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_grants) e where e->>'section' = 'card' and e->>'recipientKind' = 'campaign')
     or not exists (select 1 from jsonb_array_elements(p_grants) e where e->>'section' = 'sheet' and e->>'recipientKind' = 'campaign_gm') then
    raise exception 'Card and sheet grants are required' using errcode = '23514', detail = 'grants_missing';
  end if;
  v_next := v_character.key_version + 1;
  update public.characters set key_version = v_next where id = p_character_id;
  delete from public.character_key_grants g
   where g.character_id = p_character_id
     and g.key_version < v_next
     and g.recipient_kind <> 'owner';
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
  -- The grant trigger checks recipients, key versions and the campaign keys.
  for v_grant in select * from jsonb_array_elements(p_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values (
      p_character_id,
      v_user,
      v_grant->>'section',
      v_next,
      v_grant->>'recipientKind',
      case when v_grant->>'recipientKind' = 'owner' then v_user else v_character.campaign_id end,
      (v_grant->>'campaignKeyVersion')::integer,
      decode(v_grant->>'wrappedKey', 'base64')
    );
  end loop;
  return v_next;
end;
$function$
;

commit;
