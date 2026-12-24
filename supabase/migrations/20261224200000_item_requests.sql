-- Players ask for real items (plan 20261221_plan_next_stage/06_text_items.md,
-- phase 6): a pending entry of kind 'ask' that never counts itself. A DM role
-- answers with an entry of its own (kind 'answer') that gives the item, a
-- text item or nothing. The answer is stored in the same step that closes
-- the request, so a second approval finds nothing open and gives nothing.
-- The campaign rule `itemRequests` turns requests off (on by default).
-- Additive for the release before: it never sets `is_request`; what it can't
-- read are the two kinds, which are ciphertext here.

alter table public.campaign_inventory_entries add column is_request boolean not null default false;
comment on column public.campaign_inventory_entries.is_request is 'A player asks for an item (kind ask); it never counts, whatever its status';

-- The events join whatever list is in force, written as single values or as
-- one array literal (see 20261224160000), so the order of merges doesn't matter
do $$
declare
  v_events text[];
begin
  select array_agg(m[1]) into v_events
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '([a-z_]+\.[a-z_]+)', 'g') m
   where c.conrelid = 'public.campaign_logs'::regclass and c.conname = 'campaign_logs_event_check';
  if coalesce(cardinality(v_events), 0) < 50 then
    raise exception 'campaign_logs_event_check not found as expected';
  end if;
  alter table public.campaign_logs drop constraint campaign_logs_event_check;
  execute 'alter table public.campaign_logs add constraint campaign_logs_event_check check (event in ('
    || (select string_agg(quote_literal(e), ', ') from (
         select unnest(v_events) as e union select unnest(array['inventory.item_requested', 'inventory.item_given', 'inventory.item_declined'])
       ) as events) || '))';
end;
$$;

