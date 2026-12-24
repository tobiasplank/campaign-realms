-- Text items of players (plan 20261221_plan_next_stage/06_text_items.md,
-- phases 1 and 2): the owner of a character, or the member an NPC is assigned to,
-- writes down items that are only a name. The entry is of kind 'text' (names
-- only, no coins); clients check that, the server only sees ciphertext.
-- The campaign rule `freeTextItems` decides whether players may (D38: yes,
-- unless switched off).

-- The event joins whatever list is in force, so the order of merges doesn't
-- matter. Migration 20261223180000 left the list as one array literal, older
-- ones as single quoted values: both are read, and it is written back as
-- single values. A second run changes nothing.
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
  if 'inventory.text_changed' = any (v_events) then
    return;
  end if;
  alter table public.campaign_logs drop constraint campaign_logs_event_check;
  execute 'alter table public.campaign_logs add constraint campaign_logs_event_check check (event in ('
    || (select string_agg(quote_literal(e), ', ') from unnest(v_events || 'inventory.text_changed'::text) as e) || '))';
end;
$$;

-- Until now `freeTextItems: everyone` had no effect for players, and every
-- campaign stored the default 'dm'. The default is now 'everyone' (D38).
update public.campaigns
   set character_rules = jsonb_set(character_rules, '{freeTextItems}', '"everyone"')
 where character_rules ->> 'freeTextItems' = 'dm';

create or replace function public.record_own_inventory_text(p_campaign_id uuid, p_entry jsonb)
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
    raise exception 'Only the owner writes down text items of a character' using errcode = '42501';
  end if;

  -- Someone who became a guest keeps the character, but no longer writes
  if not private.is_campaign_dm(p_campaign_id) and not private.user_has_campaign_role(p_campaign_id, v_uid, array['player']) then
    raise exception 'Guests write down no text items' using errcode = '42501';
  end if;

  if not private.is_campaign_dm(p_campaign_id) and coalesce(
    (select c.character_rules ->> 'freeTextItems' from public.campaigns c where c.id = p_campaign_id), 'everyone') = 'dm' then
    raise exception 'Text items are switched off for players' using errcode = '42501';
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

  perform private.write_campaign_log(p_campaign_id, 'inventory', 'inventory.text_changed', v_character);
  return v_id;
end;
$$;

revoke all on function public.record_own_inventory_text(uuid, jsonb) from public, anon;
grant execute on function public.record_own_inventory_text(uuid, jsonb) to authenticated;

-- Pictures of text items (phase 2): players may add small encrypted pictures
-- to the campaign while the rule lets them write text items. DM roles stay
-- unlimited but for the campaign's quota. A player has 10 MiB per campaign,
-- a tenth of its picture storage (200 pictures at most): nobody fills it
-- alone. Uploads of one member wait for each other, so parallel ones are
-- counted too.
create or replace function public.reserve_media(
  p_user_id uuid,
  p_bucket_id text,
  p_object_path text,
  p_byte_size bigint,
  p_campaign_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count bigint;
  v_bytes bigint;
begin
  if p_object_path is null or split_part(p_object_path, '/', 1) <> p_user_id::text then
    raise exception 'Media paths start with the uploader''s id' using errcode = '22023';
  end if;
  if p_campaign_id is not null
     and not private.user_has_campaign_role(p_campaign_id, p_user_id, array['owner', 'co_owner', 'dm']) then
    if p_bucket_id <> 'campaign-assets-secure'
       or not private.user_has_campaign_role(p_campaign_id, p_user_id, array['player'])
       or coalesce((select c.character_rules ->> 'freeTextItems' from public.campaigns c where c.id = p_campaign_id), 'everyone') = 'dm' then
      raise exception 'Only DM roles add campaign media, players pictures of text items' using errcode = '42501';
    end if;
    if p_byte_size > 1048576 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'member_picture_size';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('member_pictures:' || p_campaign_id::text || ':' || p_user_id::text, 0));
    select count(*), coalesce(sum(m.byte_size), 0) into v_count, v_bytes from public.media_objects m
     where m.subject_type = 'campaign' and m.subject_id = p_campaign_id and m.uploaded_by = p_user_id;
    if v_count >= 200 or v_bytes + p_byte_size > 10485760 then
      raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'member_pictures';
    end if;
  end if;

  insert into public.media_objects (bucket_id, object_path, subject_type, subject_id, uploaded_by, byte_size)
  values (
    p_bucket_id,
    p_object_path,
    case when p_campaign_id is null then 'user' else 'campaign' end,
    coalesce(p_campaign_id, p_user_id),
    p_user_id,
    p_byte_size
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.reserve_media(uuid, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.reserve_media(uuid, text, text, bigint, uuid) to service_role;
