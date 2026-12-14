import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { updateProfileAsServer } from '../../../lib/auth/profileFlags';

/** Ed25519: 32 bytes; ML-DSA-65: 1952 bytes (same checks as the profiles constraints) */
const ED25519_PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const MLDSA_PUBLIC_KEY = /^[A-Za-z0-9+/]{2603}=$/;

/** Signing public keys from the request: both, neither (undefined) or invalid (null) */
function parseSigningKeys(publicKeys: unknown): { ed25519: string; mldsa: string } | undefined | null {
  if (typeof publicKeys !== 'object' || publicKeys === null) return undefined;
  const { ed25519PublicKey, mldsaPublicKey } = publicKeys as Record<string, unknown>;
  if (ed25519PublicKey === undefined && mldsaPublicKey === undefined) return undefined;
  if (typeof ed25519PublicKey !== 'string' || !ED25519_PUBLIC_KEY.test(ed25519PublicKey)) return null;
  if (typeof mldsaPublicKey !== 'string' || !MLDSA_PUBLIC_KEY.test(mldsaPublicKey)) return null;
  return { ed25519: ed25519PublicKey, mldsa: mldsaPublicKey };
}

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    // 1. Fetch public keys from profiles
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('public_key_x25519, public_key_mlkem, public_key_ed25519, public_key_mldsa, key_version')
      .eq('id', currentUser.id)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    // 2. Fetch vaults
    const { data: vaults, error: vaultsError } = await supabase
      .from('user_key_vaults')
      .select('id, vault_type, encrypted_private_key, kdf_salt, kdf_iterations, updated_at')
      .eq('user_id', currentUser.id);

    if (vaultsError) {
      throw vaultsError;
    }

    return new Response(
      JSON.stringify({
        success: true,
        publicKeys: profile?.public_key_x25519
          ? {
              x25519PublicKey: profile.public_key_x25519,
              mlkemPublicKey: profile.public_key_mlkem || '',
              keyVersion: profile.key_version || 1,
              ...(profile.public_key_ed25519 && profile.public_key_mldsa
                ? { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa }
                : {}),
            }
          : null,
        vaults: vaults || [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to fetch vault records' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthenticated' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { publicKeys, vaults } = body;
    const signingKeys = parseSigningKeys(publicKeys);

    if (signingKeys === null) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid signing public keys' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 1. Update public keys if provided
    if (publicKeys?.x25519PublicKey) {
      // Replacing an existing identity would make every character and grant
      // wrapped for it unreadable; only adding signing keys is allowed.
      const { data: current } = await supabase
        .from('profiles')
        .select('public_key_x25519, public_key_mlkem, public_key_ed25519')
        .eq('id', currentUser.id)
        .maybeSingle();
      const replacesKem =
        current?.public_key_x25519 &&
        (current.public_key_x25519 !== publicKeys.x25519PublicKey || current.public_key_mlkem !== publicKeys.mlkemPublicKey);
      const replacesSigning = current?.public_key_ed25519 && signingKeys && current.public_key_ed25519 !== signingKeys.ed25519;
      if (replacesKem || replacesSigning) {
        return new Response(
          JSON.stringify({ success: false, error: 'An identity already exists for this account' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const { x25519PublicKey, mlkemPublicKey, keyVersion } = publicKeys;
      if (
        typeof x25519PublicKey !== 'string' ||
        (mlkemPublicKey !== undefined && mlkemPublicKey !== null && typeof mlkemPublicKey !== 'string') ||
        (keyVersion !== undefined && (!Number.isInteger(keyVersion) || keyVersion < 1))
      ) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid public keys' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Public keys are platform columns: only the service role writes them,
      // after the identity check above (WP-01).
      const updated = await updateProfileAsServer(createSupabaseServiceClient(), currentUser.id, {
        public_key_x25519: x25519PublicKey,
        public_key_mlkem: mlkemPublicKey || null,
        key_version: keyVersion ?? 1,
        ...(signingKeys ? { public_key_ed25519: signingKeys.ed25519, public_key_mldsa: signingKeys.mldsa } : {}),
      });

      if (!updated) {
        throw new Error('Failed to update public keys');
      }
    }

    // 2. Upsert vaults if provided
    if (Array.isArray(vaults)) {
      for (const vault of vaults) {
        const { error: vaultUpsertError } = await supabase
          .from('user_key_vaults')
          .upsert(
            {
              user_id: currentUser.id,
              vault_type: vault.vaultType,
              encrypted_private_key: vault.encryptedPrivateKey,
              kdf_salt: vault.kdfSalt,
              kdf_iterations: vault.iterations ?? 3,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,vault_type' }
          );

        if (vaultUpsertError) {
          throw vaultUpsertError;
        }
      }
    }

    return new Response(
      JSON.stringify({ success: true, message: 'Vault updated successfully' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to update vault' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
