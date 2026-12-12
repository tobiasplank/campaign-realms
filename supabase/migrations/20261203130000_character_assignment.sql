-- ==============================================================================
-- Migration: 20261203130000_character_assignment.sql
-- Plan 006, phase 8b: assigning characters to campaigns and removing them.
--   1. DM public key: the DM key is a seed held by DM roles; the hybrid
--      keypair derived from it has its public half on campaigns, so players
--      can grant their sheet to the DM roles without holding the DM key.
--   2. Campaign grants record the campaign or DM key version they were
--      wrapped with and must use the current one.
--   3. Leaving a campaign (detach, release by a DM, member removal, campaign
--      deletion) drops all campaign grants and approvals at once. Without a
--      new key version the character is marked rekey_required.
--   4. public.assign_character, public.rekey_character and
--      public.release_character.
--   5. Portraits of characters in a shared campaign are readable (they are
--      encrypted; the key is in the card section).
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. DM public key
--    No DM key exists yet outside of tests, so older DM key versions are reset
--    and created again with a public key by the next DM client.
-- ------------------------------------------------------------------------------
delete from public.campaign_keys where key_kind = 'dm';
update public.campaigns set dm_key_version = 0, dm_key_check = null where dm_key_version > 0;

alter table public.campaigns
  add column dm_public_key_x25519 text
    constraint campaigns_dm_public_key_x25519_format
      check (dm_public_key_x25519 is null or dm_public_key_x25519 ~ '^[A-Za-z0-9+/]{43}=$'),
  add column dm_public_key_mlkem text
    constraint campaigns_dm_public_key_mlkem_format
      check (dm_public_key_mlkem is null or (char_length(dm_public_key_mlkem) = 1580 and dm_public_key_mlkem ~ '^[A-Za-z0-9+/]+=$')),
  add constraint campaigns_dm_public_key_present
    check ((dm_key_version = 0) = (dm_public_key_x25519 is null) and (dm_key_version = 0) = (dm_public_key_mlkem is null));

create or replace function private.protect_campaign_platform_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_suspended or new.suspension_reason is not null
       or new.campaign_key_version <> 0 or new.dm_key_version <> 0
       or new.campaign_key_check is not null or new.dm_key_check is not null
       or new.dm_public_key_x25519 is not null or new.dm_public_key_mlkem is not null then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason
     or new.campaign_key_version is distinct from old.campaign_key_version
     or new.dm_key_version is distinct from old.dm_key_version
     or new.campaign_key_check is distinct from old.campaign_key_check
     or new.dm_key_check is distinct from old.dm_key_check
     or new.dm_public_key_x25519 is distinct from old.dm_public_key_x25519
     or new.dm_public_key_mlkem is distinct from old.dm_public_key_mlkem then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop function if exists public.rotate_campaign_key(uuid, text, integer, bytea, bytea);

create or replace function public.rotate_campaign_key(
  p_campaign_id uuid,
  p_key_kind text,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea,
  p_dm_public_key_x25519 text default null,
  p_dm_public_key_mlkem text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_current integer;
  v_next integer;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_key_kind not in ('campaign', 'dm') then
    raise exception 'Unknown key kind' using errcode = '22023';
  end if;
  if octet_length(p_key_check) is distinct from 32 or octet_length(p_wrapped_key) is distinct from 1181 then
    raise exception 'Malformed key' using errcode = '22023';
  end if;
  if (p_key_kind = 'dm') <> (p_dm_public_key_x25519 is not null and p_dm_public_key_mlkem is not null)
     or (p_key_kind = 'campaign' and (p_dm_public_key_x25519 is not null or p_dm_public_key_mlkem is not null)) then
    raise exception 'The DM key needs its public key, the campaign key none' using errcode = '22023';
  end if;
  if not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Only DM roles can create campaign keys' using errcode = '42501';
  end if;

  select case p_key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
    into v_current
    from public.campaigns c
   where c.id = p_campaign_id
     for update;

  if v_current is distinct from p_from_version then
    raise exception 'The campaign key was changed in the meantime'
      using errcode = '40001', detail = 'key_version_conflict';
  end if;

  v_next := v_current + 1;

  if p_key_kind = 'dm' then
    update public.campaigns
       set dm_key_version = v_next,
           dm_key_check = p_key_check,
           dm_public_key_x25519 = p_dm_public_key_x25519,
           dm_public_key_mlkem = p_dm_public_key_mlkem
     where id = p_campaign_id;
  else
    update public.campaigns
       set campaign_key_version = v_next, campaign_key_check = p_key_check
     where id = p_campaign_id;
  end if;

  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by)
  values (p_campaign_id, v_user, p_key_kind, v_next, p_wrapped_key, v_user);

  return v_next;
end;
$$;

