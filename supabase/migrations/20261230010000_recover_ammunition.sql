-- Picking ammunition up again after a fight: the owner, or the member an NPC
-- is assigned to, takes back part of what they shot. The entry is of kind
-- 'recover'; how many pieces may come back is checked by every client that
-- reads the entries (src/lib/campaign/inventory.ts), the server only sees
-- ciphertext and writes the log. Nothing older uses the function or the event.

-- The event joins the list as it stands in the database
do $$
declare
  v_events text[];
begin
  -- The list as it stands, with one more event
  select array_agg(m[1]) into v_events
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '([a-z_]+\.[a-z_]+)', 'g') m
   where c.conrelid = 'public.campaign_logs'::regclass and c.conname = 'campaign_logs_event_check';
  if coalesce(cardinality(v_events), 0) < 50 then
    raise exception 'campaign_logs_event_check not found as expected';
  end if;
  if 'inventory.recovered' = any (v_events) then
    return;
  end if;
  alter table public.campaign_logs drop constraint campaign_logs_event_check;
  execute 'alter table public.campaign_logs add constraint campaign_logs_event_check check (event in ('
    || (select string_agg(quote_literal(e), ', ') from unnest(v_events || 'inventory.recovered'::text) as e) || '))';
end;
$$;

create or replace function public.record_own_inventory_recovery(p_campaign_id uuid, p_entry jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_character uuid := (p_entry ->> 'characterId')::uuid;
  v_id uuid;
begin
  if not exists (
    select 1 from public.characters ch
     where ch.id = v_character and ch.campaign_id = p_campaign_id and private.character_reader(ch.id) = v_uid
  ) or not private.is_campaign_member(p_campaign_id) then
    raise exception 'Only the owner picks up ammunition of a character' using errcode = '42501';
  end if;

  insert into public.campaign_inventory_entries
    (campaign_id, author_id, author_role, status, dm_key_version, dm_wrapped_key, iv, ciphertext, signature, decided_at)
  values (
    p_campaign_id, v_uid, 'owner', 'applied',
    (p_entry ->> 'dmKeyVersion')::integer,
    decode(p_entry ->> 'dmWrappedKey', 'base64'),
    decode(p_entry ->> 'iv', 'base64'),
    decode(p_entry ->> 'ciphertext', 'base64'),
    decode(p_entry ->> 'signature', 'base64'),
    now()
  )
  returning id into v_id;

  insert into public.campaign_inventory_parties (entry_id, campaign_id, character_id, recipient_id, wrapped_key)
  values (v_id, p_campaign_id, v_character, v_uid, decode(p_entry ->> 'ownerWrappedKey', 'base64'));

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.recovered', v_character);
  return v_id;
end;
$$;

revoke all on function public.record_own_inventory_recovery(uuid, jsonb) from public, anon;
grant execute on function public.record_own_inventory_recovery(uuid, jsonb) to authenticated;
