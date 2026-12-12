-- ==============================================================================
-- Migration: 20261203140000_campaign_key_rotation.sql
-- Plan 006, phase 8c: rotating campaign and DM keys.
--   1. campaigns.campaign_key_rotation_required / dm_key_rotation_required,
--      set when a member leaves (campaign key; DM key too for DM roles) or
--      loses a DM role (DM key). The departing member's key copies are
--      deleted at once.
--   2. rotate_campaign_key takes the re-wrapped campaign grants of the
--      characters: a rotation creates the next version and moves every grant
--      of that kind to it in one transaction, and clears the flag.
--   3. campaign_messages.key_version: messages name the campaign key version
--      they were encrypted with (no client writes messages yet).
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Rotation flags
-- ------------------------------------------------------------------------------
alter table public.campaigns
  add column campaign_key_rotation_required boolean not null default false,
  add column dm_key_rotation_required boolean not null default false;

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
       or new.dm_public_key_x25519 is not null or new.dm_public_key_mlkem is not null
       or new.campaign_key_rotation_required or new.dm_key_rotation_required then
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
     or new.dm_public_key_mlkem is distinct from old.dm_public_key_mlkem
     or new.campaign_key_rotation_required is distinct from old.campaign_key_rotation_required
     or new.dm_key_rotation_required is distinct from old.dm_key_rotation_required then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

/*
 * A member who leaves knew the campaign key (and the DM key as a DM role);
 * a member who loses a DM role knew the DM key. Their copies are deleted now;
 * the next DM client rotates the affected keys.
 */
create or replace function private.require_key_rotation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was_dm boolean := old.role in ('owner', 'co_owner', 'dm');
begin
  if tg_op = 'DELETE' then
    delete from public.campaign_keys k
     where k.campaign_id = old.campaign_id
       and k.user_id = old.user_id;

    update public.campaigns c
       set campaign_key_rotation_required = c.campaign_key_rotation_required or c.campaign_key_version > 0,
           dm_key_rotation_required = c.dm_key_rotation_required or (v_was_dm and c.dm_key_version > 0)
     where c.id = old.campaign_id;
  elsif v_was_dm and new.role not in ('owner', 'co_owner', 'dm') then
    update public.campaigns c
       set dm_key_rotation_required = c.dm_key_rotation_required or c.dm_key_version > 0
     where c.id = old.campaign_id;
  end if;
  return null;
end;
$$;

revoke all on function private.require_key_rotation() from public;

drop trigger if exists require_key_rotation on public.campaign_members;
create trigger require_key_rotation
  after delete or update of role on public.campaign_members
  for each row
  execute function private.require_key_rotation();

-- ------------------------------------------------------------------------------
-- 2. Rotation with re-wrapped grants
--    p_rewrapped: [{ "grantId", "wrappedKey" (base64) }] must name exactly the
--    campaign grants of this kind at the current version ('campaign' grants
--    for the campaign key, 'campaign_gm' grants for the DM key). A grant
--    added in between makes the call fail with grants_changed; the client
--    fetches again and retries.
-- ------------------------------------------------------------------------------
drop function if exists public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text);

create or replace function public.rotate_campaign_key(
  p_campaign_id uuid,
  p_key_kind text,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea,
  p_dm_public_key_x25519 text default null,
  p_dm_public_key_mlkem text default null,
  p_rewrapped jsonb default '[]'::jsonb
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
  v_grant_kind text := case p_key_kind when 'dm' then 'campaign_gm' else 'campaign' end;
  v_expected uuid[];
  v_supplied uuid[];
  v_item jsonb;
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
  if jsonb_typeof(p_rewrapped) is distinct from 'array' then
    raise exception 'Malformed grants' using errcode = '22023';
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

  -- Grants of this kind at the current version (locked against new ones)
  select coalesce(array_agg(g.id order by g.id), '{}') into v_expected
    from public.character_key_grants g
   where g.recipient_id = p_campaign_id
     and g.recipient_kind = v_grant_kind
     and g.campaign_key_version = v_current;
  select coalesce(array_agg((e->>'grantId')::uuid order by (e->>'grantId')::uuid), '{}') into v_supplied
    from jsonb_array_elements(p_rewrapped) e;
  if v_expected <> v_supplied then
    raise exception 'The characters of the campaign changed in the meantime'
      using errcode = '40001', detail = 'grants_changed';
  end if;

  if p_key_kind = 'dm' then
    update public.campaigns
       set dm_key_version = v_next,
           dm_key_check = p_key_check,
           dm_public_key_x25519 = p_dm_public_key_x25519,
           dm_public_key_mlkem = p_dm_public_key_mlkem,
           dm_key_rotation_required = false
     where id = p_campaign_id;
  else
    update public.campaigns
       set campaign_key_version = v_next,
           campaign_key_check = p_key_check,
           campaign_key_rotation_required = false
     where id = p_campaign_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_rewrapped) loop
    update public.character_key_grants
       set wrapped_key = decode(v_item->>'wrappedKey', 'base64'),
           campaign_key_version = v_next
     where id = (v_item->>'grantId')::uuid;
  end loop;

  insert into public.campaign_keys (campaign_id, user_id, key_kind, key_version, wrapped_key, distributed_by)
  values (p_campaign_id, v_user, p_key_kind, v_next, p_wrapped_key, v_user);

  return v_next;
end;
$$;

revoke all on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text, jsonb) from public, anon;
grant execute on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea, text, text, jsonb) to authenticated;

-- Campaign grants are looked up by campaign and kind during rotations.
create index if not exists idx_character_key_grants_recipient_version
  on public.character_key_grants (recipient_id, recipient_kind, campaign_key_version);
drop index if exists public.idx_character_key_grants_recipient;

-- ------------------------------------------------------------------------------
-- 3. Messages name their key version
-- ------------------------------------------------------------------------------
delete from public.campaign_messages;
alter table public.campaign_messages
  add column key_version integer not null
    constraint campaign_messages_key_version_check check (key_version > 0);

commit;
