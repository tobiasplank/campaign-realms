-- The chest of a party gives out only what it still holds (plan
-- documentation/20261221_plan_next_stage/06_text_items.md, section 5c).
--
-- Whether a chest covers a request is checked by a browser, because the server
-- can't read what the entries say. Two browsers that approve different requests
-- in the same second both saw the same rope. Every chest therefore gets a
-- number that changes with everything that counts in it. Who takes something
-- out names the number they checked against; when it is another one by now,
-- nothing is stored (40001, storage_changed) and the browser checks again.
--
-- One lock order for everything that changes a chest: campaign, characters,
-- chests, entries, storage usage, log. private.lock_storages takes the first
-- three, private.hold_inventory_entries the entries.
--
-- Additive for the release before: it names no number and gets no comparison.

create table public.campaign_storage_counts (
  party_id    uuid primary key,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  changes     integer not null default 0 check (changes >= 0),
  foreign key (party_id, campaign_id) references public.campaign_content(id, campaign_id) on delete cascade
);
comment on table public.campaign_storage_counts is
  'A number per party storage that changes with everything that counts in it. It is compared for equality only; written only by the functions of the inventory.';

create index idx_campaign_storage_counts_campaign on public.campaign_storage_counts (campaign_id);

alter table public.campaign_storage_counts enable row level security;
revoke all on public.campaign_storage_counts from anon, authenticated;
grant select on public.campaign_storage_counts to authenticated;

create policy "DM roles and the party's members read the number of its storage"
  on public.campaign_storage_counts
  for select
  to authenticated
  using (private.is_campaign_dm(campaign_id) or (private.is_campaign_member(campaign_id) and private.is_party_member(party_id, (select auth.uid()))));

-- The chest an entry belongs to, on the entry itself: its recipients go first
-- when it is deleted, and a party without members has none
alter table public.campaign_inventory_entries
  add column party_id uuid references public.campaign_content(id) on delete set null;
create index idx_campaign_inventory_entries_party on public.campaign_inventory_entries (party_id) where party_id is not null;

-- Nothing about the entries changes: no signal, no charge
alter table public.campaign_inventory_entries disable trigger user;
update public.campaign_inventory_entries e
   set party_id = p.party_id
  from (select distinct entry_id, party_id from public.campaign_inventory_parties where party_id is not null) p
 where p.entry_id = e.id;
alter table public.campaign_inventory_entries enable trigger user;

