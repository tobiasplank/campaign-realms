-- ==============================================================================
-- Migration: 20261203060000_signing_keys_and_dm_keys.sql
-- Plan 006, phase 5 (sections 6.3 and 6.4)
--   1. profiles: public keys of the hybrid signing keypair (Ed25519 + ML-DSA-65).
--      The private keys live inside the encrypted key vault.
--   2. campaign_keys.key_kind: the campaign key ('campaign') goes to every
--      member, the DM key ('dm') only to owner, co-owner and DM.
--   3. Inserting keys requires campaign membership of the sender (and a DM
--      role for DM keys); DM keys are deleted when the role is lost.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Signing public keys
--    Ed25519: 32 bytes = 44 base64 characters.
--    ML-DSA-65: 1952 bytes = 2604 base64 characters (one '=' of padding).
-- ------------------------------------------------------------------------------
alter table public.profiles
  add column public_key_ed25519 text,
  add column public_key_mldsa text,
  add constraint profiles_public_key_ed25519_format
    check (public_key_ed25519 is null or public_key_ed25519 ~ '^[A-Za-z0-9+/]{43}=$'),
  add constraint profiles_public_key_mldsa_format
    check (public_key_mldsa is null or (char_length(public_key_mldsa) = 2604 and public_key_mldsa ~ '^[A-Za-z0-9+/]+=$')),
  -- Both or neither: a half keypair can't verify hybrid signatures.
  add constraint profiles_signing_keys_complete
    check ((public_key_ed25519 is null) = (public_key_mldsa is null));

-- ------------------------------------------------------------------------------
-- 2. Key kinds
-- ------------------------------------------------------------------------------
alter table public.campaign_keys
  add column key_kind text not null default 'campaign'
    constraint campaign_keys_key_kind_check check (key_kind in ('campaign', 'dm'));

alter table public.campaign_keys
  drop constraint campaign_keys_campaign_id_user_id_key_version_key,
  add constraint campaign_keys_campaign_user_kind_version_key unique (campaign_id, user_id, key_kind, key_version);

-- Role check for any user (has_campaign_role checks the current user)
create or replace function private.user_has_campaign_role(p_campaign_id uuid, p_user_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    'owner' = any (p_roles) and exists (
      select 1 from public.campaigns c
      where c.id = p_campaign_id
        and c.owner_id = p_user_id
    )
  ) or exists (
    select 1 from public.campaign_members m
    where m.campaign_id = p_campaign_id
      and m.user_id = p_user_id
      and m.role = any (p_roles)
  );
$$;

revoke all on function private.user_has_campaign_role(uuid, uuid, text[]) from public;
grant execute on function private.user_has_campaign_role(uuid, uuid, text[]) to authenticated;

-- May this user hold a key of this kind? Campaign key: any member; DM key: DM roles.
create or replace function private.may_hold_campaign_key(p_campaign_id uuid, p_user_id uuid, p_key_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_key_kind
    when 'campaign' then private.is_user_in_campaign(p_campaign_id, p_user_id)
    when 'dm' then private.is_campaign_member(p_campaign_id)
      and private.user_has_campaign_role(p_campaign_id, p_user_id, array['owner', 'co_owner', 'dm'])
    else false
  end;
$$;

revoke all on function private.may_hold_campaign_key(uuid, uuid, text) from public;
grant execute on function private.may_hold_campaign_key(uuid, uuid, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Policies
--    is_user_in_campaign already requires the sender to be a member. DM keys
--    can only be handed out by someone who holds a DM role (and the key).
-- ------------------------------------------------------------------------------
drop policy if exists "Members can distribute keys to campaign members" on public.campaign_keys;
create policy "Members can distribute keys to campaign members"
  on public.campaign_keys
  for insert
  to authenticated
  with check (
    private.may_hold_campaign_key(campaign_id, user_id, key_kind)
    and (
      key_kind = 'campaign'
      or private.has_campaign_role(campaign_id, array['owner', 'co_owner', 'dm'])
    )
  );

drop policy if exists "Users can update their own campaign keys" on public.campaign_keys;
create policy "Users can update their own campaign keys"
  on public.campaign_keys
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and private.may_hold_campaign_key(campaign_id, user_id, key_kind)
  );

-- ------------------------------------------------------------------------------
-- 4. DM keys follow the role
--    When a member loses the DM role or leaves, their DM key rows are deleted.
--    (What they already decrypted can't be taken back; new DM content is
--    protected once the DM key is rotated.)
-- ------------------------------------------------------------------------------
create or replace function private.revoke_dm_keys_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.user_has_campaign_role(old.campaign_id, old.user_id, array['owner', 'co_owner', 'dm']) then
    delete from public.campaign_keys k
    where k.campaign_id = old.campaign_id
      and k.user_id = old.user_id
      and k.key_kind = 'dm';
  end if;
  return null;
end;
$$;

revoke all on function private.revoke_dm_keys_on_role_change() from public;

drop trigger if exists revoke_dm_keys_on_role_change on public.campaign_members;
create trigger revoke_dm_keys_on_role_change
  after update of role or delete on public.campaign_members
  for each row
  execute function private.revoke_dm_keys_on_role_change();

commit;
