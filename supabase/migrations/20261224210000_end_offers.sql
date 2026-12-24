-- DM roles may end an open offer between two characters (plan
-- documentation/20261221_plan_next_stage/06_text_items.md, phase 6): an
-- offer nobody answers would otherwise keep a text item from being
-- exchanged, removed or given in answer to a request. Nothing changes
-- hands, the offer counts as withdrawn and the log says who ended it.
-- Two decisions at the same moment wait for each other: the second one finds
-- nothing open, so an offer is never both accepted and ended.
-- Same signature; everything else as in
-- 20261215090000_inventory_decide_campaign_scope.sql.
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
     where e.id = p.entry_id and e.distribution_id = p_distribution_id and p.must_confirm;
  end if;

  if p_decision <> 'withdrawn' or v_author <> v_uid then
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
