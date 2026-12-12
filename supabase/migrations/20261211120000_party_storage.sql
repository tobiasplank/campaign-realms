-- Phase P2c: party storage (plan 20261211_plan_campaign_dashboard_modules.md,
-- section 3, "Verteilsystem").
--
-- An adventuring party holds coins and items of its own. The ledger gains a
-- second kind of holder: a row in campaign_inventory_parties names either a
-- character (one row, its owner) or a party (one row per member who may
-- read it). Parties still have no keys of their own: every party entry gets
-- a fresh key wrapped for the DM keypair and for each member; when someone
-- joins, a client that can open the entries wraps them for the newcomer
-- (share_party_inventory).
--
-- Who writes what (the server can't see amounts; clients check the signs):
-- - DM roles: anything, to characters and parties (record_inventory_changes).
-- - Members deposit from their own character into the party storage at once
--   (author_role 'owner'), and request a withdrawal (status 'pending') that a
--   DM role or the party leader approves or declines.
-- - The party leader hands out from the storage to member characters
--   (author_role 'leader'), but never takes from them.
-- One transfer writes one entry per holder with a shared distribution_id.

-- ------------------------------------------------------------------------------
-- 1. Holders and roles
-- ------------------------------------------------------------------------------

alter table public.campaign_inventory_parties
  alter column character_id drop not null,
  add column party_id uuid,
  add constraint campaign_inventory_parties_holder check ((character_id is null) <> (party_id is null)),
  add constraint campaign_inventory_parties_party_fk foreign key (party_id, campaign_id)
    references public.campaign_content(id, campaign_id) on delete cascade;

create unique index uq_campaign_inventory_parties_party_recipient
  on public.campaign_inventory_parties (entry_id, recipient_id) where party_id is not null;
create index idx_campaign_inventory_parties_party on public.campaign_inventory_parties (party_id) where party_id is not null;

alter table public.campaign_inventory_entries drop constraint campaign_inventory_entries_author_role_check;
alter table public.campaign_inventory_entries
  add constraint campaign_inventory_entries_author_role_check check (author_role in ('dm', 'owner', 'leader')),
  add column decided_by uuid references auth.users(id) on delete set null;

comment on column public.campaign_inventory_entries.decided_by is
  'Who approved or declined a pending entry (a DM role or the party leader).';

-- ------------------------------------------------------------------------------
-- 2. Helpers
-- ------------------------------------------------------------------------------

-- Whether a user owns an active member character of a party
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
      join public.characters ch on ch.id = m.character_id
     where m.party_id = p_party_id and m.status = 'active' and ch.owner_id = p_user_id
  );
$$;

-- Whether a user owns the leader character of a party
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
      join public.characters ch on ch.id = s.leader_character_id
     where s.party_id = p_party_id and ch.owner_id = p_user_id
  );
$$;

revoke all on function private.is_party_member(uuid, uuid) from public, anon;
revoke all on function private.is_party_leader(uuid, uuid) from public, anon;
grant execute on function private.is_party_member(uuid, uuid) to authenticated;
grant execute on function private.is_party_leader(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Reading: party rows only while the reader is a member
-- ------------------------------------------------------------------------------

drop policy campaign_inventory_entries_select on public.campaign_inventory_entries;
create policy campaign_inventory_entries_select on public.campaign_inventory_entries
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      private.is_campaign_member(campaign_id)
      and exists (
        select 1 from public.campaign_inventory_parties p
         where p.entry_id = campaign_inventory_entries.id
           and p.recipient_id = (select auth.uid())
           and (p.character_id is not null or private.is_party_member(p.party_id, (select auth.uid())))
      )
    )
  );

drop policy campaign_inventory_parties_select on public.campaign_inventory_parties;
create policy campaign_inventory_parties_select on public.campaign_inventory_parties
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      recipient_id = (select auth.uid())
      and private.is_campaign_member(campaign_id)
      and (character_id is not null or private.is_party_member(party_id, (select auth.uid())))
    )
  );

-- ------------------------------------------------------------------------------
-- 4. Campaign log
-- ------------------------------------------------------------------------------

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'inventory.dm_changed', 'inventory.exchanged',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed'
));

-- ------------------------------------------------------------------------------
-- 5. Writing
-- ------------------------------------------------------------------------------

/*
 * Inserts one entry and its holder rows. p_entry has dmKeyVersion and the
 * base64 fields dmWrappedKey, iv, ciphertext, signature, plus either
 * characterId with ownerWrappedKey, or partyId with recipients
 * [{ userId, wrappedKey }] (each an owner of an active member character).
 */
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
    select ch.owner_id into v_owner from public.characters ch where ch.id = v_character and ch.campaign_id = p_campaign_id;
    if v_owner is null then
      raise exception 'The character is not in this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
    end if;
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

