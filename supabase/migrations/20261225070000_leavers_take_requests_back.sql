-- A character that leaves the campaign or is deleted takes everything back that
-- still waits for an answer (documentation/rules/inventory.md): withdrawals
-- from a party storage, offers and trades, orders and repairs, for both sides.
-- Until now only its requests for items were closed.
-- Names, arguments and answers stay the same, so the release before runs on.

-- As in 20261225040000_decide_once.sql, now with the characters first: the log
-- entry of a decision names the character, and deleting one holds it before
-- its entries. Taken the other way round the two would block each other.
-- `for share`, because `for key share` lets a character leave meanwhile.
create or replace function private.hold_inventory_entries(p_distribution_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.characters c
    where c.id in (
      select p.character_id from public.campaign_inventory_parties p
        join public.campaign_inventory_entries e on e.id = p.entry_id
       where e.distribution_id = p_distribution_id and p.character_id is not null)
    order by c.id
      for share;
  perform 1 from public.campaign_inventory_entries e
    where e.distribution_id = p_distribution_id
    order by e.id
      for update;
end;
$$;
revoke all on function private.hold_inventory_entries(uuid) from public, anon, authenticated;

-- As before, but holding the character and the entries through the shared step
CREATE OR REPLACE FUNCTION public.decide_character_trade(p_distribution_id uuid, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- A statement of its own: what follows reads what the first decision left
  perform private.hold_inventory_entries(p_distribution_id);
  select e.campaign_id, e.author_id, p.character_id into v_campaign, v_author, v_to
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id and p.must_confirm
   where e.distribution_id = p_distribution_id and e.status = 'pending'
   limit 1;
  if v_campaign is null then
    raise exception 'No open offer' using errcode = 'P0002', detail = 'offer_not_found';
  end if;

  if p_decision = 'withdrawn' then
    if v_author <> v_uid and not private.is_campaign_dm(v_campaign) then
      raise exception 'Only the member who offered, or a DM role, ends an offer' using errcode = '42501';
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
   where distribution_id = p_distribution_id and status = 'pending' and campaign_id = v_campaign;
  if p_decision = 'applied' then
    perform private.await_transfer_check(p_distribution_id, v_campaign);
    update public.campaign_inventory_parties p
       set confirmed_at = now()
      from public.campaign_inventory_entries e
     where e.id = p.entry_id and e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.must_confirm;
  end if;

  if p_decision <> 'withdrawn' or v_author <> v_uid then
    perform private.write_campaign_log(
      v_campaign, 'inventory',
      case when p_decision = 'applied' then 'inventory.trade_accepted' else 'inventory.trade_declined' end,
      v_to
    );
  end if;
end;
$function$;

-- Holds characters until the transaction ends. Leaving waits for that, and who
-- comes second reads what the first one left: a request written while its
-- character leaves would otherwise stay open for good.
create function private.hold_characters(p_character_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.characters c
    where c.id = any (p_character_ids)
    order by c.id
      for share;
end;
$$;
revoke all on function private.hold_characters(uuid[]) from public, anon, authenticated;

-- What asks for something holds its characters before it checks them, as
-- request_item does; what changes a trade holds both before the trade, the
-- order in which a leaving character takes them. Otherwise as before.
CREATE OR REPLACE FUNCTION public.request_shop_trade(p_campaign_id uuid, p_shop_id uuid, p_entry jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_distribution uuid := private.uuid_v7();
  v_id uuid;
begin
  perform private.hold_characters(array[v_character]);
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner trades for their character' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.campaign_content c
     where c.id = p_shop_id and c.campaign_id = p_campaign_id and c.kind = 'shop'
       and private.can_read_campaign_content(c.id, c.campaign_id, c.visibility, c.key_version)
  ) then
    raise exception 'Unknown shop' using errcode = '23503';
  end if;
  -- One open request per character and shop
  if exists (
    select 1 from public.campaign_inventory_entries e
      join public.campaign_inventory_parties p on p.entry_id = e.id
     where e.campaign_id = p_campaign_id and e.status = 'pending' and e.author_role = 'owner'
       and e.shop_id = p_shop_id and p.character_id = v_character
  ) then
    raise exception 'A request is already waiting' using errcode = '23505', detail = 'shop_request_open';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, distribution_id, shop_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature)
  values (
    p_campaign_id, v_uid, 'owner', 'pending', v_distribution, p_shop_id,
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64')
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  perform private.write_campaign_log(p_campaign_id, 'shop', 'shop.requested', v_character, null, p_shop_id);
  return v_distribution;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_own_condition_change(p_campaign_id uuid, p_entry jsonb, p_mode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_distribution uuid;
  v_id uuid;
begin
  perform private.hold_characters(array[v_character]);
  if p_mode not in ('wear', 'repair', 'request') then
    raise exception 'Unknown mode' using errcode = '22023', detail = 'mode';
  end if;
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner changes the condition of their items' using errcode = '42501';
  end if;
  if p_mode = 'request' then
    v_distribution := private.uuid_v7();
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, distribution_id, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_uid, 'owner', case when p_mode = 'request' then 'pending' else 'applied' end, v_distribution,
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    case when p_mode = 'request' then null else now() end
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  if p_mode = 'repair' then
    perform private.write_campaign_log(p_campaign_id, 'item', 'item.repaired', v_character);
  elsif p_mode = 'request' then
    perform private.write_campaign_log(p_campaign_id, 'item', 'item.repair_requested', v_character);
  end if;
  return v_distribution;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_character_trade(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_distribution uuid := private.uuid_v7();
  v_entry jsonb;
  v_character uuid;
  v_seen uuid[] := '{}';
  v_to_entry uuid;
  v_id uuid;
begin
  perform private.hold_characters(array[p_from, p_to]);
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
$function$;

CREATE OR REPLACE FUNCTION public.open_character_trade(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_trade uuid;
  v_distribution uuid;
begin
  perform private.hold_characters(array[p_from, p_to]);
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Members only' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'A trade needs two characters' using errcode = '22023', detail = 'characters';
  end if;
  if (select count(*) from public.characters ch where ch.id in (p_from, p_to) and ch.campaign_id = p_campaign_id) <> 2 then
    raise exception 'Both characters belong to this campaign' using errcode = '23514', detail = 'character_not_in_campaign';
  end if;
  if not private.acts_for_character(p_from) then
    raise exception 'Members trade for characters they play' using errcode = '42501';
  end if;
  -- Each side needs someone else to answer for it (an NPC of your own is given, not traded)
  if private.acts_for_character(p_to) then
    raise exception 'A trade needs another side' using errcode = '22023', detail = 'same_side';
  end if;
  -- A small cap keeps the table of open negotiations readable
  if (select count(*) from public.campaign_trades t where t.status = 'open' and p_from in (t.from_character_id, t.to_character_id)) >= 20 then
    raise exception 'Too many open trades' using errcode = '23514', detail = 'too_many_trades';
  end if;

  v_distribution := private.insert_trade_pair(p_campaign_id, p_from, p_to, p_entries);
  insert into public.campaign_trades (campaign_id, from_character_id, to_character_id, created_by, distribution_id, changed_by_side)
  values (p_campaign_id, p_from, p_to, v_uid, v_distribution, 'from')
  returning id into v_trade;

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.trade_offered', p_to);
  return v_trade;
end;
$function$;

CREATE OR REPLACE FUNCTION public.revise_character_trade(p_trade_id uuid, p_distribution_id uuid, p_entries jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_trade public.campaign_trades;
  v_side text;
  v_distribution uuid;
begin
  perform private.hold_characters(array(select unnest(array[t.from_character_id, t.to_character_id]) from public.campaign_trades t where t.id = p_trade_id));
  select * into v_trade from public.campaign_trades t where t.id = p_trade_id for update;
  if v_trade.id is null or v_trade.status <> 'open' then
    raise exception 'No open trade' using errcode = 'P0002', detail = 'trade_not_found';
  end if;
  v_side := private.trade_side(v_trade);
  if v_side is null then
    raise exception 'Only the two sides change a trade' using errcode = '42501';
  end if;
  if v_trade.distribution_id <> p_distribution_id then
    raise exception 'The trade changed meanwhile' using errcode = '40001', detail = 'trade_changed';
  end if;

  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
   where distribution_id = v_trade.distribution_id and status = 'pending' and campaign_id = v_trade.campaign_id;
  v_distribution := private.insert_trade_pair(v_trade.campaign_id, v_trade.from_character_id, v_trade.to_character_id, p_entries);
  update public.campaign_trades
     set distribution_id = v_distribution, changed_by_side = v_side,
         from_confirmed = false, to_confirmed = false, updated_at = now()
   where id = p_trade_id;
  return v_distribution;
end;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_character_trade(p_trade_id uuid, p_distribution_id uuid, p_confirmed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_trade public.campaign_trades;
  v_side text;
begin
  perform private.hold_characters(array(select unnest(array[t.from_character_id, t.to_character_id]) from public.campaign_trades t where t.id = p_trade_id));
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
     where distribution_id = v_trade.distribution_id and status = 'pending' and campaign_id = v_trade.campaign_id;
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
$function$;

CREATE OR REPLACE FUNCTION public.cancel_character_trade(p_trade_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_trade public.campaign_trades;
begin
  perform private.hold_characters(array(select unnest(array[t.from_character_id, t.to_character_id]) from public.campaign_trades t where t.id = p_trade_id));
  select * into v_trade from public.campaign_trades t where t.id = p_trade_id for update;
  if v_trade.id is null or v_trade.status <> 'open' then
    return;
  end if;
  if private.trade_side(v_trade) is null then
    raise exception 'Only the two sides end a trade' using errcode = '42501';
  end if;
  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
   where distribution_id = v_trade.distribution_id and status = 'pending' and campaign_id = v_trade.campaign_id;
  update public.campaign_trades set status = 'cancelled', updated_at = now() where id = p_trade_id;
  perform private.write_campaign_log(v_trade.campaign_id, 'inventory', 'inventory.trade_declined', v_trade.to_character_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_party_transfer(p_campaign_id uuid, p_party_id uuid, p_kind text, p_entries jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  perform private.hold_characters(array(select (e ->> 'characterId')::uuid from jsonb_array_elements(p_entries) e where e ? 'characterId'));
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
$function$;

-- Both triggers of 20261224200000_item_requests.sql keep calling it. Leaving
-- while someone decides: one waits for the other, and what is decided stays.
create or replace function private.withdraw_item_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open uuid[];
begin
  -- A negotiation before its entries, as confirming one does
  update public.campaign_trades t
     set status = 'cancelled', updated_at = now()
   where t.campaign_id = old.campaign_id and t.status = 'open' and old.id in (t.from_character_id, t.to_character_id);

  select coalesce(array_agg(distinct e.distribution_id), '{}') into v_open
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where p.character_id = old.id and e.campaign_id = old.campaign_id and e.status = 'pending';
  perform 1 from public.campaign_inventory_entries e
    where e.campaign_id = old.campaign_id and e.distribution_id = any (v_open)
    order by e.id
      for update;
  update public.campaign_inventory_entries e
     set status = 'withdrawn', decided_at = now(), decided_by = null
   where e.campaign_id = old.campaign_id and e.distribution_id = any (v_open) and e.status = 'pending';
  return case when tg_op = 'DELETE' then old else null end;
end;
$$;
revoke all on function private.withdraw_item_requests() from public, anon, authenticated;

-- What characters who are already gone left waiting. An entry that lost its
-- character has no holder any more; the other side is found by the distribution.
update public.campaign_trades t
   set status = 'cancelled', updated_at = now()
 where t.status = 'open'
   and (select count(*) from public.characters c where c.id in (t.from_character_id, t.to_character_id) and c.campaign_id = t.campaign_id) < 2;

update public.campaign_inventory_entries e
   set status = 'withdrawn', decided_at = now(), decided_by = null
 where e.status = 'pending'
   and exists (
     select 1 from public.campaign_inventory_entries o
      where (o.id = e.id or (o.distribution_id = e.distribution_id and o.campaign_id = e.campaign_id))
        and o.status = 'pending'
        and not exists (
          select 1 from public.campaign_inventory_parties p
            left join public.characters c on c.id = p.character_id
           where p.entry_id = o.id and (p.party_id is not null or c.campaign_id = o.campaign_id)));
