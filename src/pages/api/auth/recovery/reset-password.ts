import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { deriveVaultKeyFromMnemonic, verifyRecoveryMnemonic } from '../../../../lib/crypto/recoverySeed';
import { base64ToBytes, bytesToBase64 } from '../../../../lib/crypto/encoding';
import { decryptJson, encryptJson } from '../../../../lib/crypto/aes';
import { deriveVaultKeyArgon2id } from '../../../../lib/crypto/kdf';
import type { AesEncryptedPayload, HybridPrivateKeys } from '../../../../lib/crypto/types';

export const POST: APIRoute = async (context) => {
  const serviceClient = createSupabaseServiceClient();

  if (!serviceClient) {
    return new Response(
      JSON.stringify({ success: false, error: 'Service role client not configured on server' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { identifier, mnemonic, newPassword } = body;

    if (!identifier || !mnemonic || !newPassword) {
      return new Response(
        JSON.stringify({ success: false, error: 'Identifier (email/username), recovery seed, and new password are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (newPassword.length < 12) {
      return new Response(
        JSON.stringify({ success: false, error: 'New password must be at least 12 characters' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!verifyRecoveryMnemonic(mnemonic)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid 12-word recovery seed phrase' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 1. Locate user profile by username or email
    const trimmedIdentifier = identifier.trim().toLowerCase();
    const { data: profile, error: profileError } = await serviceClient
      .from('profiles')
      .select('id, email, username')
      .or(`email.ilike.${trimmedIdentifier},username.ilike.${trimmedIdentifier}`)
      .maybeSingle();

    if (profileError || !profile) {
      return new Response(
        JSON.stringify({ success: false, error: 'Adventurer account not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. Fetch recovery seed vault
    const { data: recoveryVault, error: vaultError } = await serviceClient
      .from('user_key_vaults')
      .select('encrypted_private_key, kdf_salt')
      .eq('user_id', profile.id)
      .eq('vault_type', 'recovery_seed')
      .maybeSingle();

    if (vaultError || !recoveryVault) {
      return new Response(
        JSON.stringify({ success: false, error: 'No recovery seed vault found for this account' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Decrypt private identity keys using the 12-word recovery seed
    const recoverySalt = base64ToBytes(recoveryVault.kdf_salt);
    const recoveryVaultKey = await deriveVaultKeyFromMnemonic(mnemonic, '', recoverySalt);
    const encryptedPayload: AesEncryptedPayload = JSON.parse(recoveryVault.encrypted_private_key);

    let privateKeys: HybridPrivateKeys;
    try {
      privateKeys = await decryptJson<HybridPrivateKeys>(recoveryVaultKey, encryptedPayload);
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Recovery seed phrase is incorrect or does not match this account' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Re-encrypt identity keys with the new password
    const newPasswordSalt = crypto.getRandomValues(new Uint8Array(32));
    const newPasswordVaultKey = await deriveVaultKeyArgon2id(newPassword, newPasswordSalt, 3);
    const newEncryptedPasswordVault = await encryptJson(newPasswordVaultKey, privateKeys);

    // 5. Update user password in Supabase Auth via admin API
    const { error: authUpdateError } = await serviceClient.auth.admin.updateUserById(profile.id, {
      password: newPassword,
    });

    if (authUpdateError) {
      throw authUpdateError;
    }

    // 6. Upsert the re-encrypted password vault
    const { error: vaultUpsertError } = await serviceClient
      .from('user_key_vaults')
      .upsert(
        {
          user_id: profile.id,
          vault_type: 'password_argon2id',
          encrypted_private_key: JSON.stringify(newEncryptedPasswordVault),
          kdf_salt: bytesToBase64(newPasswordSalt),
          kdf_iterations: 3,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,vault_type' }
      );

    if (vaultUpsertError) {
      throw vaultUpsertError;
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Account password reset successfully and E2EE Identity Vault re-encrypted without data loss.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err.message || 'Failed to recover account' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
