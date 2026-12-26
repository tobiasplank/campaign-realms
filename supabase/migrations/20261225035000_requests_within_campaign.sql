-- Requests, transfer checks and offers of the inventory read and change only
-- entries of their own campaign (documentation/rules/inventory.md), like the
-- updates since 20261215090000. Names, arguments and answers stay the same, so
-- the release before runs on.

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
