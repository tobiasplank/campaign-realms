-- ==============================================================================
-- Migration: 20261214180000_character_handover.sql
--   Plan 20261214_plan_character_handover.md, phase H1: DM roles create
--   characters for players, park them as reserve and hand them over.
--
--   1. characters.reserve_campaign_id: a reserve character is parked in a
--      campaign by a DM role of that campaign for a later player. Reserve
--      characters don't count toward the owner's character limit; an owner
--      holds at most plan_limits.max_reserve_characters of them. Storage
--      stays charged to the owner as before.
--   2. The character limit counts player characters that are not in reserve
--      (NPCs never counted, but the generic trigger counted their rows).
--   3. create_reserve_character / set_character_reserve: the only ways to
--      set the reserve column.
--   4. hand_over_character: the owner, a DM role of the character's
--      campaign, gives the character to a member at once. Their browser
--      wrapped every section key and every inventory entry key for the new
--      owner; the server only moves ciphertext and wrapped keys. The new
--      owner's character limit applies. The sections stay signed by the
--      former owner (handover_from) until the new owner's browser
--      re-encrypts and re-signs them (finish_character_handover).
--   5. finish_character_handover: the new owner's re-encryption, which keeps the
--      campaign (unlike rekey_character, which leaves it).
--   6. Log event character.handed_over and notification character_received.
--   prepare_character_section lets the owner cascade of a handover through
--   without demanding a new revision; can_read_media lets the new owner read
--   the former owner's portrait object until the handover is finished (the
--   new owner's browser copies it into their own storage).
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Columns and limits
-- ------------------------------------------------------------------------------

alter table public.plan_limits
  add column max_reserve_characters integer not null default 10 check (max_reserve_characters > 0);

alter table public.characters
  add column reserve_campaign_id uuid null references public.campaigns(id) on delete set null,
  add column handover_from uuid null references auth.users(id) on delete set null,
  add constraint characters_reserve_pc check (reserve_campaign_id is null or kind = 'pc'),
  add constraint characters_reserve_campaign check (reserve_campaign_id is null or campaign_id is null or campaign_id = reserve_campaign_id),
  add constraint characters_handover_rekey check (handover_from is null or rekey_required);

create index idx_characters_reserve_campaign on public.characters (reserve_campaign_id) where reserve_campaign_id is not null;
create index idx_characters_handover_from on public.characters (handover_from) where handover_from is not null;

comment on column public.characters.reserve_campaign_id is
  'Campaign a DM role parked this character in for a later player; reserve characters do not count toward the owner''s character limit.';
comment on column public.characters.handover_from is
  'Former owner who handed the character over; set until the new owner re-encrypted it (finish_character_handover).';

create or replace function private.protect_character_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.campaign_id is not null or new.revision <> 1 or new.key_version <> 1 or new.rekey_required or new.kind <> 'pc'
       or new.reserve_campaign_id is not null or new.handover_from is not null then
      raise exception 'Platform columns of characters can''t be set by users'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.public_id is distinct from old.public_id
     or new.owner_id is distinct from old.owner_id
     or new.campaign_id is distinct from old.campaign_id
     or new.ruleset is distinct from old.ruleset
     or new.revision is distinct from old.revision
     or new.key_version is distinct from old.key_version
     or new.rekey_required is distinct from old.rekey_required
     or new.kind is distinct from old.kind
     or new.reserve_campaign_id is distinct from old.reserve_campaign_id
     or new.handover_from is distinct from old.handover_from
     or new.created_at is distinct from old.created_at then
    raise exception 'Platform columns of characters can''t be changed by users'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Sections follow their character's owner (on update cascade) without a new revision
create or replace function private.prepare_character_section()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  select c.* into v_character
  from public.characters c
  where c.id = new.character_id;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;

  -- A handover moves the owner (cascade from characters.owner_id): the stored section stays as it is
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id
     and new.revision = old.revision and new.key_version = old.key_version
     and new.iv = old.iv and new.ciphertext = old.ciphertext and new.owner_signature = old.owner_signature then
    new.signed_by := old.signed_by;
    new.updated_at := old.updated_at;
    return new;
  end if;

  -- Users always sign as themselves (re-key and re-share re-sign as the caller)
  new.signed_by := coalesce((select auth.uid()), new.signed_by, v_character.owner_id);

  if new.key_version <> v_character.key_version then
    raise exception 'Section key version must match the character' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.revision <> 1 then
      raise exception 'A new section starts at revision 1' using errcode = '23514';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.character_id is distinct from old.character_id or new.section is distinct from old.section then
    raise exception 'Sections can''t move' using errcode = '42501';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'revision_conflict'
      using errcode = '40001', detail = 'expected ' || (old.revision + 1);
  end if;
  if old.updated_at > now() - interval '1 second' then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;
  new.updated_at := now();

  return new;
