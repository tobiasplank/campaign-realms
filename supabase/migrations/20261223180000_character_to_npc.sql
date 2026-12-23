-- ==============================================================================
-- Migration: 20261223180000_character_to_npc.sql
--   Plan 20261221_plan_next_stage/04_audit_speed_and_structure.md, FB-18: a DM
--   role turns an own character of the campaign into an NPC, for good.
--
--   1. npc_conversion_blockers: what stands in the way (open fights, results
--      nobody took over, open trades and transfers, changes not stored yet),
--      with ids only; the browser names them.
--   2. convert_character_to_npc: the caller's browser sealed every section
--      with new keys for the DM key, so members who read the card, and
--      everyone the player character had granted something to, can't open
--      the NPC. The same row stays: inventory, parties, quests and the log
--      keep pointing at it.
--   3. Log event npc.converted.
--
--   For the release before: it knows NPCs already and never calls these
--   functions; an unknown log event is left out of its list.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Log event
-- ------------------------------------------------------------------------------

do $$
declare
  v_events text[];
begin
  -- The list as it stands, with one more event
  select array_agg(m[1]) into v_events
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+\.[a-z_]+)''', 'g') m
   where c.conrelid = 'public.campaign_logs'::regclass and c.conname = 'campaign_logs_event_check';
  if coalesce(cardinality(v_events), 0) < 50 then
    raise exception 'campaign_logs_event_check not found as expected';
  end if;
  alter table public.campaign_logs drop constraint campaign_logs_event_check;
  execute format('alter table public.campaign_logs add constraint campaign_logs_event_check check (event = any (%L::text[]))', v_events || 'npc.converted'::text);
end;
$$;

-- ------------------------------------------------------------------------------
-- 2. What stands in the way
-- ------------------------------------------------------------------------------

create function private.npc_conversion_blockers(p_character_id uuid)
returns table (reason text, ref_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  -- Open fights keep the character's marker; one from before the bookings may hold anyone
  select 'fight_' || e.status, e.id
    from public.characters c
    join public.campaign_encounters e on e.campaign_id = c.campaign_id and e.status in ('running', 'paused')
   where c.id = p_character_id
     and (
       not e.tracks_bookings
       or exists (select 1 from public.campaign_encounter_bookings b where b.encounter_id = e.id and b.character_id = c.id)
     )
  union all
  -- Ended fights whose result the character has not taken over yet
  select 'fight_result', e.id
    from public.campaign_encounter_bookings b
    join public.campaign_encounters e on e.id = b.encounter_id and e.status = 'ended'
   where b.character_id = p_character_id
     and p_character_id in (select m.missing from private.encounter_missing(e.id) as m(missing))
  union all
  select 'trade', case when t.from_character_id = p_character_id then t.to_character_id else t.from_character_id end
    from public.campaign_trades t
   where t.status = 'open' and p_character_id in (t.from_character_id, t.to_character_id)
  union all
  -- Gifts, purchases, withdrawals and checks that still wait; those of an open trade are named above
  select distinct 'transfer', null::uuid
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries i on i.id = p.entry_id and (i.status = 'pending' or (i.status = 'applied' and i.check_state = 'waiting'))
   where p.character_id = p_character_id
     and not exists (select 1 from public.campaign_trades t where t.distribution_id = i.distribution_id and t.status = 'open')
  union all
  -- A change another DM role sent (a fight's result too) that the owner's browser has not stored yet
  select distinct 'request', null::uuid from public.character_play_requests r where r.character_id = p_character_id and r.kind = 'change';
$$;

revoke all on function private.npc_conversion_blockers(uuid) from public, anon, authenticated;

create function private.may_convert_to_npc(p_character public.characters)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_character.owner_id = (select auth.uid())
     and p_character.kind = 'pc'
     and p_character.campaign_id is not null
     and private.is_campaign_dm(p_character.campaign_id);
$$;

revoke all on function private.may_convert_to_npc(public.characters) from public, anon, authenticated;

create function public.npc_conversion_blockers(p_character_id uuid)
returns table (reason text, ref_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id;
  if not found or private.may_convert_to_npc(v_character) is not true then
    raise exception 'Only DM roles turn their own characters into NPCs' using errcode = '42501';
  end if;
  return query select b.reason, b.ref_id from private.npc_conversion_blockers(p_character_id) b;
end;
$$;

revoke all on function public.npc_conversion_blockers(uuid) from public, anon;
grant execute on function public.npc_conversion_blockers(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. The conversion
-- ------------------------------------------------------------------------------

create function public.convert_character_to_npc(p_character_id uuid, p_key_version integer, p_sections jsonb, p_grants jsonb)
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
begin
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

  if exists (select 1 from private.npc_conversion_blockers(p_character_id)) then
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

revoke all on function public.convert_character_to_npc(uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.convert_character_to_npc(uuid, integer, jsonb, jsonb) to authenticated;
