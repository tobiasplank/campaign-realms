-- Audit WP-04 (F-A2-3): key vault limits and removal of the legacy crypto tables.
--
-- 1. Device pairing and social recovery were placeholders: no code ever
--    created a usable handshake or a key shard. Their tables go.
-- 2. user_key_vaults keeps only the two vault types the app uses and gets
--    the same size and format limits as /api/crypto/vault (vaultWire.ts):
--    an AES-GCM envelope {ciphertext, iv} of at most 16 KiB, a 32-byte salt
--    and 1 to 10 KDF passes. Each user has at most two fixed-size rows, so the
--    vaults are not charged to storage quotas.
--
-- The limits are added NOT VALID and validated afterwards: should an old row
-- not fit, new writes are still checked and the migration does not fail.

drop table if exists public.device_handshake_requests;
drop table if exists public.campaign_social_recovery_shards;
drop table if exists public.campaign_social_recovery_settings;

-- No code reads or writes other vault types
delete from public.user_key_vaults where vault_type not in ('password_argon2id', 'recovery_seed');

alter table public.user_key_vaults drop constraint if exists user_key_vaults_vault_type_check;
alter table public.user_key_vaults
  add constraint user_key_vaults_vault_type_check check (vault_type in ('password_argon2id', 'recovery_seed'));

alter table public.user_key_vaults
  add constraint user_key_vaults_envelope_format check (
    char_length(encrypted_private_key) <= 16384
    and encrypted_private_key ~ '^\{"(ciphertext|iv)":"[A-Za-z0-9+/]+={0,2}","(ciphertext|iv)":"[A-Za-z0-9+/]+={0,2}"\}$'
  ) not valid,
  add constraint user_key_vaults_salt_format check (kdf_salt ~ '^[A-Za-z0-9+/]{43}=$') not valid,
  add constraint user_key_vaults_iterations_range check (kdf_iterations is null or kdf_iterations between 1 and 10) not valid;

do $$
begin
  alter table public.user_key_vaults validate constraint user_key_vaults_envelope_format;
  alter table public.user_key_vaults validate constraint user_key_vaults_salt_format;
  alter table public.user_key_vaults validate constraint user_key_vaults_iterations_range;
exception when check_violation then
  raise notice 'user_key_vaults: some existing rows exceed the new limits; the limits apply to new writes';
end;
$$;
