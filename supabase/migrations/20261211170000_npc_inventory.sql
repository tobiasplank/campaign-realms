-- Phase P2e-4: NPCs in the inventory ledger and in parties
-- (plan 20261211_plan_phaseP2e_npcs, section 2.4).
--
-- The user who reads a character's ledger and counts as party member for
-- it: the owner of a player character; for an NPC its controller, or the
-- owner while nobody controls it. When the controller changes, a DM role
-- re-wraps the NPC's entries for the new reader (share_npc_inventory).

create or replace function private.character_reader(p_character_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when c.kind = 'npc' then coalesce(n.controller_id, c.owner_id) else c.owner_id end
    from public.characters c
    left join public.campaign_npcs n on n.character_id = c.id
   where c.id = p_character_id;
$$;

create or replace function private.is_party_member(p_party_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.campaign_party_members m
     where m.party_id = p_party_id and m.status = 'active'
       and private.character_reader(m.character_id) = p_user_id
  );
$$;

create or replace function private.is_party_leader(p_party_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.campaign_party_settings s
     where s.party_id = p_party_id and s.leader_character_id is not null
       and private.character_reader(s.leader_character_id) = p_user_id
  );
$$;

create or replace function public.party_inventory_missing(p_party_id uuid)
returns table(entry_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct e.id, private.character_reader(m.character_id)
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id and p.party_id = p_party_id
    join public.campaign_party_members m on m.party_id = p_party_id and m.status = 'active'
   where (private.has_campaign_role(e.campaign_id, array['owner', 'co_owner', 'dm']) or private.is_party_member(p_party_id, (select auth.uid())))
     and not exists (
       select 1 from public.campaign_inventory_parties q
        where q.entry_id = e.id and q.party_id = p_party_id and q.recipient_id = private.character_reader(m.character_id)
     )
   limit 500;
$$;

create or replace function private.insert_inventory_entry(
  p_campaign_id uuid, p_entry jsonb, p_distribution_id uuid, p_author_role text, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_character uuid := nullif(p_entry ->> 'characterId', '')::uuid;
  v_party uuid := nullif(p_entry ->> 'partyId', '')::uuid;
  v_owner uuid;
  v_recipient jsonb;
  v_user uuid;
begin
  if (v_character is null) = (v_party is null) then
    raise exception 'An entry names a character or a party' using errcode = '22023', detail = 'holder';
  end if;
  if v_character is not null then
    if not exists (select 1 from public.characters ch where ch.id = v_character and ch.campaign_id = p_campaign_id) then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;
    v_owner := private.character_reader(v_character);
  elsif not exists (
    select 1 from public.campaign_content c where c.id = v_party and c.campaign_id = p_campaign_id and c.kind = 'party'
  ) then
    raise exception 'The party is not in this campaign' using errcode = '23514', detail = 'party_not_in_campaign';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, distribution_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, p_distribution_id, (select auth.uid()), p_author_role, p_status,
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    case when p_status = 'applied' then now() end
  )
  returning id into v_id;

  if v_character is not null then
    insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
    values (v_id, p_campaign_id, v_character, v_owner, decode(p_entry ->> 'ownerWrappedKey', 'base64'));
  else
    if jsonb_typeof(p_entry -> 'recipients') <> 'array' or jsonb_array_length(p_entry -> 'recipients') > 100 then
      raise exception 'At most 100 recipients' using errcode = '22023', detail = 'recipients';
    end if;
    for v_recipient in select r from jsonb_array_elements(p_entry -> 'recipients') r loop
      v_user := (v_recipient ->> 'userId')::uuid;
      if not private.is_party_member(v_party, v_user) then
        raise exception 'Party storage is shared with members only' using errcode = '23514', detail = 'recipient_not_member';
      end if;
      insert into public.campaign_inventory_parties (entry_id, campaign_id, party_id, recipient_id, wrapped_key)
      values (v_id, p_campaign_id, v_party, v_user, decode(v_recipient ->> 'wrappedKey', 'base64'));
    end loop;
  end if;
  return v_id;
end;
$$;

-- Entries of an NPC whose key row doesn't address its current reader
create or replace function public.npc_inventory_missing(p_character_id uuid)
returns table(entry_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.entry_id, private.character_reader(p_character_id)
    from public.campaign_inventory_parties p
   where p.character_id = p_character_id
     and private.is_npc_dm(p_character_id)
     and p.recipient_id is distinct from private.character_reader(p_character_id)
   limit 500;
$$;

/*
 * A DM role re-wraps NPC entries for the NPC's current reader.
 * p_rows: [{ entryId, wrappedKey }] (base64)
 */
create or replace function public.share_npc_inventory(p_character_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reader uuid := private.character_reader(p_character_id);
  v_row jsonb;
  v_count integer := 0;
begin
  if not private.is_npc_dm(p_character_id) then
    raise exception 'Only DM roles share NPC entries' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'At most 500 rows' using errcode = '22023', detail = 'rows';
  end if;
  for v_row in select r from jsonb_array_elements(p_rows) r loop
    update public.campaign_inventory_parties p
       set recipient_id = v_reader, wrapped_key = decode(v_row ->> 'wrappedKey', 'base64')
     where p.entry_id = (v_row ->> 'entryId')::uuid and p.character_id = p_character_id;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.npc_inventory_missing(uuid) from public, anon;
revoke all on function public.share_npc_inventory(uuid, jsonb) from public, anon;
grant execute on function public.npc_inventory_missing(uuid) to authenticated;
grant execute on function public.share_npc_inventory(uuid, jsonb) to authenticated;
