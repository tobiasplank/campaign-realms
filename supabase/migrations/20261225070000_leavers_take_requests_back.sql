-- A character that leaves the campaign or is deleted takes everything back that
-- still waits for an answer (documentation/rules/inventory.md): withdrawals
-- from a party storage, offers and trades, orders and repairs, for both sides.
-- Until now only its requests for items were closed.
-- Names, arguments and answers stay the same, so the release before runs on.

-- As in 20261225040000_decide_once.sql, now with the characters first: the log
-- entry of a decision names the character, and deleting one holds it before
-- its entries. Taken the other way round the two would block each other.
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
      for key share;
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