end;
$$;

-- ------------------------------------------------------------------------------
-- 2. Character limit: active player characters and reserve characters
-- ------------------------------------------------------------------------------

/*
 * Raises quota_exceeded (PT413) with detail `owned_characters` (create),
 * `owned_characters_transfer` (another user hands a character over) or
 * `reserve_characters` (too many characters in reserve).
 */
create or replace function private.enforce_character_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits public.plan_limits := private.current_plan_limits();
  v_count integer;
  v_new_owner boolean := tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id;
begin
  if new.kind <> 'pc' then
    return new;
  end if;

  -- Serializes concurrent creates, transfers and reserve changes per owner
  perform pg_advisory_xact_lock(hashtextextended('characters:' || new.owner_id::text, 0));

  if new.reserve_campaign_id is not null then
    if v_new_owner or old.reserve_campaign_id is null then
      select count(*) into v_count from public.characters c
       where c.owner_id = new.owner_id and c.kind = 'pc' and c.reserve_campaign_id is not null and c.id <> new.id;
      if v_count >= v_limits.max_reserve_characters then
        raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'reserve_characters';
      end if;
    end if;
    return new;
  end if;

  if v_new_owner or old.reserve_campaign_id is not null or old.kind <> 'pc' then
    select count(*) into v_count from public.characters c
     where c.owner_id = new.owner_id and c.kind = 'pc' and c.reserve_campaign_id is null and c.id <> new.id;
    if v_count >= v_limits.max_owned_characters then
      raise exception 'quota_exceeded'
        using errcode = 'PT413',
              detail = case when tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id then 'owned_characters_transfer' else 'owned_characters' end;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_character_limit() from public;

drop trigger enforce_owned_limit on public.characters;
create trigger enforce_owned_limit
  before insert or update of owner_id, reserve_campaign_id on public.characters
  for each row execute function private.enforce_character_limit();

-- ------------------------------------------------------------------------------
-- 3. Reserve
-- ------------------------------------------------------------------------------

