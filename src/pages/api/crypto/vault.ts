import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';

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
      .select('public_key_x25519, public_key_mlkem, key_version')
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

    // 1. Update public keys if provided
    if (publicKeys?.x25519PublicKey) {
      const { error: profileUpdateError } = await supabase
        .from('profiles')
        .update({
          public_key_x25519: publicKeys.x25519PublicKey,
          public_key_mlkem: publicKeys.mlkemPublicKey || null,
          key_version: publicKeys.keyVersion || 1,
        })
        .eq('id', currentUser.id);

      if (profileUpdateError) {
        throw profileUpdateError;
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