revoke all on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text) from public, anon;
grant execute on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 2. Campaign grants carry the key version they were wrapped with
--    'campaign': AES with the campaign key (61 bytes).
--    'campaign_gm': hybrid to the DM public key (1181 bytes).
--    'owner': hybrid to the owner (1181 bytes).
-- ------------------------------------------------------------------------------
alter table public.character_key_grants
  add column campaign_key_version integer
    constraint character_key_grants_campaign_key_version_check check (campaign_key_version is null or campaign_key_version > 0),
  add constraint character_key_grants_campaign_key_version_present
    check ((recipient_kind = 'owner') = (campaign_key_version is null)),
  add constraint character_key_grants_wrapped_key_layout
    check (octet_length(wrapped_key) = case recipient_kind when 'campaign' then 61 else 1181 end);

create or replace function private.prepare_character_key_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
  v_campaign public.campaigns;
  v_count integer;
begin
  select c.* into v_character
  from public.characters c
  where c.id = new.character_id
  for update;

  if not found then
    raise exception 'Character not found' using errcode = '23503';
  end if;

  new.owner_id := v_character.owner_id;

  if new.recipient_kind = 'owner' and new.recipient_id <> v_character.owner_id then
    raise exception 'Owner grants belong to the character owner' using errcode = '42501';
  end if;

  if new.recipient_kind in ('campaign', 'campaign_gm') then
    if new.recipient_id is distinct from v_character.campaign_id then
      raise exception 'Campaign grants need the character''s campaign' using errcode = '42501';
    end if;
    if new.key_version <> v_character.key_version then
      raise exception 'Campaign grants need the current section key version' using errcode = '23514';
    end if;
    select c.* into v_campaign from public.campaigns c where c.id = new.recipient_id;
    if new.campaign_key_version is distinct from
       (case new.recipient_kind when 'campaign' then v_campaign.campaign_key_version else v_campaign.dm_key_version end) then
      raise exception 'Campaign grants need the current campaign key version'
        using errcode = '40001', detail = 'key_version_conflict';
    end if;
  end if;

  select count(*) into v_count
  from public.character_key_grants g
  where g.character_id = new.character_id;

  if v_count >= 200 then
    raise exception 'quota_exceeded' using errcode = 'PT413', detail = 'character_grants';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------------------------
