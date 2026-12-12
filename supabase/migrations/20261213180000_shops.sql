-- Phase H: shops and trading (plan 20261212_plan_alpha_launch, section 15).
--
-- - A shop is campaign content of kind 'shop' (visibility 'party', 'gm' for
--   a hidden shop, or 'selected' for an audience of parties and characters).
--   Name, location, merchant, prices, stock and haggling rules live in the
--   ciphertext.
-- - The merchant's cash, DM notes and the shop journal (every booked,
--   declined and undone trade) are one row of kind 'shop_secret' per shop,
--   always visibility 'gm'.
-- - A purchase or sale is an owner entry of kind 'shop' in the inventory
--   ledger, always pending: an open DM browser checks it against the rules
--   of the shop and books or declines it (decision of 12.12., "Weg 2").
--   Without a DM online it waits. The server only checks roles.
-- - Log category 'shop'; members read entries of shops they can open, the
--   owner of the character always.

alter table public.campaign_content drop constraint campaign_content_kind_check;
alter table public.campaign_content add constraint campaign_content_kind_check check (kind in (
  'commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'note', 'ruleset',
  'party', 'advancements', 'currencies', 'wiki', 'wiki_fragment', 'wiki_comment', 'encounter',
  'journal', 'journal_comment', 'world', 'calendar', 'plan_folder', 'plan_entry', 'item_conditions', 'quest', 'quest_secret',
  'shop', 'shop_secret'
));

alter table public.campaign_content
  add constraint campaign_content_shop_secret_gm check (kind <> 'shop_secret' or visibility = 'gm');

alter table public.campaign_logs drop constraint campaign_logs_category_check;
alter table public.campaign_logs add constraint campaign_logs_category_check
  check (category in ('character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter', 'journal', 'item', 'quest', 'shop'));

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
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved'
));

-- Shop requests name their shop in plaintext (the log does the same), so a
-- DM browser finds them and the server keeps one open request per character
alter table public.campaign_inventory_entries
  add column shop_id uuid references public.campaign_content(id) on delete set null;
create index idx_campaign_inventory_entries_shop on public.campaign_inventory_entries (shop_id) where shop_id is not null;

/*
 * The owner (or the member an NPC is assigned to) asks to buy or sell in a
 * shop: a pending owner entry of kind 'shop' inside the ciphertext. Returns
 * the distribution id that DM roles decide with decide_shop_trade.
 */
create or replace function public.request_shop_trade(p_campaign_id uuid, p_shop_id uuid, p_entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_distribution uuid := private.uuid_v7();
  v_id uuid;
begin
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
$$;

revoke all on function public.request_shop_trade(uuid, uuid, jsonb) from public, anon;
grant execute on function public.request_shop_trade(uuid, uuid, jsonb) to authenticated;

/*
 * DM roles (in practice the automatic booking of an open DM browser) book or
 * decline a shop request; the member who asked may withdraw it.
 */
create or replace function public.decide_shop_trade(p_distribution_id uuid, p_decision text)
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
  v_shop uuid;
begin
  if p_decision not in ('applied', 'declined', 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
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
   where distribution_id = p_distribution_id and status = 'pending';

  if p_decision = 'applied' then
    perform private.write_campaign_log(v_campaign, 'shop', 'shop.booked', v_character, null, v_shop);
  elsif p_decision = 'declined' then
    perform private.write_campaign_log(v_campaign, 'shop', 'shop.declined', v_character, null, v_shop);
  end if;
end;
$$;

revoke all on function public.decide_shop_trade(uuid, text) from public, anon;
grant execute on function public.decide_shop_trade(uuid, text) to authenticated;

/*
 * DM roles log that they undid a trade (the counter entry is a normal DM
 * entry) or that a travelling merchant moved on.
 */
create or replace function public.log_shop_event(p_campaign_id uuid, p_shop_id uuid, p_event text, p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_event not in ('shop.undone', 'shop.moved') then
    raise exception 'Unknown event' using errcode = '22023', detail = 'event';
  end if;
  if not private.has_campaign_role(p_campaign_id, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles log shop events' using errcode = '42501';
  end if;
  if not exists (select 1 from public.campaign_content c where c.id = p_shop_id and c.campaign_id = p_campaign_id and c.kind = 'shop') then
    raise exception 'Unknown shop' using errcode = '23503';
  end if;
  if p_character_id is not null and not exists (select 1 from public.characters ch where ch.id = p_character_id and ch.campaign_id = p_campaign_id) then
    raise exception 'Unknown character' using errcode = '23503';
  end if;
  perform private.write_campaign_log(p_campaign_id, 'shop', p_event, p_character_id, null, p_shop_id);
end;
$$;

revoke all on function public.log_shop_event(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.log_shop_event(uuid, uuid, text, uuid) to authenticated;

-- Members also read entries of shops they can open
drop policy "Members read their campaign log entries" on public.campaign_logs;
create policy "Members read their campaign log entries" on public.campaign_logs
  for select to authenticated
  using (
    private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    or (
      private.is_campaign_member(campaign_id)
      and (
        actor_id = (select auth.uid())
        or subject_user_id = (select auth.uid())
        or category = 'encounter'
        or exists (select 1 from public.characters c where c.id = campaign_logs.character_id and c.owner_id = (select auth.uid()))
        or (
          category in ('quest', 'shop')
          and exists (
            select 1 from public.campaign_content cc
             where cc.id = campaign_logs.content_id
               and private.can_read_campaign_content(cc.id, cc.campaign_id, cc.visibility, cc.key_version)
          )
        )
      )
    )
  );