/* A DM role creates an empty draft in reserve for a campaign (counts toward the reserve limit only) */
create or replace function public.create_reserve_character(p_campaign_id uuid)
returns table(id uuid, public_id text, key_version integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles park characters in reserve' using errcode = '42501';
  end if;
  return query
    insert into public.characters as c (owner_id, reserve_campaign_id)
    values (v_user, p_campaign_id)
    returning c.id, c.public_id, c.key_version;
end;
$$;

revoke all on function public.create_reserve_character(uuid) from public, anon;
grant execute on function public.create_reserve_character(uuid) to authenticated;

/*
 * The owner parks one of their characters in reserve (p_campaign_id: a
 * campaign where they hold a DM role and the character plays, if it plays
 * anywhere) or takes it out of reserve (null; the character limit applies).
 */
create or replace function public.set_character_reserve(p_character_id uuid, p_campaign_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user or v_character.kind <> 'pc' then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.handover_from is not null then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if p_campaign_id is not null then
    if not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm'])
       or (v_character.campaign_id is not null and v_character.campaign_id <> p_campaign_id) then
      raise exception 'Only DM roles of the character''s campaign park it in reserve' using errcode = '42501';
    end if;
  end if;
  update public.characters set reserve_campaign_id = p_campaign_id where id = p_character_id;
end;
$$;

revoke all on function public.set_character_reserve(uuid, uuid) from public, anon;
grant execute on function public.set_character_reserve(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Handover
-- ------------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('member_joined', 'character_submitted', 'character_approved', 'party_requested',
                  'party_accepted', 'proposal_received', 'proposal_answered',
                  'xp_awarded', 'level_granted', 'character_leveled', 'advancement_requested',
                  'campaign_log', 'character_received'));

alter table public.campaign_logs drop constraint campaign_logs_event_check;
alter table public.campaign_logs add constraint campaign_logs_event_check check (event in (
  'character.submitted', 'character.left', 'character.sheet_changed', 'character.story_changed', 'character.card_changed',
  'character.deactivated', 'character.reactivated', 'character.handed_over',
  'approval.granted',
  'proposal.sent', 'proposal.answered',
  'advancement.requested',
  'member.joined', 'member.role_changed', 'member.left',
  'party.requested', 'party.accepted', 'party.left',
  'party.deactivated', 'party.reactivated',
  'party.leader_appointed', 'party.leader_elected', 'party.leader_removed',
  'party.deputy_appointed', 'party.deputy_removed',
  'inventory.dm_changed', 'inventory.exchanged', 'inventory.used', 'inventory.undone',
  'inventory.party_changed', 'inventory.deposited', 'inventory.withdrawal_requested',
  'inventory.withdrawal_decided', 'inventory.leader_distributed',
  'inventory.trade_offered', 'inventory.trade_accepted', 'inventory.trade_declined',
  'npc.created', 'npc.deleted', 'npc.revealed', 'npc.hidden', 'npc.assigned', 'npc.unassigned',
  'wiki.created', 'wiki.changed', 'wiki.deleted', 'wiki.commented',
  'encounter.started', 'encounter.ended',
  'journal.created', 'journal.commented',
  'item.repaired', 'item.repair_requested',
  'quest.offered', 'quest.accepted', 'quest.completed', 'quest.failed', 'quest.abandoned', 'quest.acceptance_withdrawn',
  'shop.requested', 'shop.booked', 'shop.declined', 'shop.undone', 'shop.moved'
));

/*
 * The owner hands a character of their campaign to another member.
 *   p_grants:    [{ "section", "wrappedKey" }] (base64): every stored
 *                section's current key, wrapped for the new owner.
 *   p_inventory: [{ "entryId", "wrappedKey" }] (base64): every inventory
 *                entry of the character the former owner reads, wrapped
 *                for the new owner.
 * Checkpoints and open play requests belong to the former owner's keys and
 * are removed; inventory entries, approvals and campaign grants stay.
 */
create or replace function public.hand_over_character(p_character_id uuid, p_to uuid, p_grants jsonb, p_inventory jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_existing text[];
  v_granted text[];
  v_grant jsonb;
  v_missing integer;
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user or v_character.kind <> 'pc' then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is null then
    raise exception 'Only characters of a campaign are handed over' using errcode = '23514', detail = 'not_assigned';
  end if;
  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if not private.user_has_campaign_role(v_character.campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles hand characters over' using errcode = '42501';
  end if;
  if p_to is null or p_to = v_user
     or not private.user_has_campaign_role(v_character.campaign_id, p_to, array['owner', 'co_owner', 'dm', 'player']) then
    raise exception 'The new owner must be a member of the campaign' using errcode = '23514', detail = 'handover_recipient';
  end if;
  if jsonb_typeof(p_grants) <> 'array' or jsonb_typeof(p_inventory) <> 'array' or jsonb_array_length(p_inventory) > 1000 then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(distinct e->>'section' order by e->>'section'), '{}') into v_granted
    from jsonb_array_elements(p_grants) e;
  if v_granted <> v_existing or jsonb_array_length(p_grants) <> cardinality(v_existing) then
    raise exception 'Every section must be granted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  select count(*) into v_missing
    from public.campaign_inventory_parties p
   where p.character_id = p_character_id and p.recipient_id = v_user
     and not exists (select 1 from jsonb_array_elements(p_inventory) e where (e->>'entryId')::uuid = p.entry_id);
  if v_missing > 0 then
    raise exception 'Every inventory entry must be shared' using errcode = '23514', detail = 'inventory_incomplete';
  end if;

  delete from public.character_key_grants g
   where g.character_id = p_character_id and g.recipient_kind = 'owner';
  delete from public.character_checkpoints k where k.character_id = p_character_id;
  delete from public.character_play_requests r where r.character_id = p_character_id;

  -- Raises quota_exceeded when the new owner has no free character slot or storage
  update public.characters
     set owner_id = p_to, reserve_campaign_id = null, rekey_required = true, handover_from = v_user
   where id = p_character_id;

  for v_grant in select * from jsonb_array_elements(p_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    values
      (p_character_id, p_to, v_grant->>'section', v_character.key_version, 'owner', p_to, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;

  update public.campaign_inventory_parties p
     set recipient_id = p_to, wrapped_key = decode(e->>'wrappedKey', 'base64')
    from jsonb_array_elements(p_inventory) e
   where p.character_id = p_character_id and p.recipient_id = v_user and p.entry_id = (e->>'entryId')::uuid;

  perform private.write_campaign_log(v_character.campaign_id, 'character', 'character.handed_over', p_character_id, p_to);
  perform private.notify(array[p_to], 'character_received', v_character.campaign_id, p_character_id, p_character_id::text);
end;
$$;

revoke all on function public.hand_over_character(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.hand_over_character(uuid, uuid, jsonb, jsonb) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Finish the handover
-- ------------------------------------------------------------------------------

/*
 * The new owner re-encrypts a handed-over character with new section keys
 * (key_version + 1) and signs it; the campaign stays.
 *   p_sections: [{ "section", "revision", "iv", "ciphertext", "signature" }] (base64)
 *   p_grants:   [{ "section", "recipientKind", "campaignKeyVersion"?, "wrappedKey" }]
 *               owner grants for every section plus the campaign grants
 *               (card for the campaign key and sheet for the DM key at least).
 * Grants of older key versions are removed.
 */
create or replace function public.finish_character_handover(p_character_id uuid, p_sections jsonb, p_grants jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_next integer;
  v_section jsonb;
  v_grant jsonb;
  v_existing text[];
  v_supplied text[];
  v_owned text[];
begin
  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if v_user is null or not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.handover_from is null or v_character.campaign_id is null then
    raise exception 'Nothing to take over' using errcode = '23514', detail = 'not_assigned';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_grants) <> 'array' or jsonb_array_length(p_grants) > 16 then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_owned
    from jsonb_array_elements(p_grants) e where e->>'recipientKind' = 'owner';
  if v_supplied <> v_existing or v_owned <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  v_next := v_character.key_version + 1;
  update public.characters
     set key_version = v_next, rekey_required = false, handover_from = null
   where id = p_character_id;

  for v_section in select * from jsonb_array_elements(p_sections) loop
    update public.character_sections
       set key_version = v_next,
           revision = (v_section->>'revision')::integer,
           iv = decode(v_section->>'iv', 'base64'),
           ciphertext = decode(v_section->>'ciphertext', 'base64'),
           owner_signature = decode(v_section->>'signature', 'base64')
     where character_id = p_character_id
       and section = v_section->>'section';
  end loop;

  delete from public.character_key_grants g where g.character_id = p_character_id and g.key_version < v_next;

  for v_grant in select * from jsonb_array_elements(p_grants) loop
    if v_grant->>'recipientKind' = 'owner' then
      insert into public.character_key_grants
        (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
      values
        (p_character_id, v_user, v_grant->>'section', v_next, 'owner', v_user, decode(v_grant->>'wrappedKey', 'base64'));
    else
      insert into public.character_key_grants
        (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
      values
        (p_character_id, v_user, v_grant->>'section', v_next, v_grant->>'recipientKind', v_character.campaign_id,
         (v_grant->>'campaignKeyVersion')::integer, decode(v_grant->>'wrappedKey', 'base64'));
    end if;
  end loop;

  if not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'card' and g.recipient_kind = 'campaign' and g.key_version = v_next)
     or not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'sheet' and g.recipient_kind = 'campaign_gm' and g.key_version = v_next) then
    raise exception 'Card and sheet must be granted to the campaign' using errcode = '23514', detail = 'grants_missing';
  end if;

  return v_next;
end;
$$;

revoke all on function public.finish_character_handover(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.finish_character_handover(uuid, jsonb, jsonb) to authenticated;

-- A handed-over character waits for its new owner; rekey_character would drop it from the campaign
create or replace function private.block_rekey_during_handover()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.handover_from is not null and new.handover_from is not null and new.campaign_id is null then
    raise exception 'The new owner takes the character over first' using errcode = '23514', detail = 'rekey_required';
  end if;
  return new;
end;
$$;

create trigger block_rekey_during_handover
  before update of campaign_id on public.characters
  for each row execute function private.block_rekey_during_handover();

-- ------------------------------------------------------------------------------
-- 6. Portrait of a handed-over character
-- ------------------------------------------------------------------------------

create or replace function public.can_read_media(p_user_id uuid, p_bucket_id text, p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- Thumbnails: any signed-in user, so invite previews show the cover.
    p_bucket_id = 'campaign-thumbnails'
    -- SRD images (phase I1): platform content for every signed-in user
    or p_bucket_id = 'srd-images'
    or exists (
      select 1 from public.media_objects m
      where m.bucket_id = p_bucket_id
        and m.object_path = p_object_path
        and (
          m.uploaded_by = p_user_id
          or (m.subject_type = 'user' and m.subject_id = p_user_id)
          or (m.subject_type = 'campaign'
              and private.user_has_campaign_role(m.subject_id, p_user_id, array['owner', 'co_owner', 'dm', 'player', 'guest']))
          -- Encrypted portraits: readable by members of a campaign one of the
          -- uploader's characters plays in. The key is in the card section.
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1
                from public.characters c
                join public.campaign_members cm on cm.campaign_id = c.campaign_id
                where c.owner_id = m.subject_id
                  and cm.user_id = p_user_id
              ))
          -- A handed-over character's portrait: its new owner copies it while re-encrypting
          or (m.bucket_id = 'character-avatars'
              and m.subject_type = 'user'
              and exists (
                select 1 from public.characters c
                where c.owner_id = p_user_id and c.handover_from = m.subject_id
              ))
        )
    );
$$;

commit;
