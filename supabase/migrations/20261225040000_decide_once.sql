-- Decided once, booked once (documentation/rules/shops.md and inventory.md).
-- Two devices that decided the same request at the same moment both heard
-- "done": the functions read the waiting entry without holding it. Now the
-- entry is held first, and the second hears that it is decided
-- (request_not_found). A shop's order, its stock, cash and journal are stored
-- in one step (save_shop_rows), and a distribution id is written only once.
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
     or (select count(*) from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id) <> 1
     or exists (
       select 1 from public.campaign_inventory_parties p
         join public.campaign_inventory_entries e on e.id = p.entry_id
        where e.distribution_id = p_distribution_id and p.party_id is not null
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
   where e.distribution_id = p_distribution_id and p.character_id is not null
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

CREATE OR REPLACE FUNCTION public.record_inventory_changes(p_campaign_id uuid, p_entries jsonb, p_distribution_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- A distribution is written once: who sends it again, or at the same moment, hears so
  if p_distribution_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('distribution:' || p_distribution_id::text, 0));
    if exists (select 1 from public.campaign_inventory_entries e where e.distribution_id = p_distribution_id) then
      raise exception 'The distribution is recorded already' using errcode = '23505', detail = 'distribution_recorded';
    end if;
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
$function$;

-- One or both rows of a shop (kind 'shop' and 'shop_secret') and, with
-- p_distribution_id, the decision of an order, in one transaction: a refused
-- decision stores no row, an outdated row decides nothing. Runs with the
-- caller's rights, so RLS and the checks of save_campaign_content hold.
create or replace function public.save_shop_rows(
  p_campaign_id uuid,
  p_rows jsonb,
  p_distribution_id uuid default null,
  p_decision text default null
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
     or p_decision not in ('applied', 'declined') then
    raise exception 'Malformed shop rows' using errcode = '22023';
  end if;

  -- Always the rows of the shop first, then the order, then the storage counters
  perform 1 from public.campaign_content c
    where c.campaign_id = p_campaign_id and c.id in (select (r ->> 'id')::uuid from jsonb_array_elements(p_rows) r)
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
end;
$$;
revoke all on function public.save_shop_rows(uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.save_shop_rows(uuid, jsonb, uuid, text) to authenticated, service_role;
