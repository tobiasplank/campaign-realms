-- ==============================================================================
-- Migration: 20261203120000_campaign_key_versions.sql
-- Plan 006, phase 8a: key foundation for campaigns.
--   1. campaigns carry the current version and a key check value for the
--      campaign key and the DM key. Users can't set them directly.
--   2. campaign_keys stores the wrapped key as bytea in the hybrid layout
--      (1181 bytes, AAD-bound in the browser) and records who distributed it.
--      Keys can only be distributed for the current version, by someone who
--      holds that version themselves.
--   3. public.rotate_campaign_key creates version 1 (new campaign) or the
--      next version (rotation, phase 8c) under a row lock.
--   4. public.campaign_key_recipients lists members still waiting for a key
--      the caller holds, with their public keys.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Key versions on campaigns (0 = no key yet)
-- ------------------------------------------------------------------------------
alter table public.campaigns
  add column campaign_key_version integer not null default 0
    constraint campaigns_campaign_key_version_check check (campaign_key_version >= 0),
  add column dm_key_version integer not null default 0
    constraint campaigns_dm_key_version_check check (dm_key_version >= 0),
  add column campaign_key_check bytea
    constraint campaigns_campaign_key_check_length check (campaign_key_check is null or octet_length(campaign_key_check) = 32),
  add column dm_key_check bytea
    constraint campaigns_dm_key_check_length check (dm_key_check is null or octet_length(dm_key_check) = 32),
  add constraint campaigns_campaign_key_check_present
    check ((campaign_key_version = 0) = (campaign_key_check is null)),
  add constraint campaigns_dm_key_check_present
    check ((dm_key_version = 0) = (dm_key_check is null));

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
       or new.campaign_key_check is not null or new.dm_key_check is not null then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason
     or new.campaign_key_version is distinct from old.campaign_key_version
     or new.dm_key_version is distinct from old.dm_key_version
     or new.campaign_key_check is distinct from old.campaign_key_check
     or new.dm_key_check is distinct from old.dm_key_check then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------------------------
-- 2. campaign_keys in the new format
--    No client has written the old text format, so existing rows are dropped.
-- ------------------------------------------------------------------------------
delete from public.campaign_keys;

alter table public.campaign_keys
  drop column encrypted_campaign_key,
  add column wrapped_key bytea not null
    constraint campaign_keys_wrapped_key_length check (octet_length(wrapped_key) = 1181),
  add column distributed_by uuid references auth.users (id) on delete set null,
  alter column key_version set not null,
  alter column created_at set not null,
  add constraint campaign_keys_key_version_check check (key_version > 0);

create index if not exists idx_campaign_keys_distributed_by on public.campaign_keys (distributed_by);

-- Not security definer: current_user must show whether a user or
-- rotate_campaign_key (running as the function owner) inserts. Users can read
-- their own key rows and their campaigns, which is all this needs.
create or replace function private.prepare_campaign_key()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_current integer;
begin
  -- rotate_campaign_key (security definer) inserts the caller's own row.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  new.distributed_by := (select auth.uid());

  select case new.key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
    into v_current
    from public.campaigns c
   where c.id = new.campaign_id;

  if v_current is null or new.key_version <> v_current then
    raise exception 'Keys can only be distributed for the current key version'
      using errcode = '40001', detail = 'key_version_conflict';
  end if;

  if not exists (
    select 1 from public.campaign_keys k
     where k.campaign_id = new.campaign_id
       and k.user_id = new.distributed_by
       and k.key_kind = new.key_kind
       and k.key_version = new.key_version
  ) then
    raise exception 'Only holders of this key version can distribute it'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_campaign_key() from public;

drop trigger if exists prepare_campaign_key on public.campaign_keys;
create trigger prepare_campaign_key
  before insert on public.campaign_keys
  for each row
  execute function private.prepare_campaign_key();

drop trigger if exists enforce_storage_quota on public.campaign_keys;
create trigger enforce_storage_quota
  after insert or update or delete on public.campaign_keys
  for each row
  execute function private.enforce_storage_quota('campaign', 'campaign_id', 'wrapped_key');

-- Keys are never rewritten in place: a bad key is deleted by its recipient
-- and distributed again.
drop policy if exists "Users can update their own campaign keys" on public.campaign_keys;

drop policy if exists "Users can delete their own campaign keys" on public.campaign_keys;
create policy "Users can delete their own campaign keys"
  on public.campaign_keys
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ------------------------------------------------------------------------------
-- 3. Creating and rotating keys
--    Only DM roles. The caller passes the version they saw (0 for a new
--    campaign); a concurrent rotation makes the call fail with
--    key_version_conflict instead of creating two different keys.
-- ------------------------------------------------------------------------------
create or replace function public.rotate_campaign_key(
  p_campaign_id uuid,
  p_key_kind text,
  p_from_version integer,
  p_key_check bytea,
  p_wrapped_key bytea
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
       set dm_key_version = v_next, dm_key_check = p_key_check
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

revoke all on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea) from public, anon;
grant execute on function public.rotate_campaign_key(uuid, text, integer, bytea, bytea) to authenticated;

-- ------------------------------------------------------------------------------
-- 4. Who is still waiting for a key the caller holds?
--    Only members with public keys; others get theirs once they set up
--    encryption. Public keys are not secret.
-- ------------------------------------------------------------------------------
create or replace function public.campaign_key_recipients(p_campaign_id uuid)
returns table (
  user_id uuid,
  key_kind text,
  key_version integer,
  public_key_x25519 text,
  public_key_mlkem text
)
language sql
stable
security definer
set search_path = ''
as $$
  with held as (
    select k.key_kind, k.key_version
      from public.campaign_keys k
      join public.campaigns c on c.id = k.campaign_id
     where k.campaign_id = p_campaign_id
       and k.user_id = (select auth.uid())
       and k.key_version = case k.key_kind when 'dm' then c.dm_key_version else c.campaign_key_version end
       and private.is_campaign_member(p_campaign_id)
  )
  select m.user_id, h.key_kind, h.key_version, p.public_key_x25519, p.public_key_mlkem
    from held h
    join public.campaign_members m on m.campaign_id = p_campaign_id
    join public.profiles p on p.id = m.user_id
   where p.public_key_x25519 is not null
     and p.public_key_mlkem is not null
     and (h.key_kind = 'campaign' or m.role in ('owner', 'co_owner', 'dm'))
     and not exists (
       select 1 from public.campaign_keys k
        where k.campaign_id = p_campaign_id
          and k.user_id = m.user_id
          and k.key_kind = h.key_kind
          and k.key_version = h.key_version
     )
   order by m.joined_at
   limit 100;
$$;

revoke all on function public.campaign_key_recipients(uuid) from public, anon;
grant execute on function public.campaign_key_recipients(uuid) to authenticated;

commit;
