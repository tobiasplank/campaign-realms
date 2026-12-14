-- Trade negotiations between characters (inventory tab, follow-up of phase P2d).
--
-- A gift stays a single offer the other side accepts (record_character_trade).
-- A trade is negotiated: each side puts coins and items on the table, both
-- see the other side live, and the trade happens once both confirmed the
-- same state. Every state of the table is a pair of pending inventory
-- entries (one per character, both listing both lines, sealed for each
-- holder) written by the side that changed it; the previous pair is
-- withdrawn. The pair has no must_confirm, so decide_character_trade never
-- applies it: only confirm_character_trade does, when both sides confirmed.
--
-- A side is acted for by the character's reader (the owner; for an NPC the
-- member it is assigned to, else its DM owner) and, for NPCs, DM roles.
-- The server sees ids, flags and timestamps only; amounts stay encrypted.

-- ------------------------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------------------------

create table public.campaign_trades (
  id uuid primary key default private.uuid_v7(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  from_character_id uuid not null references public.characters(id) on delete cascade,
  to_character_id uuid not null references public.characters(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'completed', 'cancelled')),
  -- The pair of pending entries that shows the current table
  distribution_id uuid not null,
  -- The side that wrote the current pair; the other side has to answer
  changed_by_side text not null check (changed_by_side in ('from', 'to')),
  from_confirmed boolean not null default false,
  to_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_character_id <> to_character_id)
);

create index idx_campaign_trades_campaign on public.campaign_trades (campaign_id, status);
create index idx_campaign_trades_from on public.campaign_trades (from_character_id) where status = 'open';
create index idx_campaign_trades_to on public.campaign_trades (to_character_id) where status = 'open';
create unique index idx_campaign_trades_distribution on public.campaign_trades (distribution_id);

alter table public.campaign_trades enable row level security;

/* Whether the caller acts for a character in a trade */
create or replace function private.acts_for_character(p_character_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.characters ch
     where ch.id = p_character_id
       and (
         private.character_reader(ch.id) = (select auth.uid())
         or (ch.kind = 'npc' and ch.campaign_id is not null and private.has_campaign_role(ch.campaign_id, array['owner', 'co_owner', 'dm']))
       )
  );
$$;

revoke all on function private.acts_for_character(uuid) from public, anon;
grant execute on function private.acts_for_character(uuid) to authenticated;

-- Both sides read their negotiations; DM roles read every one of their campaign
create policy campaign_trades_select on public.campaign_trades
  for select to authenticated
  using (
    private.acts_for_character(from_character_id)
    or private.acts_for_character(to_character_id)
    or private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
  );

create trigger broadcast_change
  after insert or update or delete on public.campaign_trades
  for each row execute function private.broadcast_change();

-- ------------------------------------------------------------------------------
-- 2. Writing a state of the table
-- ------------------------------------------------------------------------------

/*
 * Inserts the pair of pending entries for a state of the table. p_entries
 * holds exactly one character entry for each side (see
 * private.insert_inventory_entry). Returns the distribution id.
 */
create or replace function private.insert_trade_pair(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_distribution uuid := private.uuid_v7();
  v_entry jsonb;
  v_character uuid;
  v_seen uuid[] := '{}';
begin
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
    perform private.insert_inventory_entry(p_campaign_id, v_entry, v_distribution, 'owner', 'pending');
  end loop;
  return v_distribution;
end;
$$;

revoke all on function private.insert_trade_pair(uuid, uuid, uuid, jsonb) from public, anon;

/*
 * Opens a negotiation from p_from (a character the caller acts for) with
 * p_to. Returns the trade id.
 */
create or replace function public.open_character_trade(p_campaign_id uuid, p_from uuid, p_to uuid, p_entries jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trade uuid;
  v_distribution uuid;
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
$$;

revoke all on function public.open_character_trade(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.open_character_trade(uuid, uuid, uuid, jsonb) to authenticated;

/* The side the caller acts for: 'from', 'to' or null (both: the from side, the one that started) */
create or replace function private.trade_side(p_trade public.campaign_trades)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.acts_for_character(p_trade.from_character_id) then 'from'
    when private.acts_for_character(p_trade.to_character_id) then 'to'
  end;
$$;

revoke all on function private.trade_side(public.campaign_trades) from public, anon;

/*
 * A side changes what is on the table: the current pair is withdrawn, the
 * new one replaces it and both confirmations are cleared. p_distribution_id
 * names the state the caller changed, so a change made meanwhile by the
 * other side is never overwritten.
 */
create or replace function public.revise_character_trade(p_trade_id uuid, p_distribution_id uuid, p_entries jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
   where distribution_id = v_trade.distribution_id and status = 'pending';
  v_distribution := private.insert_trade_pair(v_trade.campaign_id, v_trade.from_character_id, v_trade.to_character_id, p_entries);
  update public.campaign_trades
     set distribution_id = v_distribution, changed_by_side = v_side,
         from_confirmed = false, to_confirmed = false, updated_at = now()
   where id = p_trade_id;
  return v_distribution;
end;
$$;

revoke all on function public.revise_character_trade(uuid, uuid, jsonb) from public, anon;
grant execute on function public.revise_character_trade(uuid, uuid, jsonb) to authenticated;

/*
 * A side confirms (or takes back its confirmation of) the current state.
 * When both sides confirmed the same state, its pair counts ('applied')
 * and the trade is completed. Returns the trade's status.
 */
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

revoke all on function public.confirm_character_trade(uuid, uuid, boolean) from public, anon;
grant execute on function public.confirm_character_trade(uuid, uuid, boolean) to authenticated;

/* Either side ends a negotiation; what was on the table stays with its holders */
create or replace function public.cancel_character_trade(p_trade_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trade public.campaign_trades;
begin
  select * into v_trade from public.campaign_trades t where t.id = p_trade_id for update;
  if v_trade.id is null or v_trade.status <> 'open' then
    return;
  end if;
  if private.trade_side(v_trade) is null then
    raise exception 'Only the two sides end a trade' using errcode = '42501';
  end if;
  update public.campaign_inventory_entries
     set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
   where distribution_id = v_trade.distribution_id and status = 'pending';
  update public.campaign_trades set status = 'cancelled', updated_at = now() where id = p_trade_id;
  perform private.write_campaign_log(v_trade.campaign_id, 'inventory', 'inventory.trade_declined', v_trade.to_character_id);
end;
$$;

revoke all on function public.cancel_character_trade(uuid) from public, anon;
grant execute on function public.cancel_character_trade(uuid) to authenticated;