-- Whether an entry changes what its holder has; one that waits for its check, or failed it, doesn't
create function private.entry_counts(p_status text, p_check text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status = 'applied' and coalesce(p_check, 'confirmed') = 'confirmed';
$$;
revoke all on function private.entry_counts(text, text) from public, anon, authenticated;

-- Holds campaign, characters and chests until the end of the transaction. Each
-- a statement of its own: the last one sees what the transaction before it left.
create function private.lock_storages(p_campaign_id uuid, p_character_ids uuid[], p_party_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.campaigns c where c.id = p_campaign_id for key share;
  perform private.hold_characters(p_character_ids);
  perform 1 from public.campaign_content c
    where c.id = any (p_party_ids) and c.campaign_id = p_campaign_id and c.kind = 'party'
    order by c.id
      for key share;
  insert into public.campaign_storage_counts (party_id, campaign_id)
    select c.id, c.campaign_id from public.campaign_content c
     where c.id = any (p_party_ids) and c.campaign_id = p_campaign_id and c.kind = 'party'
     order by c.id
    on conflict (party_id) do nothing;
  perform 1 from public.campaign_storage_counts s
    where s.party_id = any (p_party_ids) and s.campaign_id = p_campaign_id
    order by s.party_id
      for update;
end;
$$;
revoke all on function private.lock_storages(uuid, uuid[], uuid[]) from public, anon, authenticated;

-- p_seen: { "<party id>": number }. Called after lock_storages; a chest without a row stands at 0
create function private.require_storage_counts(p_campaign_id uuid, p_seen jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from jsonb_each_text(p_seen) seen
      left join public.campaign_storage_counts s on s.party_id = seen.key::uuid and s.campaign_id = p_campaign_id
     where coalesce(s.changes, 0) <> seen.value::integer
  ) then
    raise exception 'The storage changed meanwhile' using errcode = '40001', detail = 'storage_changed';
  end if;
end;
$$;
revoke all on function private.require_storage_counts(uuid, jsonb) from public, anon, authenticated;

-- The numbers for the answer of the inventory, read before the entries. Null
-- while the caller has no key for some entry of the chest: what such a member
-- adds up is not what the chest holds, so there is nothing to decide on.
create function public.party_storage_counts(p_campaign_id uuid, p_party_ids uuid[])
returns table(party_id uuid, changes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         case when private.is_campaign_dm(p_campaign_id) or not exists (
           select 1 from public.campaign_inventory_entries e
            where e.party_id = c.id
              and exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id)
              and not exists (select 1 from public.campaign_inventory_parties p where p.entry_id = e.id and p.recipient_id = (select auth.uid()))
         ) then coalesce(s.changes, 0) end
    from public.campaign_content c
    left join public.campaign_storage_counts s on s.party_id = c.id
   where c.campaign_id = p_campaign_id and c.kind = 'party' and c.id = any (p_party_ids)
     and (private.is_campaign_dm(p_campaign_id) or (private.is_campaign_member(p_campaign_id) and private.is_party_member(c.id, (select auth.uid()))));
$$;
revoke all on function public.party_storage_counts(uuid, uuid[]) from public, anon;
grant execute on function public.party_storage_counts(uuid, uuid[]) to authenticated;

-- The one place that raises the numbers. lock_storages has made the rows and
-- holds them; where a party is being deleted there is none left.
create function private.raise_storage_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parties uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct n.party_id order by n.party_id) into v_parties
      from new_entries n where n.party_id is not null and private.entry_counts(n.status, n.check_state);
  elsif tg_op = 'UPDATE' then
    select array_agg(distinct n.party_id order by n.party_id) into v_parties
      from new_entries n join old_entries o on o.id = n.id
     where n.party_id is not null and private.entry_counts(n.status, n.check_state) <> private.entry_counts(o.status, o.check_state);
  else
    select array_agg(distinct o.party_id order by o.party_id) into v_parties
      from old_entries o where o.party_id is not null and private.entry_counts(o.status, o.check_state);
  end if;
  if v_parties is not null then
    perform 1 from public.campaign_storage_counts s where s.party_id = any (v_parties) order by s.party_id for update;
    update public.campaign_storage_counts s set changes = s.changes + 1 where s.party_id = any (v_parties);
  end if;
  return null;
end;
$$;
revoke all on function private.raise_storage_counts() from public, anon, authenticated;

create trigger raise_storage_counts_insert
  after insert on public.campaign_inventory_entries
  referencing new table as new_entries
  for each statement execute function private.raise_storage_counts();
create trigger raise_storage_counts_update
  after update on public.campaign_inventory_entries
  referencing old table as old_entries new table as new_entries
  for each statement execute function private.raise_storage_counts();
create trigger raise_storage_counts_delete
  after delete on public.campaign_inventory_entries
  referencing old table as old_entries
  for each statement execute function private.raise_storage_counts();

-- As in 20261211170000_npc_inventory.sql, now with the chest on the entry. The
-- only function that writes entries of a chest; its callers hold the chest first
-- (scripts/db-invariants.sql names them).
create or replace function private.insert_inventory_entry(p_campaign_id uuid, p_entry jsonb, p_distribution_id uuid, p_author_role text, p_status text)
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
    (campaign_id, party_id, distribution_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_party, p_distribution_id, (select auth.uid()), p_author_role, p_status,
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

-- As in 20261211120000_party_storage.sql. p_seen: the numbers of the chests the
-- caller takes something out of; one that only receives needs none.
drop function public.record_inventory_changes(uuid, jsonb, uuid);
create function public.record_inventory_changes(p_campaign_id uuid, p_entries jsonb, p_distribution_id uuid default null, p_seen jsonb default null)
returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parties uuid[];
  v_entry jsonb;
  v_id uuid;
begin
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles change inventories directly' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) not between 1 and 200 then
    raise exception 'Between 1 and 200 entries' using errcode = '22023', detail = 'entries';
  end if;

  select coalesce(array_agg(distinct (e ->> 'partyId')::uuid), '{}') into v_parties
    from jsonb_array_elements(p_entries) e where e ? 'partyId';
  if p_seen is not null then
    if jsonb_typeof(p_seen) <> 'object' then
      raise exception 'Malformed numbers' using errcode = '22023', detail = 'seen';
    end if;
    if exists (
      select 1 from jsonb_each(p_seen) seen
       where jsonb_typeof(seen.value) <> 'number' or seen.value::text !~ '^[0-9]{1,9}$'
          or seen.key <> all (select party::text from unnest(v_parties) party)
    ) then
      raise exception 'Malformed numbers' using errcode = '22023', detail = 'seen';
    end if;
  end if;

  perform private.lock_storages(
    p_campaign_id,
    array(select (e ->> 'characterId')::uuid from jsonb_array_elements(p_entries) e where e ? 'characterId'),
    v_parties
  );
  if p_seen is not null then
    perform private.require_storage_counts(p_campaign_id, p_seen);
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
revoke all on function public.record_inventory_changes(uuid, jsonb, uuid, jsonb) from public, anon;
grant execute on function public.record_inventory_changes(uuid, jsonb, uuid, jsonb) to authenticated;

-- As in 20261225070000_leavers_take_requests_back.sql. p_seen: the number of the
-- chest, for a leader who hands out from it.
drop function public.record_party_transfer(uuid, uuid, text, jsonb);
create function public.record_party_transfer(p_campaign_id uuid, p_party_id uuid, p_kind text, p_entries jsonb, p_seen integer default null)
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
revoke all on function public.record_party_transfer(uuid, uuid, text, jsonb, integer) from public, anon;
grant execute on function public.record_party_transfer(uuid, uuid, text, jsonb, integer) to authenticated;

-- As in 20261225040000_decide_once.sql, now with the chest before the entries.
-- p_seen: the number of the chest, for an approval.
drop function public.decide_party_request(uuid, text);
create function public.decide_party_request(p_distribution_id uuid, p_decision text, p_seen integer default null)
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
revoke all on function public.decide_party_request(uuid, text, integer) from public, anon;
grant execute on function public.decide_party_request(uuid, text, integer) to authenticated;

-- As in 20261225040000_decide_once.sql, now with the chests before the entries.
create or replace function public.check_inventory_transfer(p_distribution_id uuid, p_confirmed boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_character uuid;
begin
  select e.campaign_id into v_campaign
    from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.check_state = 'waiting'
   limit 1;
  if v_campaign is null then
    return false;
  end if;
  if not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles check transfers' using errcode = '42501';
  end if;
  perform private.lock_storages(
    v_campaign,
    array(
      select distinct p.character_id from public.campaign_inventory_parties p
        join public.campaign_inventory_entries e on e.id = p.entry_id
       where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null),
    array(
      select distinct e.party_id from public.campaign_inventory_entries e
       where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.party_id is not null)
  );
  perform private.hold_inventory_entries(p_distribution_id);
  -- Another browser may have checked it while this one waited
  if not exists (
    select 1 from public.campaign_inventory_entries e
     where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and e.check_state = 'waiting'
  ) then
    return false;
  end if;
  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null
   order by e.created_at
   limit 1;

  perform set_config('app.inventory_check', 'on', true);
  update public.campaign_inventory_entries
     set check_state = case when p_confirmed then 'confirmed' else 'declined' end,
         checked_by = v_uid,
         checked_at = now(),
         status = case when p_confirmed then status else 'declined' end
   where distribution_id = p_distribution_id and check_state = 'waiting' and campaign_id = v_campaign;
  perform set_config('app.inventory_check', 'off', true);

  perform private.write_campaign_log(
    v_campaign, 'inventory',
    case when p_confirmed then 'inventory.transfer_confirmed' else 'inventory.transfer_declined' end,
    v_character
  );
  return true;
end;
$$;
revoke all on function public.check_inventory_transfer(uuid, boolean) from public, anon;
grant execute on function public.check_inventory_transfer(uuid, boolean) to authenticated;

-- As in 20261225040000_decide_once.sql, with the entry before the rows instead of
-- after them: recording one holds the character now, and whoever leaves the
-- campaign holds the character before the storage usage.
create or replace function public.save_shop_rows(
  p_campaign_id uuid,
  p_rows jsonb,
  p_distribution_id uuid default null,
  p_decision text default null,
  p_entry jsonb default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2
     or exists (select 1 from jsonb_array_elements(p_rows) r where coalesce(r ->> 'kind', '') not in ('shop', 'shop_secret'))
     or (select count(distinct r ->> 'kind') from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows)
     or (p_distribution_id is null) <> (p_decision is null)
     or p_decision not in ('applied', 'declined')
     -- What is recorded stands in the journal, or it could be recorded twice
     or (p_entry is not null and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'shop_secret')) then
    raise exception 'Malformed shop rows' using errcode = '22023';
  end if;

  -- Always the rows of the shop first, then the order, then the storage counters.
  -- The order's shop is among them also when only the secret row is stored:
  -- its decision needs it, and taking it later could cross another device's save
  perform 1 from public.campaign_content c
    where c.campaign_id = p_campaign_id
      and (c.id in (select (r ->> 'id')::uuid from jsonb_array_elements(p_rows) r)
        or c.id in (select e.shop_id from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id))
    order by c.id
      for update;

  if p_distribution_id is not null then
    perform public.decide_shop_trade(p_distribution_id, p_decision);
    -- The order belongs to this campaign and to this shop
    if not exists (
      select 1 from public.campaign_inventory_entries e
       where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id
         and not exists (select 1 from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'shop' and (r ->> 'id')::uuid is distinct from e.shop_id)
    ) then
      raise exception 'The order belongs to another shop' using errcode = '22023';
    end if;
  end if;

  -- Before the rows: they charge the storage, and an entry holds its character first
  if p_entry is not null then
    perform public.record_inventory_changes(p_campaign_id, jsonb_build_array(p_entry), null);
  end if;

  for v_row in select r from jsonb_array_elements(p_rows) r order by r ->> 'kind' loop
    perform public.save_campaign_content(
      p_campaign_id, (v_row ->> 'id')::uuid, v_row ->> 'kind', v_row ->> 'visibility',
      (v_row ->> 'keyVersion')::integer, (v_row ->> 'revision')::integer,
      decode(v_row ->> 'iv', 'base64'), decode(v_row ->> 'ciphertext', 'base64'), decode(v_row ->> 'signature', 'base64'),
      coalesce(v_row -> 'grants', '[]'::jsonb)
    );
  end loop;
end;
$$;
revoke all on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb) from public, anon;
grant execute on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb) to authenticated;