-- 3. Leaving a campaign
--    Whatever removes the campaign (rekey, DM release, member removal, the
--    campaign's deletion via "on delete set null") ends up here.
-- ------------------------------------------------------------------------------
create or replace function private.mark_character_left_campaign()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Members kept the section keys; until the owner re-encrypts with a new
  -- key version, the character has to be rekeyed.
  if old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id
     and new.key_version = old.key_version then
    new.rekey_required := true;
  end if;
  return new;
end;
$$;

revoke all on function private.mark_character_left_campaign() from public;

drop trigger if exists mark_character_left_campaign on public.characters;
create trigger mark_character_left_campaign
  before update of campaign_id on public.characters
  for each row
  execute function private.mark_character_left_campaign();

create or replace function private.drop_character_campaign_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id then
    delete from public.character_key_grants g
     where g.character_id = new.id
       and g.recipient_kind <> 'owner';
    delete from public.character_approvals a
     where a.character_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function private.drop_character_campaign_access() from public;

drop trigger if exists drop_character_campaign_access on public.characters;
create trigger drop_character_campaign_access
  after update of campaign_id on public.characters
  for each row
  execute function private.drop_character_campaign_access();

-- A member who leaves or is removed takes their characters along.
create or replace function private.release_characters_of_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.characters c
     set campaign_id = null
   where c.owner_id = old.user_id
     and c.campaign_id = old.campaign_id;
  return null;
end;
$$;

revoke all on function private.release_characters_of_member() from public;

drop trigger if exists release_characters_of_member on public.campaign_members;
create trigger release_characters_of_member
  after delete on public.campaign_members
  for each row
  execute function private.release_characters_of_member();

-- ------------------------------------------------------------------------------
-- 4. Functions
-- ------------------------------------------------------------------------------

/*
 * Assigns a complete, unassigned character of the caller to a campaign the
 * caller plays in, together with its campaign grants, in one transaction.
 * The row lock makes two concurrent assignments fail instead of both
 * succeeding. Required grants: card to the campaign key and sheet to the DM
 * key; story is optional (phase 8d toggles).
 *   p_grants: [{ "section", "recipientKind", "campaignKeyVersion", "wrappedKey" (base64) }]
 */
create or replace function public.assign_character(p_character_id uuid, p_campaign_id uuid, p_grants jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_character public.characters;
  v_campaign public.campaigns;
  v_grant jsonb;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is not null then
    raise exception 'The character already belongs to a campaign' using errcode = '40001', detail = 'already_assigned';
  end if;
  if v_character.rekey_required then
    raise exception 'The character must be re-encrypted first' using errcode = '23514', detail = 'rekey_required';
  end if;
  if v_character.status <> 'complete' then
    raise exception 'Only complete characters can join a campaign' using errcode = '23514', detail = 'not_complete';
  end if;
  if not private.user_has_campaign_role(p_campaign_id, v_user, array['owner', 'co_owner', 'dm', 'player']) then
    raise exception 'Only players of the campaign can bring characters' using errcode = '42501';
  end if;

  select c.* into v_campaign from public.campaigns c where c.id = p_campaign_id;
  if v_campaign.is_suspended or v_campaign.is_archived then
    raise exception 'The campaign is not active' using errcode = '23514', detail = 'campaign_inactive';
  end if;
  if v_campaign.campaign_key_version = 0 or v_campaign.dm_key_version = 0 then
    raise exception 'The campaign has no keys yet' using errcode = '23514', detail = 'campaign_keys_missing';
  end if;

  if jsonb_typeof(p_grants) <> 'array' or jsonb_array_length(p_grants) > 3 then
    raise exception 'Malformed grants' using errcode = '22023';
  end if;

  update public.characters set campaign_id = p_campaign_id where id = p_character_id;

  for v_grant in select * from jsonb_array_elements(p_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key)
    values
      (p_character_id, v_user, v_grant->>'section', v_character.key_version, v_grant->>'recipientKind',
       p_campaign_id, (v_grant->>'campaignKeyVersion')::integer, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;

  if not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'card' and g.recipient_kind = 'campaign'
          and g.key_version = v_character.key_version)
     or not exists (
       select 1 from public.character_key_grants g
        where g.character_id = p_character_id and g.section = 'sheet' and g.recipient_kind = 'campaign_gm'
          and g.key_version = v_character.key_version) then
    raise exception 'Card and sheet must be granted to the campaign' using errcode = '23514', detail = 'grants_missing';
  end if;
end;
$$;

revoke all on function public.assign_character(uuid, uuid, jsonb) from public, anon;
grant execute on function public.assign_character(uuid, uuid, jsonb) to authenticated;

/*
 * Re-encrypts a character with new section keys (key_version + 1) and
 * leaves its campaign, if any. Used when the owner removes the character
 * from a campaign and after a DM released it (rekey_required). Every
 * existing section must be supplied, sealed for the new key version at its
 * next revision, together with the owner grants of the new version.
 *   p_sections: [{ "section", "revision", "iv", "ciphertext", "signature" }] (base64)
 *   p_owner_grants: [{ "section", "wrappedKey" }] (base64)
 */
create or replace function public.rekey_character(p_character_id uuid, p_sections jsonb, p_owner_grants jsonb)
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
  v_granted text[];
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select c.* into v_character from public.characters c where c.id = p_character_id for update;
  if not found or v_character.owner_id <> v_user then
    raise exception 'Character not found' using errcode = '42501';
  end if;
  if v_character.campaign_id is null and not v_character.rekey_required then
    raise exception 'Nothing to re-encrypt' using errcode = '23514', detail = 'not_assigned';
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_typeof(p_owner_grants) <> 'array' then
    raise exception 'Malformed request' using errcode = '22023';
  end if;

  select coalesce(array_agg(s.section order by s.section), '{}') into v_existing
    from public.character_sections s where s.character_id = p_character_id;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_supplied
    from jsonb_array_elements(p_sections) e;
  select coalesce(array_agg(e->>'section' order by e->>'section'), '{}') into v_granted
    from jsonb_array_elements(p_owner_grants) e;
  if v_supplied <> v_existing or v_granted <> v_existing then
    raise exception 'Every section must be re-encrypted' using errcode = '23514', detail = 'sections_incomplete';
  end if;

  v_next := v_character.key_version + 1;
  update public.characters
     set campaign_id = null, key_version = v_next, rekey_required = false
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

  for v_grant in select * from jsonb_array_elements(p_owner_grants) loop
    insert into public.character_key_grants
      (character_id, owner_id, section, key_version, recipient_kind, recipient_id, wrapped_key)
    values
      (p_character_id, v_user, v_grant->>'section', v_next, 'owner', v_user, decode(v_grant->>'wrappedKey', 'base64'));
  end loop;

  return v_next;
end;
$$;

revoke all on function public.rekey_character(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.rekey_character(uuid, jsonb, jsonb) to authenticated;

/*
 * A DM role removes someone else's character from their campaign. The DM
 * has no owner keys, so the character is marked rekey_required and is
 * re-encrypted by the owner's next client.
 */
create or replace function public.release_character(p_character_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_campaign_id uuid;
begin
  select c.campaign_id into v_campaign_id from public.characters c where c.id = p_character_id for update;
  if v_campaign_id is null
     or v_user is null
     or not private.user_has_campaign_role(v_campaign_id, v_user, array['owner', 'co_owner', 'dm']) then
    raise exception 'Character not found' using errcode = '42501';
  end if;

  update public.characters set campaign_id = null where id = p_character_id;
end;
$$;

revoke all on function public.release_character(uuid) from public, anon;
grant execute on function public.release_character(uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 5. Portraits of characters in a shared campaign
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
        )
    );
$$;

commit;