revoke all on function private.insert_inventory_entry(uuid, jsonb, uuid, text, text) from public, anon, authenticated;

/*
 * DM roles change inventories of characters and party storages at once.
 * Same signature as before; entries may now name a party instead of a
 * character (see private.insert_inventory_entry).
 */
create or replace function public.record_inventory_changes(p_campaign_id uuid, p_entries jsonb, p_distribution_id uuid default null)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry jsonb;
  v_id uuid;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles change inventories directly' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) not between 1 and 200 then
    raise exception 'Between 1 and 200 entries' using errcode = '22023', detail = 'entries';
  end if;

  for v_entry in select e from jsonb_array_elements(p_entries) e loop
    v_id := private.insert_inventory_entry(p_campaign_id, v_entry, p_distribution_id, 'dm', 'applied');
    if v_entry ? 'partyId' then
      perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.party_changed', null);
    else
      perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.dm_changed', (v_entry ->> 'characterId')::uuid);
    end if;
    return next v_id;
  end loop;
end;
$$;

/*
 * Transfers between a party storage and member characters.
 * p_kind:
 * - 'deposit': the caller's own member character gives to the storage; counts at once.
 * - 'withdrawal': the caller's own member character asks the storage; pending
 *   until a DM role or the leader decides (decide_party_request).
 * - 'leader': the leader hands out from the storage to member characters; counts at once.
 * p_entries: exactly one entry for the party and one per character.
 * Returns the distribution id that groups the entries.
 */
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
      if p_kind <> 'leader' and not exists (select 1 from public.characters ch where ch.id = v_character and ch.owner_id = v_uid) then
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

/*
 * A DM role or the party leader approves or declines a withdrawal; the
 * member who asked may withdraw it while it is pending (p_decision 'withdrawn').
 */
create or replace function public.decide_party_request(p_distribution_id uuid, p_decision text)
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
  select e.campaign_id, e.author_id into v_campaign, v_author
    from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.status = 'pending'
   limit 1;
  if v_campaign is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
  select p.party_id into v_party
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and p.party_id is not null
   limit 1;
  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and p.character_id is not null
   limit 1;

  if p_decision = 'withdrawn' then
    if v_author <> v_uid then
      raise exception 'Only the member who asked withdraws a request' using errcode = '42501';
    end if;
  elsif not (private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) or private.is_party_leader(v_party, v_uid)) then
    raise exception 'DM roles or the party leader decide' using errcode = '42501';
  end if;

  update public.campaign_inventory_entries
     set status = p_decision, decided_at = now(), decided_by = v_uid
   where distribution_id = p_distribution_id and status = 'pending';

  if p_decision <> 'withdrawn' then
    perform private.write_campaign_log(v_campaign, 'inventory', 'inventory.withdrawal_decided', v_character);
  end if;
end;
$$;

revoke all on function public.decide_party_request(uuid, text) from public, anon;
grant execute on function public.decide_party_request(uuid, text) to authenticated;

/*
 * Wraps existing party entries for members who joined later. The caller must
 * be a DM role or able to read the entry (a member with a key row); each
 * target must be a member. p_rows: [{ entryId, userId, wrappedKey }].
 * Returns the number of new rows.
 */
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
      select 1 from public.campaign_inventory_parties p
       where p.entry_id = v_entry and p.party_id = p_party_id and p.campaign_id = p_campaign_id
         and (v_dm or p.recipient_id = v_uid)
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

revoke all on function public.share_party_inventory(uuid, uuid, jsonb) from public, anon;
grant execute on function public.share_party_inventory(uuid, uuid, jsonb) to authenticated;

/*
 * Party entries a current member can't read yet: pairs of entry and member
 * (owner of an active member character) without a key row. DM roles and
 * members ask, so their client can wrap the keys (share_party_inventory).
 */
create or replace function public.party_inventory_missing(p_party_id uuid)
returns table (entry_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct e.id, ch.owner_id
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id and p.party_id = p_party_id
    join public.campaign_party_members m on m.party_id = p_party_id and m.status = 'active'
    join public.characters ch on ch.id = m.character_id
   where (private.has_campaign_role(e.campaign_id, array['owner', 'co_owner', 'dm']) or private.is_party_member(p_party_id, (select auth.uid())))
     and not exists (
       select 1 from public.campaign_inventory_parties q
        where q.entry_id = e.id and q.party_id = p_party_id and q.recipient_id = ch.owner_id
     )
   limit 500;
$$;

revoke all on function public.party_inventory_missing(uuid) from public, anon;
grant execute on function public.party_inventory_missing(uuid) to authenticated;
