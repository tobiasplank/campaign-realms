/**
 * The user's key vaults and public keys (E2EE identity, audit WP-04):
 * GET returns the public keys and the two encrypted vaults, POST stores
 * public keys once and replaces vaults. Bodies are size-limited and parsed
 * strictly (`vaultWire.ts`); the database repeats the limits.
 */
import type { APIRoute } from 'astro';
import { resolveLocale, type Locale, translate } from '../../../i18n';
import { json, readJsonBody } from '../../../lib/http';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { updateProfileAsServer } from '../../../lib/auth/profileFlags';
import { sendSecurityMail } from '../../../lib/mail/security';
import { parseVaultUpload, PASSWORD_VAULT, RECOVERY_VAULT, VAULT_BODY_MAX_BYTES, type VaultPublicKeys, type VaultType } from '../../../lib/crypto/vaultWire';

const vaultError = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: translate(locale, `identity.server.${key}`) }, status);

/**
 * The stored vaults an upload replaces and the account is told about. An
 * account from before the signing keys gets them once: unlocking then stores
 * the password vault again (no mail), a recovery with the seed stores both
 * (the mail about the password says it).
 */
function vaultMails(stored: readonly string[], uploaded: readonly VaultType[], addsSigningKeys: boolean): VaultType[] {
  const replaced = uploaded.filter((type) => stored.includes(type));
  if (!addsSigningKeys || !uploaded.includes(PASSWORD_VAULT)) return replaced;
  if (uploaded.length === 1) return [];
  return replaced.includes(PASSWORD_VAULT) ? [PASSWORD_VAULT] : replaced;
}

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return vaultError('unauthenticated', 401, locale);

  const [profile, vaults] = await Promise.all([
    supabase.from('profiles').select('public_key_x25519, public_key_mlkem, public_key_ed25519, public_key_mldsa, key_version').eq('id', user.id).maybeSingle(),
    supabase.from('user_key_vaults').select('vault_type, encrypted_private_key, kdf_salt, kdf_iterations').eq('user_id', user.id),
  ]);
  if (profile.error || vaults.error) {
    console.error('[vault] Loading failed:', profile.error?.code ?? vaults.error?.code);
    return vaultError('loadFailed', 500, locale);
  }

  const row = profile.data;
  const publicKeys: VaultPublicKeys | null =
    row?.public_key_x25519 && row.public_key_mlkem
      ? {
          x25519PublicKey: row.public_key_x25519,
          mlkemPublicKey: row.public_key_mlkem,
          keyVersion: row.key_version || 1,
          ...(row.public_key_ed25519 && row.public_key_mldsa ? { ed25519PublicKey: row.public_key_ed25519, mldsaPublicKey: row.public_key_mldsa } : {}),
        }
      : null;
  return json({ success: true, publicKeys, vaults: vaults.data ?? [] });
};

export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return vaultError('unauthenticated', 401, locale);

  const body = await readJsonBody(context.request, VAULT_BODY_MAX_BYTES);
  if (!body.ok) return vaultError(body.status === 413 ? 'tooLarge' : 'invalidRequest', body.status, locale);
  const upload = parseVaultUpload(body.value);
  if (!upload) return vaultError('invalidRequest', 400, locale);

  // What the server holds decides what this upload is, never what the browser
  // sends along. Read before anything is written.
  const [profile, stored] = await Promise.all([
    supabase.from('profiles').select('public_key_x25519, public_key_mlkem, public_key_ed25519, public_key_mldsa').eq('id', user.id).maybeSingle(),
    supabase.from('user_key_vaults').select('vault_type').eq('user_id', user.id),
  ]);
  if (profile.error || stored.error) {
    console.error('[vault] Reading what is stored failed:', profile.error?.code ?? stored.error?.code);
    return vaultError('saveFailed', 500, locale);
  }
  const current = profile.data;
  const keys = upload.publicKeys;

  if (keys) {
    // Replacing an existing identity would make every character and grant
    // wrapped for it unreadable; only adding signing keys is allowed.
    const replaces = (before: string | null | undefined, after: string | undefined) => Boolean(before && after && before !== after);
    if (
      replaces(current?.public_key_x25519, keys.x25519PublicKey) ||
      replaces(current?.public_key_mlkem, keys.mlkemPublicKey) ||
      replaces(current?.public_key_ed25519, keys.ed25519PublicKey) ||
      replaces(current?.public_key_mldsa, keys.mldsaPublicKey)
    ) {
      return vaultError('identityExists', 409, locale);
    }

    // Public keys are platform columns: only the service role writes them,
    // after the identity check above (WP-01).
    const updated = await updateProfileAsServer(createSupabaseServiceClient(), user.id, {
      public_key_x25519: keys.x25519PublicKey,
      public_key_mlkem: keys.mlkemPublicKey,
      key_version: keys.keyVersion,
      ...(keys.ed25519PublicKey && keys.mldsaPublicKey ? { public_key_ed25519: keys.ed25519PublicKey, public_key_mldsa: keys.mldsaPublicKey } : {}),
    });
    if (!updated) return vaultError('saveFailed', 500, locale);
  }

  const mails = vaultMails(
    stored.data.map((row) => row.vault_type),
    upload.vaults.map((vault) => vault.vaultType),
    Boolean(keys?.ed25519PublicKey && !current?.public_key_ed25519 && !current?.public_key_mldsa),
  );

  for (const vault of upload.vaults) {
    const { error } = await supabase.from('user_key_vaults').upsert(
      {
        user_id: user.id,
        vault_type: vault.vaultType,
        encrypted_private_key: vault.encryptedPrivateKey,
        kdf_salt: vault.kdfSalt,
        kdf_iterations: vault.iterations,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,vault_type' },
    );
    if (error) {
      if (error.code === '23514' || error.code === '22P02') return vaultError('invalidRequest', 400, locale);
      if (error.code === '42501') return vaultError('forbidden', 403, locale);
      console.error('[vault] Saving a vault failed:', error.code);
      return vaultError('saveFailed', 500, locale);
    }
    if (mails.includes(vault.vaultType)) {
      void sendSecurityMail(user, vault.vaultType === RECOVERY_VAULT ? 'recoverySeed' : 'vaultPassword', { origin: context.url.origin });
    }
  }

  return json({ success: true });
};
