-- The last five passwords are not taken again (src/lib/auth/passwordHistory.ts
-- for signing in, src/lib/crypto/usedPasswords.ts for the vault). The server
-- keeps slow, salted digests of the first; those of the vault are made in the
-- browser and arrive encrypted, so the server can't read them.

create table public.used_passwords (
  id uuid primary key default private.uuid_v7(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- scrypt, with its cost and a salt of its own
  digest text not null check (digest ~ '^scrypt:[0-9]{2}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$'),
  created_at timestamptz not null default now()
);

create index idx_used_passwords_user on public.used_passwords (user_id, created_at desc, id desc);
alter table public.used_passwords enable row level security;
revoke all on public.used_passwords from public, anon, authenticated;
grant select, insert, delete on public.used_passwords to service_role;

-- Adds a digest and drops all but the newest five. `p_first`: the password an
-- account had before this list began, only while the list is empty.
create function public.note_used_password(p_user_id uuid, p_digest text, p_first boolean default false)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform 1 from public.profiles p where p.id = p_user_id for update;
  if p_first and exists (select 1 from public.used_passwords u where u.user_id = p_user_id) then
    return;
  end if;
  insert into public.used_passwords (user_id, digest, created_at) values (p_user_id, p_digest, clock_timestamp());
  delete from public.used_passwords u
   where u.user_id = p_user_id
     and u.id not in (select k.id from public.used_passwords k where k.user_id = p_user_id order by k.created_at desc, k.id desc limit 5);
end;
$$;

revoke all on function public.note_used_password(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.note_used_password(uuid, text, boolean) to service_role;

-- Vaults are written only by the server, in one step with their keys
-- (store_key_vaults, since 20261227120000); members read their own
drop policy "Users manage their own key vaults" on public.user_key_vaults;
create policy "Users read their own key vaults" on public.user_key_vaults
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.user_key_vaults from anon, authenticated;

-- Of the vault, beside the password vault; five digests need about 900 characters
alter table public.user_key_vaults
  add column encrypted_used_passwords text,
  add constraint user_key_vaults_used_passwords_size check (
    encrypted_used_passwords is null or (vault_type = 'password_argon2id' and octet_length(encrypted_used_passwords) between 20 and 4096)
  );

/*
 * As before (20261227120000_store_key_vaults.sql), with two more:
 * `p_used_passwords` goes beside the password vault: with a new vault, or on
 * its own while there is none yet. `p_confirmed` says whether the account has
 * shown its second factor; replacing a vault asks for it, adding the signing
 * keys an old account lacks does not. Both have defaults for the release before.
 */
drop function public.store_key_vaults(uuid, jsonb, jsonb);
create function public.store_key_vaults(p_user_id uuid, p_keys jsonb, p_vaults jsonb, p_used_passwords text default null, p_confirmed boolean default true)
returns table (replaced text[], added_signing_keys boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  select p.* into v_profile from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'No such account' using errcode = '42501';
  end if;
  if jsonb_typeof(p_vaults) is distinct from 'array' or jsonb_array_length(p_vaults) > 2 then
    raise exception 'Malformed vaults' using errcode = '23514';
  end if;
  if p_keys is null and v_profile.public_key_x25519 is null then
    raise exception 'A vault belongs to public keys' using errcode = '23514';
  end if;

  added_signing_keys := false;
  if p_keys is not null then
    if p_keys->>'x25519' is null or p_keys->>'mlkem' is null or p_keys->>'version' is null
       or (p_keys->>'ed25519' is null) <> (p_keys->>'mldsa' is null) then
      raise exception 'Malformed keys' using errcode = '23514';
    end if;
    if v_profile.public_key_x25519 <> p_keys->>'x25519'
       or v_profile.public_key_mlkem <> p_keys->>'mlkem'
       or v_profile.public_key_ed25519 <> p_keys->>'ed25519'
       or v_profile.public_key_mldsa <> p_keys->>'mldsa' then
      raise exception 'The account has other keys' using errcode = '23505', detail = 'identity_exists';
    end if;
    -- New keys come with a vault that opens them
    if (v_profile.public_key_x25519 is null or (v_profile.public_key_ed25519 is null and p_keys->>'ed25519' is not null))
       and jsonb_array_length(p_vaults) = 0 then
      raise exception 'New keys need a vault' using errcode = '23514';
    end if;
    added_signing_keys := p_keys->>'ed25519' is not null and v_profile.public_key_ed25519 is null and v_profile.public_key_mldsa is null;
  end if;

  select coalesce(array_agg(v.vault_type order by v.vault_type), '{}') into replaced
    from public.user_key_vaults v
   where v.user_id = p_user_id
     and v.vault_type in (select e->>'type' from jsonb_array_elements(p_vaults) e);
  if p_confirmed is not true and cardinality(replaced) > 0 and not (added_signing_keys and jsonb_array_length(p_vaults) = 1) then
    raise exception 'The second factor comes first' using errcode = '42501', detail = 'code_needed';
  end if;

  if p_keys is not null then
    update public.profiles p
       set public_key_x25519 = p_keys->>'x25519',
           public_key_mlkem = p_keys->>'mlkem',
           key_version = (p_keys->>'version')::integer,
           public_key_ed25519 = coalesce(p_keys->>'ed25519', p.public_key_ed25519),
           public_key_mldsa = coalesce(p_keys->>'mldsa', p.public_key_mldsa),
           updated_at = now()
     where p.id = p_user_id;
  end if;

  insert into public.user_key_vaults as v (user_id, vault_type, encrypted_private_key, kdf_salt, kdf_iterations, updated_at)
  select p_user_id, e->>'type', e->>'envelope', e->>'salt', (e->>'iterations')::integer, now()
    from jsonb_array_elements(p_vaults) e
  on conflict (user_id, vault_type) do update
     set encrypted_private_key = excluded.encrypted_private_key,
         kdf_salt = excluded.kdf_salt,
         kdf_iterations = excluded.kdf_iterations,
         updated_at = excluded.updated_at;

  if p_used_passwords is not null then
    update public.user_key_vaults v
       set encrypted_used_passwords = p_used_passwords
     where v.user_id = p_user_id and v.vault_type = 'password_argon2id'
       and (v.encrypted_used_passwords is null or exists (select 1 from jsonb_array_elements(p_vaults) e where e->>'type' = 'password_argon2id'));
  end if;
  return next;
end;
$$;

revoke all on function public.store_key_vaults(uuid, jsonb, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.store_key_vaults(uuid, jsonb, jsonb, text, boolean) to service_role;
