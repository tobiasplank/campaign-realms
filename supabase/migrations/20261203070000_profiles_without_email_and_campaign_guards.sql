-- ==============================================================================
-- Migration: 20261203070000_profiles_without_email_and_campaign_guards.sql
--   1. profiles.email is removed. auth.users is the only place for email
--      addresses; profiles are readable by every signed-in user and must not
--      expose them. Lookups that need an address go through functions only
--      the service role may execute.
--   2. campaigns: platform columns (owner, suspension, storage counter, seats)
--      can't be changed by campaign members through the API. Owner and
--      co-owner could previously rewrite them with a direct UPDATE.
--   3. When the owner changes, the previous owner loses the DM key unless a
--      DM role remains (same rule as for campaign_members).
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Email lookups for the server (service role only)
-- ------------------------------------------------------------------------------

-- Login with username or email, password reset: id and email of one account
create or replace function public.find_user_by_identifier(p_identifier text)
returns table (id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text
  from auth.users u
  where case
    when strpos(p_identifier, '@') > 0 then lower(u.email) = lower(trim(p_identifier))
    else u.id = (
      select p.id from public.profiles p
      where lower(p.username) = lower(trim(p_identifier))
      limit 1
    )
  end
  limit 1;
$$;

revoke all on function public.find_user_by_identifier(text) from public, anon, authenticated;
grant execute on function public.find_user_by_identifier(text) to service_role;

-- Admin user list with email; `p_query` matches username, display name or email
create or replace function public.admin_list_users(p_query text default null, p_limit integer default 100)
returns table (
  id uuid,
  username text,
  display_name text,
  email text,
  avatar_url text,
  is_admin boolean,
  is_banned boolean,
  mfa_enabled boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, u.email::text, p.avatar_url,
         p.is_admin, p.is_banned, p.mfa_enabled, p.created_at, p.updated_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where coalesce(trim(p_query), '') = ''
     or strpos(lower(p.username), lower(trim(p_query))) > 0
     or strpos(lower(coalesce(p.display_name, '')), lower(trim(p_query))) > 0
     or strpos(lower(coalesce(u.email, '')), lower(trim(p_query))) > 0
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

revoke all on function public.admin_list_users(text, integer) from public, anon, authenticated;
grant execute on function public.admin_list_users(text, integer) to service_role;

-- Replaced by find_user_by_identifier
drop function if exists public.get_email_by_username(text);

-- New users: profile without email
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
begin
  v_username := coalesce(
    new.raw_user_meta_data->>'username',
    new.raw_user_meta_data->>'user_name',
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, username, display_name, avatar_url)
  values (
    new.id,
    v_username,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', v_username),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update
  set
    username = coalesce(public.profiles.username, excluded.username),
    updated_at = timezone('utc'::text, now());

  return new;
end;
$$;

alter table public.profiles drop column email;

-- ------------------------------------------------------------------------------
-- 2. Platform columns of campaigns
--    Only the service role (server-side admin routes) and database owners may
--    set them. A future ownership transfer gets its own security-definer
--    function.
-- ------------------------------------------------------------------------------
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
    if new.is_suspended or new.suspension_reason is not null or new.storage_bytes_used <> 0 or new.max_seats <> 6 then
      raise exception 'Platform columns of campaigns can''t be set by users'
        using errcode = '42501';
    end if;
  elsif new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.suspension_reason is distinct from old.suspension_reason
     or new.storage_bytes_used is distinct from old.storage_bytes_used
     or new.max_seats is distinct from old.max_seats then
    raise exception 'Platform columns of campaigns can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_campaign_platform_columns() from public;

drop trigger if exists protect_campaign_platform_columns on public.campaigns;
create trigger protect_campaign_platform_columns
  before insert or update on public.campaigns
  for each row
  execute function private.protect_campaign_platform_columns();

-- ------------------------------------------------------------------------------
-- 3. DM key of a previous owner
-- ------------------------------------------------------------------------------
create or replace function private.revoke_dm_keys_on_owner_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.user_has_campaign_role(new.id, old.owner_id, array['owner', 'co_owner', 'dm']) then
    delete from public.campaign_keys k
    where k.campaign_id = new.id
      and k.user_id = old.owner_id
      and k.key_kind = 'dm';
  end if;
  return null;
end;
$$;

revoke all on function private.revoke_dm_keys_on_owner_change() from public;

drop trigger if exists revoke_dm_keys_on_owner_change on public.campaigns;
create trigger revoke_dm_keys_on_owner_change
  after update of owner_id on public.campaigns
  for each row
  when (new.owner_id is distinct from old.owner_id)
  execute function private.revoke_dm_keys_on_owner_change();

commit;
