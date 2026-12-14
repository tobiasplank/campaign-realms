-- Audit WP-05c: transfers checked by a DM browser
-- (documentation/20261214_audit_fixplan.md).
--
-- The receiving side of a deposit, gift or trade was checked only on the
-- giving side, and only the giver's readers see that side. A modified client
-- could deposit coins its character doesn't hold, and the storage side
-- counted for every member. Now such transfers wait for a DM browser: it
-- reads both sides, checks the givers' holdings and confirms or declines.
-- Every reader counts a waiting transfer not at all and a confirmed one in
-- full, so all views agree. Transfers written only by DM roles (NPCs they
-- play) need no check. Entries written before this migration keep counting
-- as before.

-- ------------------------------------------------------------------------------
-- 1. Check state
-- ------------------------------------------------------------------------------

alter table public.campaign_inventory_entries
  add column check_state text check (check_state in ('waiting', 'confirmed', 'declined')),
  add column checked_by uuid references auth.users(id) on delete set null,
  add column checked_at timestamptz;

comment on column public.campaign_inventory_entries.check_state is
  'Deposits, gifts and trades of members: waiting until a DM browser checked the givers'' holdings (audit WP-05c); null for every other entry.';

create index idx_campaign_inventory_entries_check_waiting
  on public.campaign_inventory_entries (campaign_id, created_at) where check_state = 'waiting';

-- The check fields change only through the functions below
create or replace function private.protect_inventory_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.inventory_check', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.check_state := null;
    new.checked_by := null;
    new.checked_at := null;
  else
    new.check_state := old.check_state;
    new.checked_by := old.checked_by;
    new.checked_at := old.checked_at;
  end if;
  return new;
end;
$$;

create trigger protect_inventory_check
  before insert or update on public.campaign_inventory_entries
  for each row execute function private.protect_inventory_check();

/*
 * Marks an applied gift or trade as waiting for a DM browser, unless every
 * character of it is played by a DM role (the reader of an NPC without
 * controller, or a DM's own character).
 */
create or replace function private.await_transfer_check(p_distribution_id uuid, p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.campaign_inventory_entries e
      join public.campaign_inventory_parties p on p.entry_id = e.id and p.character_id is not null
     where e.distribution_id = p_distribution_id
       and not private.user_has_campaign_role(p_campaign_id, private.character_reader(p.character_id), array['owner', 'co_owner', 'dm'])
  ) then
    perform set_config('app.inventory_check', 'on', true);
    update public.campaign_inventory_entries
       set check_state = 'waiting'
     where distribution_id = p_distribution_id and status = 'applied';
    perform set_config('app.inventory_check', 'off', true);
  end if;
end;
$$;

revoke all on function private.await_transfer_check(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. Writing: deposits, gifts and trades wait
-- ------------------------------------------------------------------------------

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

create or replace function public.decide_character_trade(p_distribution_id uuid, p_decision text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_author uuid;
  v_to uuid;
  v_kind text;
begin
  if p_decision not in ('applied', 'declined', 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
  select e.campaign_id, e.author_id, p.character_id into v_campaign, v_author, v_to
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id and p.must_confirm
   where e.distribution_id = p_distribution_id and e.status = 'pending'
   limit 1;
  if v_campaign is null then
    raise exception 'No open offer' using errcode = 'P0002', detail = 'offer_not_found';
  end if;

  if p_decision = 'withdrawn' then
    if v_author <> v_uid then
      raise exception 'Only the member who offered withdraws an offer' using errcode = '42501';
    end if;
  else
    select ch.kind into v_kind from public.characters ch where ch.id = v_to;
    if not (
      private.character_reader(v_to) = v_uid
      or (v_kind = 'npc' and private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']))
    ) then
      raise exception 'Only the receiving character decides' using errcode = '42501';
    end if;
  end if;

  update public.campaign_inventory_entries
     set status = p_decision, decided_at = now(), decided_by = v_uid
   where distribution_id = p_distribution_id and status = 'pending';
  if p_decision = 'applied' then
    perform private.await_transfer_check(p_distribution_id, v_campaign);
    update public.campaign_inventory_parties p
       set confirmed_at = now()
      from public.campaign_inventory_entries e
     where e.id = p.entry_id and e.distribution_id = p_distribution_id and p.must_confirm;
  end if;

  if p_decision <> 'withdrawn' then
    perform private.write_campaign_log(
      v_campaign, 'inventory',
      case when p_decision = 'applied' then 'inventory.trade_accepted' else 'inventory.trade_declined' end,
      v_to
    );
  end if;
end;
$$;

create or replace function public.confirm_character_trade(p_trade_id uuid, p_distribution_id uuid, p_confirmed boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trade public.campaign_trades;
  v_side text;
begin
  select * into v_trade from public.campaign_trades t where t.id = p_trade_id for update;
  if v_trade.id is null or v_trade.status <> 'open' then
    raise exception 'No open trade' using errcode = 'P0002', detail = 'trade_not_found';
  end if;
  v_side := private.trade_side(v_trade);
  if v_side is null then
    raise exception 'Only the two sides confirm a trade' using errcode = '42501';
  end if;
  if v_trade.distribution_id <> p_distribution_id then
    raise exception 'The trade changed meanwhile' using errcode = '40001', detail = 'trade_changed';
  end if;

  if v_side = 'from' then
    v_trade.from_confirmed := p_confirmed;
  else
    v_trade.to_confirmed := p_confirmed;
  end if;

  if v_trade.from_confirmed and v_trade.to_confirmed then
    update public.campaign_inventory_entries
       set status = 'applied', decided_at = now(), decided_by = v_uid
     where distribution_id = v_trade.distribution_id and status = 'pending';
    perform private.await_transfer_check(v_trade.distribution_id, v_trade.campaign_id);
    update public.campaign_trades
       set status = 'completed', from_confirmed = true, to_confirmed = true, updated_at = now()
     where id = p_trade_id;
    perform private.write_campaign_log(v_trade.campaign_id, 'inventory', 'inventory.trade_accepted', v_trade.to_character_id);
    return 'completed';
  end if;

  update public.campaign_trades
     set from_confirmed = v_trade.from_confirmed, to_confirmed = v_trade.to_confirmed, updated_at = now()
   where id = p_trade_id;
  return 'open';
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. Checking
-- ------------------------------------------------------------------------------

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated', 'character.handed_over',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged', 'inventory.used', 'inventory.undone',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'inventory.transfer_confirmed', 'inventory.transfer_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved'
));

/*
 * A DM role confirms (the givers hold what they give) or declines a waiting
 * transfer. Declining sets every entry of it to 'declined', so neither side
 * counts. Returns false when another browser decided it first.
 */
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
  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and p.character_id is not null
   order by e.created_at
   limit 1;

  perform set_config('app.inventory_check', 'on', true);
  update public.campaign_inventory_entries
     set check_state = case when p_confirmed then 'confirmed' else 'declined' end,
         checked_by = v_uid,
         checked_at = now(),
         status = case when p_confirmed then status else 'declined' end
   where distribution_id = p_distribution_id and check_state = 'waiting';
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
