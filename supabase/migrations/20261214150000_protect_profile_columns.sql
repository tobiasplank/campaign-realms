-- Audit fix WP-01 (documentation/20261214_audit_fixplan.md, findings F-A4-1
-- and F-A4-2): privilege flags on profiles are no longer writable or readable
-- by users.
--
-- The baseline granted ALL on profiles to anon and authenticated, and the
-- update policy only checked the row owner. Any signed-in user could set
-- is_admin, is_banned and mfa_enabled on their own row, and every account could
-- list those flags for everyone. From now on:
--   * anon has no rights on profiles;
--   * authenticated reads only the public columns (names, avatar, public keys)
--     and updates only its own name and avatar;
--   * flags, public keys and timestamps are written only by the server with the
--     service role (after its own checks), guarded twice: by column grants and
--     by a trigger that also holds if a later migration grants too much again;
--   * policies that need the admin flag ask private.is_platform_admin().

-- 1. Admin check that policies can use without reading the flag column ---------

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

revoke all on function private.is_platform_admin() from public;
grant execute on function private.is_platform_admin() to authenticated;

drop policy if exists "Admins can update system settings" on public.system_settings;
create policy "Admins can update system settings" on public.system_settings
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

drop policy if exists "Admins can view audit logs" on public.admin_audit_logs;
create policy "Admins can view audit logs" on public.admin_audit_logs
  for select to authenticated
  using ((select private.is_platform_admin()));

drop policy if exists "Admins can insert audit logs" on public.admin_audit_logs;
create policy "Admins can insert audit logs" on public.admin_audit_logs
  for insert to authenticated
  with check ((select auth.uid()) = admin_id and (select private.is_platform_admin()));

-- 2. Column grants ---------------------------------------------------------------

revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;

grant select (
  id,
  username,
  display_name,
  avatar_url,
  public_key_x25519,
  public_key_mlkem,
  public_key_ed25519,
  public_key_mldsa,
  key_version
) on public.profiles to authenticated;

grant update (username, display_name, avatar_url, updated_at) on public.profiles to authenticated;

-- Profiles are created by public.handle_new_user (security definer) and by the
-- server; users never insert them directly.
drop policy if exists "Users can insert own profile" on public.profiles;

-- 3. Trigger guard -------------------------------------------------------------

create or replace function private.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Definer functions run as their owner and the server as service_role.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'Profiles can''t be created by users'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.is_admin is distinct from old.is_admin
     or new.is_banned is distinct from old.is_banned
     or new.mfa_enabled is distinct from old.mfa_enabled
     or new.last_password_change is distinct from old.last_password_change
     or new.key_version is distinct from old.key_version
     or new.public_key_x25519 is distinct from old.public_key_x25519
     or new.public_key_mlkem is distinct from old.public_key_mlkem
     or new.public_key_ed25519 is distinct from old.public_key_ed25519
     or new.public_key_mldsa is distinct from old.public_key_mldsa
     or new.created_at is distinct from old.created_at then
    raise exception 'Platform columns of profiles can''t be changed by users'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_profile_columns() from public;

drop trigger if exists protect_profile_columns on public.profiles;
create trigger protect_profile_columns
  before insert or update on public.profiles
  for each row
  execute function private.protect_profile_columns();
