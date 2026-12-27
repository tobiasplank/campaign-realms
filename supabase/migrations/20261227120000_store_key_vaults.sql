-- An upload of the browser's key vaults is one step (plan
-- documentation/20261221_plan_next_stage/, second vault package): the public
-- keys of the account and the vaults that hold their private halves are stored
-- together or not at all, so an account never carries keys no vault opens.
--
-- Only the server calls it, after it knows who is asking. It answers which
-- vaults were replaced and whether the account got its signing keys now; both
-- are read while the profile is held, so two uploads never judge the same state.
--
-- Additive for the release before, which goes on writing the tables itself.

/*
 * `p_keys`: { x25519, mlkem, version, ed25519?, mldsa? } or null, `p_vaults`:
 * [{ type, envelope, salt, iterations }]. Keys that are there already are never
 * replaced: everything sealed for them would be lost. Formats and sizes are
 * those of the check constraints.
 */
create function public.store_key_vaults(p_user_id uuid, p_keys jsonb, p_vaults jsonb)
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
    update public.profiles p
       set public_key_x25519 = p_keys->>'x25519',
           public_key_mlkem = p_keys->>'mlkem',
           key_version = (p_keys->>'version')::integer,
           public_key_ed25519 = coalesce(p_keys->>'ed25519', p.public_key_ed25519),
           public_key_mldsa = coalesce(p_keys->>'mldsa', p.public_key_mldsa),
           updated_at = now()
     where p.id = p_user_id;
  end if;

  select coalesce(array_agg(v.vault_type order by v.vault_type), '{}') into replaced
    from public.user_key_vaults v
   where v.user_id = p_user_id
     and v.vault_type in (select e->>'type' from jsonb_array_elements(p_vaults) e);

  insert into public.user_key_vaults as v (user_id, vault_type, encrypted_private_key, kdf_salt, kdf_iterations, updated_at)
  select p_user_id, e->>'type', e->>'envelope', e->>'salt', (e->>'iterations')::integer, now()
    from jsonb_array_elements(p_vaults) e
  on conflict (user_id, vault_type) do update
     set encrypted_private_key = excluded.encrypted_private_key,
         kdf_salt = excluded.kdf_salt,
         kdf_iterations = excluded.kdf_iterations,
         updated_at = excluded.updated_at;
  return next;
end;
$$;

revoke all on function public.store_key_vaults(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.store_key_vaults(uuid, jsonb, jsonb) to service_role;
