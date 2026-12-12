-- Phase P2d: gifts and trades between characters
-- (plan 20261211_plan_campaign_dashboard_modules.md, section 3).
--
-- A member offers coins and items from a character they read (their own,
-- or an NPC assigned to them) to another character of the campaign, and may
-- ask for coins in return. One offer writes two entries with a shared
-- distribution_id, one per character, both 'pending'. The other character's
-- holder row carries must_confirm; its reader (the owner, the member the NPC
-- is assigned to, or for NPCs also a DM role) accepts or declines, the member
-- who offered may withdraw while it is open. Only then do both sides count.
-- The server can't see amounts; clients check that both sides balance.

-- ------------------------------------------------------------------------------
-- 1. Campaign log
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
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended'
));

-- ------------------------------------------------------------------------------
-- 2. Offering
-- ------------------------------------------------------------------------------

/*
 * The caller offers from p_from (a character they read) to p_to. p_entries
 * holds exactly one character entry for each (see
 * private.insert_inventory_entry). Returns the distribution id.
 */
create or replace function public.record_character_trade(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb)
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
  v_seen uuid[] := '{}';
  v_to_entry uuid;
  v_id uuid;
begin
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Members only' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'A trade needs two characters' using errcode = '22023', detail = 'characters';
  end if;
  if (select count(*) from public.characters ch where ch.id in (p_from, p_to) and ch.campaign_id = p_campaign_id) <> 2 then
    raise exception 'Both characters belong to this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
  end if;
  if private.character_reader(p_from) is distinct from v_uid then
    raise exception 'Members offer from characters they play' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) <> 2 then
    raise exception 'One entry per character' using errcode = '22023', detail = 'entries';
  end if;

  for v_entry in select e from jsonb_array_elements(p_entries) e loop
    if v_entry ? 'partyId' then
      raise exception 'Trades are between characters' using errcode = '22023', detail = 'holder';
    end if;
    v_character := (v_entry ->> 'characterId')::uuid;
    if v_character not in (p_from, p_to) or v_character = any(v_seen) then
      raise exception 'One entry per character' using errcode = '22023', detail = 'entries';
    end if;
    v_seen := v_seen || v_character;
    v_id := private.insert_inventory_entry(p_campaign_id, v_entry, v_distribution, 'owner', 'pending');
    if v_character = p_to then v_to_entry := v_id; end if;
  end loop;

  update public.campaign_inventory_parties
     set must_confirm = true
   where entry_id = v_to_entry and character_id = p_to;

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.trade_offered', p_to);
  return v_distribution;
end;
$$;

revoke all on function public.record_character_trade(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.record_character_trade(uuid, uuid, uuid, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Deciding
-- ------------------------------------------------------------------------------

/*
 * The reader of the character an offer is made to accepts ('applied') or
 * declines it; for an NPC DM roles may as well. The member who offered may
 * withdraw it while it is open.
 */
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

revoke all on function public.decide_character_trade(uuid, text) from public, anon;
grant execute on function public.decide_character_trade(uuid, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Withdrawal requests stay party matters
-- ------------------------------------------------------------------------------

-- Same as before, but only for transfers with a party storage: an open trade
-- between characters is never decided by a DM role or a leader here.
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
  select p.party_id into v_party
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and p.party_id is not null
   limit 1;
  if v_campaign is null or v_party is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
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