-- DM roles are told about a request, as about an advancement
create or replace function private.log_severity_floor(p_event text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_event in ('character.sheet_changed', 'character.submitted', 'advancement.requested', 'inventory.item_requested') then 'warning'
    else 'info'
  end
$$;

-- The same checks as before, with one more optional key
create or replace function private.valid_character_rules(p_rules jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_rules) = 'object'
     and (select array_agg(k order by k) from jsonb_object_keys(p_rules) k
           where k not in ('multiclass', 'advancement', 'playerAdvancement', 'freeTextItems', 'itemRequests'))
         = array['abilityMethods', 'homebrew', 'maxStartingLevel']
     and (not p_rules ? 'multiclass' or jsonb_typeof(p_rules -> 'multiclass') = 'boolean')
     and (not p_rules ? 'advancement'
          or (jsonb_typeof(p_rules -> 'advancement') = 'string'
              and p_rules ->> 'advancement' in ('xp', 'milestone', 'free')))
     and (not p_rules ? 'playerAdvancement'
          or (jsonb_typeof(p_rules -> 'playerAdvancement') = 'string'
              and p_rules ->> 'playerAdvancement' in ('none', 'propose', 'trusted')))
     and (not p_rules ? 'freeTextItems'
          or (jsonb_typeof(p_rules -> 'freeTextItems') = 'string'
              and p_rules ->> 'freeTextItems' in ('dm', 'everyone')))
     and (not p_rules ? 'itemRequests' or jsonb_typeof(p_rules -> 'itemRequests') = 'boolean')
     -- Missing keys compare as null; coalesce keeps the result true or false
     and (coalesce(p_rules ->> 'playerAdvancement', 'none') <> 'trusted'
          or coalesce(p_rules ->> 'advancement', 'milestone') = 'xp')
     and jsonb_typeof(p_rules -> 'abilityMethods') = 'array'
     and jsonb_array_length(p_rules -> 'abilityMethods') between 1 and 4
     and (select bool_and(jsonb_typeof(m) = 'string' and m #>> '{}' in ('standard-array', 'point-buy', 'rolled', 'manual'))
                 and count(distinct m) = count(*)
            from jsonb_array_elements(p_rules -> 'abilityMethods') m)
     and jsonb_typeof(p_rules -> 'maxStartingLevel') = 'number'
     and (p_rules ->> 'maxStartingLevel') ~ '^[0-9]+$'
     and (p_rules ->> 'maxStartingLevel')::integer between 1 and 20
     and jsonb_typeof(p_rules -> 'homebrew') = 'boolean';
$$;

create function public.request_item(p_campaign_id uuid, p_entry jsonb)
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
  -- Locked, so a character that leaves at this moment takes the request along (withdraw_item_requests)
  perform 1 from public.characters ch
    where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
      for share;
  if not found or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner asks for items of a character' using errcode = '42501';
  end if;
  -- Someone who became a guest keeps the character, but no longer writes
  if not private.is_campaign_dm(p_campaign_id) and not private.user_has_campaign_role(p_campaign_id, v_uid, array['player']) then
    raise exception 'Guests ask for no items' using errcode = '42501';
  end if;
  if coalesce((select (c.character_rules ->> 'itemRequests')::boolean from public.campaigns c where c.id = p_campaign_id), true) is not true then
    raise exception 'Requests are switched off' using errcode = '42501', detail = 'item_requests_off';
  end if;
  -- Requests of one character wait for each other, so parallel ones are counted too
  perform pg_advisory_xact_lock(hashtextextended('item_requests:' || v_character::text, 0));
  if (
    select count(*) from public.campaign_inventory_parties p
      join public.campaign_inventory_entries e on e.id = p.entry_id
     where p.character_id = v_character and e.is_request and e.status = 'pending'
  ) >= 10 then
    raise exception 'Ten requests are open' using errcode = '23505', detail = 'item_requests_full';
  end if;

  v_id := private.insert_inventory_entry(p_campaign_id, jsonb_build_object('characterId', v_character) || (p_entry - 'partyId'), v_distribution, 'owner', 'pending');
  update public.campaign_inventory_entries set is_request = true where id = v_id;
  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.item_requested', v_character);
  return v_distribution;
end;
$$;

revoke all on function public.request_item(uuid, jsonb) from public, anon;
grant execute on function public.request_item(uuid, jsonb) to authenticated;

-- DM roles answer (`applied`: something was given, `declined`) with their own
-- entry; who plays the character, or asked, withdraws without one.
create function public.decide_item_request(p_campaign_id uuid, p_distribution_id uuid, p_decision text, p_answer jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_entry public.campaign_inventory_entries;
  v_character uuid;
  v_id uuid;
begin
  if p_decision is null or p_decision not in ('applied', 'declined', 'withdrawn') or (p_answer is null) <> (p_decision = 'withdrawn') then
    raise exception 'Unknown decision' using errcode = '22023', detail = 'decision';
  end if;
  -- The second of two decisions at the same moment waits here and then finds nothing open
  select e.* into v_entry from public.campaign_inventory_entries e
   where e.distribution_id = p_distribution_id and e.campaign_id = p_campaign_id and e.is_request and e.status = 'pending'
     for update;
  if v_entry.id is null then
    raise exception 'No open request' using errcode = 'P0002', detail = 'request_not_found';
  end if;
  select p.character_id into v_character from public.campaign_inventory_parties p where p.entry_id = v_entry.id;

  if p_decision = 'withdrawn' then
    if not private.is_campaign_member(p_campaign_id) or v_uid not in (v_entry.author_id, private.character_reader(v_character)) then
      raise exception 'Only the member who asked withdraws a request' using errcode = '42501';
    end if;
  elsif not private.is_campaign_dm(p_campaign_id) then
    raise exception 'DM roles decide' using errcode = '42501';
  elsif (p_answer ->> 'characterId')::uuid is distinct from v_character then
    raise exception 'The answer goes to the character that asked' using errcode = '22023', detail = 'holder';
  end if;

  update public.campaign_inventory_entries set status = p_decision, decided_at = now(), decided_by = v_uid where id = v_entry.id;
  if p_decision = 'withdrawn' then
    return null;
  end if;
  v_id := private.insert_inventory_entry(p_campaign_id, p_answer - 'partyId', p_distribution_id, 'dm', 'applied');
  perform private.write_campaign_log(p_campaign_id, 'inventory', case when p_decision = 'applied' then 'inventory.item_given' else 'inventory.item_declined' end, v_character);
  return v_id;
end;
$$;

revoke all on function public.decide_item_request(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.decide_item_request(uuid, uuid, text, jsonb) to authenticated;

-- A character that leaves the campaign, whether on its own, removed, with its
-- player or deleted, takes its open requests back: nobody could answer or
-- withdraw them any more, and they would be counted as open for good.
create function private.withdraw_item_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.campaign_inventory_entries e
     set status = 'withdrawn', decided_at = now(), decided_by = null
    from public.campaign_inventory_parties p
   where p.character_id = old.id
     and e.id = p.entry_id
     and e.campaign_id = old.campaign_id
     and e.is_request and e.status = 'pending';
  return case when tg_op = 'DELETE' then old else null end;
end;
$$;

revoke all on function private.withdraw_item_requests() from public, anon, authenticated;

create trigger withdraw_item_requests
  after update of campaign_id on public.characters
  for each row when (old.campaign_id is not null and old.campaign_id is distinct from new.campaign_id)
  execute function private.withdraw_item_requests();

-- Before the row goes: the link between request and character goes with it
create trigger withdraw_item_requests_deleted
  before delete on public.characters
  for each row when (old.campaign_id is not null)
  execute function private.withdraw_item_requests();
