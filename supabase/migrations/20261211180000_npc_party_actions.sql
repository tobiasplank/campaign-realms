-- NPCs in adventuring parties (plan 20261211_plan_phaseP2e_npcs, phase P2e-5).
--
-- - DM roles may appoint an active NPC member as party leader. NPCs still
--   never vote and are never elected (private.party_eligible stays PCs only).
--   The leader's reader (private.character_reader: the controller, else the
--   owner) hands out from the storage (private.is_party_leader).
-- - Deposits, withdrawal requests and own coin exchanges are made by the
--   character's reader: the owner of a player character, the controller of
--   an NPC (or its owner while nobody plays it). The ledger entries are
--   wrapped for that same user.

create or replace function public.appoint_party_leader(p_party_id uuid, p_character_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_previous uuid;
begin
  select c.campaign_id into v_campaign from public.campaign_content c where c.id = p_party_id and c.kind = 'party';
  if v_campaign is null or not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles of the campaign may do this' using errcode = '42501';
  end if;
  -- Player characters that may vote, or an active NPC member (NPCs are appointed, never elected)
  if p_character_id is not null
     and p_character_id not in (select e.character_id from private.party_eligible(p_party_id) e)
     and not exists (
       select 1 from public.campaign_party_members m
         join public.characters c on c.id = m.character_id and c.kind = 'npc'
        where m.party_id = p_party_id and m.character_id = p_character_id and m.status = 'active'
          and not exists (select 1 from public.campaign_inactive_characters i where i.character_id = m.character_id)
     ) then
    raise exception 'The leader must be an active member of the party' using errcode = '23514', detail = 'leader_not_eligible';
  end if;

  select s.leader_character_id into v_previous from public.campaign_party_settings s where s.party_id = p_party_id;
  delete from public.campaign_party_votes where party_id = p_party_id;

  insert into public.campaign_party_settings as s (party_id, campaign_id, leader_character_id, leader_source, leader_since)
  values (p_party_id, v_campaign, p_character_id, case when p_character_id is not null then 'dm' end, case when p_character_id is not null then now() end)
  on conflict (party_id) do update
    set leader_character_id = excluded.leader_character_id,
        leader_source = excluded.leader_source,
        leader_since = excluded.leader_since,
        updated_at = now();

  if p_character_id is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_appointed', p_character_id);
  elsif v_previous is not null then
    perform private.write_campaign_log(v_campaign, 'party', 'party.leader_removed', v_previous);
  end if;
end;
$$;

revoke all on function public.appoint_party_leader(uuid, uuid) from public, anon;
grant execute on function public.appoint_party_leader(uuid, uuid) to authenticated;

create or replace function public.record_party_transfer(p_campaign_id uuid, p_party_id uuid, p_kind text, p_entries jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_distribution uuid := private.uuid_v7();
  v_entry jsonb;
  v_character uuid;
  v_parties integer := 0;
  v_characters integer := 0;
  v_role text := case when p_kind = 'leader' then 'leader' else 'owner' end;
  v_status text := case when p_kind = 'withdrawal' then 'pending' else 'applied' end;
begin
  if p_kind not in ('deposit', 'withdrawal', 'leader') then
    raise exception 'Unknown transfer' using errcode = '22023', detail = 'kind';
  end if;
  if not private.is_campaign_member(p_campaign_id)
     or not exists (select 1 from public.campaign_content c where c.id = p_party_id and c.campaign_id = p_campaign_id and c.kind = 'party') then
    raise exception 'Not a party of this campaign' using errcode = '42501';
  end if;
  if p_kind = 'leader' and not private.is_party_leader(p_party_id, v_uid) then
    raise exception 'Only the party leader hands out from the storage' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) not between 2 and 101 then
    raise exception 'Between 2 and 101 entries' using errcode = '22023', detail = 'entries';
  end if;

  for v_entry in select e from jsonb_array_elements(p_entries) e loop
    if v_entry ? 'partyId' then
      if (v_entry ->> 'partyId')::uuid <> p_party_id then
        raise exception 'Entries name this party only' using errcode = '22023', detail = 'party';
      end if;
      v_parties := v_parties + 1;
    else
      v_character := (v_entry ->> 'characterId')::uuid;
      v_characters := v_characters + 1;
      if not exists (
        select 1 from public.campaign_party_members m
         where m.party_id = p_party_id and m.character_id = v_character and m.status = 'active'
      ) then
        raise exception 'The character is not an active member of the party' using errcode = '23514', detail = 'character_not_member';
      end if;
      -- The reader of the character acts: the owner, for an NPC its controller (else its owner)
      if p_kind <> 'leader' and private.character_reader(v_character) is distinct from v_uid then
        raise exception 'Members move their own characters'' things only' using errcode = '42501';
      end if;
    end if;
    perform private.insert_inventory_entry(p_campaign_id, v_entry, v_distribution, v_role, v_status);
  end loop;

  if v_parties <> 1 or v_characters < 1 or (p_kind <> 'leader' and v_characters <> 1) then
    raise exception 'One party entry and the character entries' using errcode = '22023', detail = 'entries';
  end if;

  perform private.write_campaign_log(
    p_campaign_id, 'inventory',
    case p_kind when 'deposit' then 'inventory.deposited' when 'withdrawal' then 'inventory.withdrawal_requested' else 'inventory.leader_distributed' end,
    case when p_kind = 'leader' then null else v_character end
  );
  return v_distribution;
end;
$$;

revoke all on function public.record_party_transfer(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.record_party_transfer(uuid, uuid, text, jsonb) to authenticated;

create or replace function public.record_own_inventory_exchange(p_campaign_id uuid, p_entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_id uuid;
begin
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner exchanges the coins of a character' using errcode = '42501';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_uid, 'owner', 'applied',
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    now()
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.exchanged', v_character);
  return v_id;
end;
$$;

revoke all on function public.record_own_inventory_exchange(uuid, jsonb) from public, anon;
grant execute on function public.record_own_inventory_exchange(uuid, jsonb) to authenticated;
