-- Going on although entries of a chest can't be read is for DM roles only (plan
-- documentation/20261221_plan_next_stage/06_text_items.md, section 5c). A party
-- leader who has no key for some entry of the chest neither approves a request
-- nor hands out; the refusal is the one of a changed chest, so the browser
-- reads again and says what it waits for. Entries that are damaged are known to
-- browsers only, which stop there themselves.
--
-- An entry stays in its chest when the accounts of all who had a key of it are
-- gone: their rows in campaign_inventory_parties go with them. Such an entry is
-- found by its own party_id now, held against the leader like any other, and a
-- DM role's browser hands out its key again. Entries that lost their last row
-- before 20261225110000 have no party_id; nothing on the server says which
-- chest they were in, so they stay out as before.

-- Whether this member has no key for some entry that counts in the chest, or may
-- come to count; declined and withdrawn requests never do
create function private.lacks_storage_key(p_party_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_inventory_entries e
     where e.party_id = p_party_id
       and e.status in ('applied', 'pending')
       and not exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id and p.recipient_id = p_user_id)
  );
$$;
revoke all on function private.lacks_storage_key(uuid, uuid) from public, anon, authenticated;

-- Called after lock_storages
create function private.require_storage_keys(p_campaign_id uuid, p_party_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_campaign_dm(p_campaign_id) and private.lacks_storage_key(p_party_id, (select auth.uid())) then
    raise exception 'Not every entry of the storage opens for the caller' using errcode = '40001', detail = 'storage_changed';
  end if;
end;
$$;
revoke all on function private.require_storage_keys(uuid, uuid) from public, anon, authenticated;

-- As in 20261225110000_storage_counts.sql, the condition now in one place
create or replace function public.party_storage_counts(p_campaign_id uuid, p_party_ids uuid[])
returns table(party_id uuid, changes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         case when private.is_campaign_dm(p_campaign_id) or not private.lacks_storage_key(c.id, (select auth.uid())) then coalesce(s.changes, 0) end
    from public.campaign_content c
    left join public.campaign_storage_counts s on s.party_id = c.id
   where c.campaign_id = p_campaign_id and c.kind = 'party' and c.id = any (p_party_ids)
     and (private.is_campaign_dm(p_campaign_id) or (private.is_campaign_member(p_campaign_id) and private.is_party_member(c.id, (select auth.uid()))));
$$;

-- As in 20261225110000_storage_counts.sql, now asking for the leader's keys
create or replace function public.record_party_transfer(p_campaign_id uuid, p_party_id uuid, p_kind text, p_entries jsonb, p_seen integer default null)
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

  perform private.lock_storages(
    p_campaign_id,
    array(select (e ->> 'characterId')::uuid from jsonb_array_elements(p_entries) e where e ? 'characterId'),
    array[p_party_id]
  );
  -- Only what a leader hands out leaves the chest at once
  if p_kind = 'leader' then
    perform private.require_storage_keys(p_campaign_id, p_party_id);
  end if;
  if p_kind = 'leader' and p_seen is not null then
    perform private.require_storage_counts(p_campaign_id, jsonb_build_object(p_party_id, p_seen));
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

  -- A member's deposit counts once a DM browser checked that the character holds it
  if p_kind = 'deposit' and not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    perform set_config('app.inventory_check', 'on', true);
    update public.campaign_inventory_entries set check_state = 'waiting' where distribution_id = v_distribution;
    perform set_config('app.inventory_check', 'off', true);
  end if;

  perform private.write_campaign_log(
    p_campaign_id, 'inventory',
    case p_kind when 'deposit' then 'inventory.deposited' when 'withdrawal' then 'inventory.withdrawal_requested' else 'inventory.leader_distributed' end,
    case when p_kind = 'leader' then null else v_character end
  );
  return v_distribution;
end;
$$;

-- As in 20261225110000_storage_counts.sql, now asking for the leader's keys
create or replace function public.decide_party_request(p_distribution_id uuid, p_decision text, p_seen integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_party uuid;
  v_author uuid;
  v_character uuid;
begin
  if p_decision not in ('applied', 'declined', 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
  select e.campaign_id, e.party_id, e.author_id into v_campaign, v_party, v_author
    from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.status = 'pending' and e.party_id is not null
   limit 1;
  if v_campaign is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
  if p_decision = 'withdrawn' then
    if v_author <> v_uid then
      raise exception 'Only the member who asked withdraws a request' using errcode = '42501';
    end if;
  elsif not (private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) or private.is_party_leader(v_party, v_uid)) then
    raise exception 'DM roles or the party leader decide' using errcode = '42501';
  end if;

  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null
   limit 1;

  perform private.lock_storages(v_campaign, array[v_character], array[v_party]);
  perform private.hold_inventory_entries(p_distribution_id);
  -- Someone else may have decided it while this one waited
  if not exists (
    select 1 from public.campaign_inventory_entries e
     where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.party_id = v_party and e.status = 'pending'
  ) then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
  if p_decision = 'applied' then
    perform private.require_storage_keys(v_campaign, v_party);
  end if;
  if p_decision = 'applied' and p_seen is not null then
    perform private.require_storage_counts(v_campaign, jsonb_build_object(v_party, p_seen));
  end if;

  update public.campaign_inventory_entries
     set status = p_decision, decided_at = now(), decided_by = v_uid
   where distribution_id = p_distribution_id and status = 'pending' and campaign_id = v_campaign;

  if p_decision <> 'withdrawn' then
    perform private.write_campaign_log(v_campaign, 'inventory', 'inventory.withdrawal_decided', v_character);
  end if;
end;
$$;

-- As in 20261211170000_npc_inventory.sql, now by the chest on the entry, and
-- without requests that came to nothing: nobody waits for their keys
create or replace function public.party_inventory_missing(p_party_id uuid)
returns table(entry_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct e.id, private.character_reader(m.character_id)
    from public.campaign_inventory_entries e
    join public.campaign_party_members m on m.party_id = p_party_id and m.status = 'active'
   where e.party_id = p_party_id
     and e.status in ('applied', 'pending')
     and (private.has_campaign_role(e.campaign_id, array['owner', 'co_owner', 'dm']) or private.is_party_member(p_party_id, (select auth.uid())))
     and not exists (
       select 1 from public.campaign_inventory_parties q
        where q.entry_id = e.id and q.recipient_id = private.character_reader(m.character_id)
     )
   limit 500;
$$;

-- As in 20261211120000_party_storage.sql, now by the chest on the entry: DM
-- roles also share what no member has a key of any more
create or replace function public.share_party_inventory(p_campaign_id uuid, p_party_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_dm boolean := private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']);
  v_row jsonb;
  v_entry uuid;
  v_user uuid;
  v_count integer := 0;
begin
  if not v_dm and not private.is_party_member(p_party_id, v_uid) then
    raise exception 'Only DM roles and members share the party storage' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'At most 500 rows' using errcode = '22023', detail = 'rows';
  end if;

  for v_row in select r from jsonb_array_elements(p_rows) r loop
    v_entry := (v_row ->> 'entryId')::uuid;
    v_user := (v_row ->> 'userId')::uuid;
    if not exists (
      select 1 from public.campaign_inventory_entries e
       where e.id = v_entry and e.party_id = p_party_id and e.campaign_id = p_campaign_id
         and (v_dm or exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id and p.recipient_id = v_uid))
    ) then
      raise exception 'Not an entry of this party' using errcode = '42501';
    end if;
    if not private.is_party_member(p_party_id, v_user) then
      raise exception 'Party storage is shared with members only' using errcode = '23514', detail = 'recipient_not_member';
    end if;
    insert into public.campaign_inventory_parties (entry_id, campaign_id, party_id, recipient_id, wrapped_key)
    values (v_entry, p_campaign_id, p_party_id, v_user, decode(v_row ->> 'wrappedKey', 'base64'))
    on conflict do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;
