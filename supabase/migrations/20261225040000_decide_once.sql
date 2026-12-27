-- Decided once, booked once (documentation/rules/shops.md and inventory.md).
-- Two devices that decided the same request at the same moment both heard
-- "done": the functions read the waiting entry without holding it. Now the
-- entry is held first, and the second hears that it is decided
-- (request_not_found). A shop's order, its stock, cash and journal, and what
-- the smith gives back or an undo takes back, are stored in one step
-- (save_shop_rows).
-- DM roles choose the distribution id of their own entries, so the same id may
-- stand in two campaigns: everything looked up by it now also matches the
-- campaign whose role check passed, as 20261215090000 did for the updates.
-- Every function keeps its name and arguments, so the release before runs on.

-- Holds the entries of a request until the transaction ends. A statement of
-- its own: what the caller reads next is what an earlier decision left.
create or replace function private.hold_inventory_entries(p_distribution_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.campaign_inventory_entries e
    where e.distribution_id = p_distribution_id
    order by e.id
      for update;
end;
$$;
revoke all on function private.hold_inventory_entries(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.decide_shop_trade(p_distribution_id uuid, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_author uuid;
  v_character uuid;
  v_shop uuid;
begin
  if p_decision not in ('applied', 'declined', 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
  -- The log entry names the shop: hold it before the order, as a booking does
  perform 1 from public.campaign_content c
    where c.id in (select e.shop_id from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id)
    order by c.id
      for key share;
  perform private.hold_inventory_entries(p_distribution_id);
  select e.campaign_id, e.author_id, p.character_id, e.shop_id into v_campaign, v_author, v_character, v_shop
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id
   where e.distribution_id = p_distribution_id and e.status = 'pending' and e.author_role = 'owner'
     and e.shop_id is not null and p.character_id is not null
   limit 1;
  if v_campaign is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;

  if p_decision = 'withdrawn' then
    if v_author <> v_uid then
      raise exception 'Only the member who asked withdraws a request' using errcode = '42501';
    end if;
  elsif not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'DM roles decide' using errcode = '42501';
  end if;

  update public.campaign_inventory_entries
     set status = p_decision, decided_at = now(), decided_by = v_uid
   where distribution_id = p_distribution_id and status = 'pending' and campaign_id = v_campaign;

  if p_decision = 'applied' then
    perform private.write_campaign_log(v_campaign, 'shop', 'shop.booked', v_character, null, v_shop);
  elsif p_decision = 'declined' then
    perform private.write_campaign_log(v_campaign, 'shop', 'shop.declined', v_character, null, v_shop);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decide_party_request(p_distribution_id uuid, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform private.hold_inventory_entries(p_distribution_id);
  select e.campaign_id, e.author_id into v_campaign, v_author
    from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.status = 'pending'
   limit 1;
  select p.party_id into v_party
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.party_id is not null
   limit 1;
  if v_campaign is null or v_party is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
  select p.character_id into v_character
    from public.campaign_inventory_parties p
    join public.campaign_inventory_entries e on e.id = p.entry_id
   where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.character_id is not null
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
   where distribution_id = p_distribution_id and status = 'pending' and campaign_id = v_campaign;

  if p_decision <> 'withdrawn' then
    perform private.write_campaign_log(v_campaign, 'inventory', 'inventory.withdrawal_decided', v_character);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decide_condition_request(p_distribution_id uuid, p_decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_author uuid;
  v_character uuid;
begin
  if p_decision not in ('applied', 'declined', 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
  perform private.hold_inventory_entries(p_distribution_id);
  select e.campaign_id, e.author_id, p.character_id into v_campaign, v_author, v_character
    from public.campaign_inventory_entries e
    join public.campaign_inventory_parties p on p.entry_id = e.id
   where e.distribution_id = p_distribution_id and e.status = 'pending' and e.author_role = 'owner'
     and p.character_id is not null
   limit 1;
  if v_campaign is null
     or (select count(*) from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign) <> 1
     or exists (
       select 1 from public.campaign_inventory_parties p
         join public.campaign_inventory_entries e on e.id = p.entry_id
        where e.distribution_id = p_distribution_id and e.campaign_id = v_campaign and p.party_id is not null
     ) then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;

  if p_decision = 'withdrawn' then
    if v_author <> v_uid then
      raise exception 'Only the member who asked withdraws a request' using errcode = '42501';
    end if;
  elsif not private.has_campaign_role(v_campaign, array['owner', 'co_owner', 'dm']) then
    raise exception 'DM roles decide' using errcode = '42501';
  end if;

  update public.campaign_inventory_entries
     set status = p_decision, decided_at = now(), decided_by = v_uid
   where distribution_id = p_distribution_id and status = 'pending' and campaign_id = v_campaign;

  if p_decision = 'applied' then
    perform private.write_campaign_log(v_campaign, 'item', 'item.repaired', v_character);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_inventory_transfer(p_distribution_id uuid, p_confirmed boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_campaign uuid;
  v_character uuid;
begin
  perform private.hold_inventory_entries(p_distribution_id);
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
$function$;

CREATE OR REPLACE FUNCTION private.await_transfer_check(p_distribution_id uuid, p_campaign_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (
    select 1
      from public.campaign_inventory_entries e
      join public.campaign_inventory_parties p on p.entry_id = e.id and p.character_id is not null
     where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id
       and not private.user_has_campaign_role(p_campaign_id, private.character_reader(p.character_id), array['owner', 'co_owner', 'dm'])
  ) then
    perform set_config('app.inventory_check', 'on', true);
    update public.campaign_inventory_entries
       set check_state = 'waiting'
     where distribution_id = p_distribution_id and campaign_id = p_campaign_id and status = 'applied';
    perform set_config('app.inventory_check', 'off', true);
  end if;
end;
$function$;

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
  perform 1 from public.campaign_inventory_entries e
    where e.distribution_id = p_distribution_id and e.status = 'pending'
    order by e.id
      for update;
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

-- One or both rows of a shop (kind 'shop' and 'shop_secret') in one
-- transaction with what belongs to them: the decision of an order
-- (p_distribution_id) and an entry of the DM role for the customer (p_entry:
-- repaired items back, or the counter entry of an undo). A refused decision
-- stores nothing, an outdated row decides and records nothing. Runs with the
-- caller's rights, so RLS and the checks of save_campaign_content hold.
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

  for v_row in select r from jsonb_array_elements(p_rows) r order by r ->> 'kind' loop
    perform public.save_campaign_content(
      p_campaign_id, (v_row ->> 'id')::uuid, v_row ->> 'kind', v_row ->> 'visibility',
      (v_row ->> 'keyVersion')::integer, (v_row ->> 'revision')::integer,
      decode(v_row ->> 'iv', 'base64'), decode(v_row ->> 'ciphertext', 'base64'), decode(v_row ->> 'signature', 'base64'),
      coalesce(v_row -> 'grants', '[]'::jsonb)
    );
  end loop;

  if p_entry is not null then
    perform public.record_inventory_changes(p_campaign_id, jsonb_build_array(p_entry), null);
  end if;
end;
$$;
revoke all on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb) from public, anon;
grant execute on function public.save_shop_rows(uuid, jsonb, uuid, text, jsonb) to authenticated, service_role;
