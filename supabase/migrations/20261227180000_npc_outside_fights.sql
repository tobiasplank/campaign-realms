-- ==============================================================================
-- Characters outside a fight can become NPCs while it is open
--
-- The database knows who is in a fight from the bookings (20261222210000).
-- Fights that started before them have none, so an open one held back every
-- character of the campaign, also those that never took part.
--
-- Who joined such a fight stands only in its encrypted events. The browser of
-- the DM role reads them and names the fights the character never joined
-- (p_absent: id and the number of the last event it read). The database takes
-- its word only
--   - for open fights of the same campaign without bookings; everywhere else
--     the bookings alone count,
--   - while the fight has no newer event, compared under a lock on the fight,
--   - from the character's owner with a DM role, who could end the fight.
-- The fight itself stays as it is.
--
-- For the release before: it calls the function without p_absent, which then
-- answers as before. The old function goes in the same step, because two with
-- the same first parameters would leave open which one is meant.
-- ==============================================================================

begin;

drop function public.convert_character_to_npc(uuid, integer, jsonb, jsonb);

create function public.convert_character_to_npc(p_character_id uuid, p_key_version integer, p_sections jsonb, p_grants jsonb, p_absent jsonb default '[]'::jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
  v_campaign uuid;
  v_party uuid;
  v_supplied text[];
  v_granted text[];
  v_section jsonb;
  v_grant jsonb;
  v_absent uuid[];
begin
  if jsonb_typeof(p_absent) is distinct from 'array' or jsonb_array_length(p_absent) > 20 then
    raise exception 'Malformed request' using errcode = '22023';
  end if;
  -- Before the rows of others are locked
  select c.* into v_character from public.characters c where c.id = p_character_id;
  if not found or private.may_convert_to_npc(v_character) is not true then
    raise exception 'Only DM roles turn their own characters into NPCs' using errcode = '42501';
  end if;
  -- Fights before the character, as where characters join one. Nobody adds an event until this is through
  select coalesce(array_agg(f.id), '{}') into v_absent
    from (
      select e.id
        from public.campaign_encounters e
        join jsonb_to_recordset(p_absent) as a(id uuid, seq integer) on a.id = e.id and a.seq = e.last_seq
       where e.campaign_id = v_character.campaign_id
         and e.status in ('running', 'paused')
         and not e.tracks_bookings
       order by e.id
         for share of e
    ) f;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or private.may_convert_to_npc(v_character) is not true then
    raise exception 'Only DM roles turn their own characters into NPCs' using errcode = '42501';
  end if;
  v_campaign := v_character.campaign_id;
  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if v_character.status <> 'complete' then
    raise exception 'Only complete characters become NPCs' using errcode = '23514', detail = 'not_complete';
  end if;
  if p_key_version is distinct from v_character.key_version + 1 then
    raise exception 'The sections need the next key version' using errcode = '40001', detail = 'key_version_conflict';
  end if;
  if jsonb_typeof(p_sections) is distinct from 'array' or jsonb_typeof(p_grants) is distinct from 'array' then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  -- An NPC with class levels always has all four sections; missing ones are added
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_granted from jsonb_array_elements(p_grants) e;
  if v_supplied <> array['card', 'sheet', 'state', 'story'] or v_granted <> v_supplied then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  -- Only fights from before the bookings can be in the list, and only while nobody registered the character there
  if exists (
    select 1 from private.npc_conversion_blockers(p_character_id) b
     where not (
       b.reason in ('fight_running', 'fight_paused')
       and b.ref_id = any(v_absent)
       and not exists (select 1 from public.campaign_encounter_bookings k where k.encounter_id = b.ref_id and k.character_id = p_character_id)
     )
  ) then
    raise exception 'Fights, trades or transfers of the character are still open' using errcode = '40001', detail = 'conversion_blocked';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('npcs:' || v_campaign::text, 0));
  if (select count(*) from public.characters c where c.campaign_id = v_campaign and c.kind = 'npc') >= 300 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'campaign_npcs';
  end if;

  update public.characters
     set kind = 'npc', reserve_campaign_id = null, key_version = p_key_version
   where id = p_character_id;
  insert into public.campaign_npcs (character_id, campaign_id, combat) values (p_character_id, v_campaign, 'build');

  -- What only player characters have: shares, approvals, checkpoints, proposals and requests to the player
  delete from public.character_key_grants g where g.character_id = p_character_id;
  delete from public.character_approvals a where a.character_id = p_character_id;
  delete from public.character_checkpoints k where k.character_id = p_character_id;
  delete from public.character_proposals r where r.character_id = p_character_id;
  delete from public.character_play_requests r where r.character_id = p_character_id;
  delete from public.character_repair_offers o where o.character_id = p_character_id;
  delete from public.notifications n where n.character_id = p_character_id;
  delete from public.wiki_editors w where w.character_id = p_character_id;
  delete from public.campaign_encounter_bookings b where b.character_id = p_character_id;

  for v_section in select * from jsonb_array_elements(p_sections) loop
    update public.character_sections
       set key_version = p_key_version,
           revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where character_id = p_character_id
       and section = v_section->>'section';
    if not found then
      insert into public.character_sections (character_id, owner_id, section, key_version, revision, iv, ciphertext, owner_signature)
      values (
        p_character_id, v_character.owner_id, v_section->>'section', p_key_version, (v_section->>'revision')::integer,
        decode(v_section->>'iv', 'base64'), decode(v_section->>'ciphertext', 'base64'), decode(v_section->>'signature', 'base64')
      );
    end if;
  end loop;
  for v_grant in select * from jsonb_array_elements(p_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values
      (p_character_id, v_character.owner_id, v_grant->>'section', p_key_version, 'campaign_gm', v_campaign,
       (v_grant->>'campaignKeyVersion')::integer, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;

  -- NPCs neither vote nor get elected, and are no deputies; a leader a DM role appointed stays
  delete from public.campaign_party_votes v where v.voter_character_id = p_character_id or v.choice_character_id = p_character_id;
  update public.campaign_party_settings s set deputy_character_id = null, updated_at = now() where s.deputy_character_id = p_character_id;
  for v_party in
    update public.campaign_party_settings s
       set leader_character_id = null, leader_source = null, leader_since = null, updated_at = now()
     where s.leader_character_id = p_character_id and s.leader_source = 'vote'
    returning s.party_id
  loop
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_removed', p_character_id);
  end loop;
  for v_party in select m.party_id from public.campaign_party_members m where m.character_id = p_character_id loop
    perform private.recount_party_leader(v_party);
  end loop;

  perform private.write_campaign_log(v_campaign, 'npc', 'npc.converted', p_character_id);
  perform private.prune_encounter_reports(v_campaign);
  return v_character.public_id;
end;
$$;

revoke all on function public.convert_character_to_npc(uuid, integer, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.convert_character_to_npc(uuid, integer, jsonb, jsonb, jsonb) to authenticated;

commit;
