-- Item conditions, phase L2 and L3 (plan 20261212_plan_alpha_launch.md, section 13).
--
-- - Owners move their own items to another condition stage (automatic wear,
--   repairs): an owner entry of kind `condition` inside the ciphertext. With
--   automatic wear it counts at once; otherwise a repair is a request that
--   DM roles decide (the check is already rolled).
-- - Log events item.repaired and item.repair_requested (category 'item').

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter', 'journal', 'item'));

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
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested'
));

/*
 * The owner (or the member an NPC is assigned to) records a condition change
 * of their character. p_mode: 'wear' and 'repair' count at once, 'request'
 * waits for a DM role. Returns the distribution id of a request, else null.
 */
create or replace function public.record_own_condition_change(p_campaign_id uuid, p_entry jsonb, p_mode text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_distribution uuid;
  v_id uuid;
begin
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
$$;

revoke all on function public.record_own_condition_change(uuid, jsonb, text) from public, anon;
grant execute on function public.record_own_condition_change(uuid, jsonb, text) to authenticated;

/*
 * DM roles accept or decline a repair request; the member who asked may
 * withdraw it. Only single owner entries without a party side qualify.
 */
create or replace function public.decide_condition_request(p_distribution_id uuid, p_decision text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
   where distribution_id = p_distribution_id and status = 'pending';

  if p_decision = 'applied' then
    perform private.write_campaign_log(v_campaign, 'item', 'item.repaired', v_character);
  end if;
end;
$$;

revoke all on function public.decide_condition_request(uuid, text) from public, anon;
grant execute on function public.decide_condition_request(uuid, text) to authenticated;
