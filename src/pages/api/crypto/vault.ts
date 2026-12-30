/**
 * The user's key vaults and public keys (E2EE identity, audit WP-04):
 * GET returns the public keys and the two encrypted vaults, POST stores
 * public keys once and replaces vaults, all of it or nothing
 * (`store_key_vaults`); the database lets a vault be replaced only after a
 * code of the second factor. Bodies are size-limited and parsed strictly
 * (`vaultWire.ts`); the database repeats the limits.
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { resolveLocale, type Locale, translate } from '../../../i18n';
import { json, readJsonBody } from '../../../lib/http';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { sendSecurityMail } from '../../../lib/mail/security';
import { hasFreshCode } from '../../../lib/auth/confirmedSessions';
import { factorOf } from '../../../lib/auth/signInAttempt';
import { parseVaultUpload, PASSWORD_VAULT, RECOVERY_VAULT, VAULT_BODY_MAX_BYTES, type VaultPublicKeys, type VaultType } from '../../../lib/crypto/vaultWire';

/** How long a code counts here */
const CODE_COUNTS_MS = 30 * 60 * 1000;

const vaultError = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: translate(locale, `identity.server.${key}`) }, status);

/**
 * The stored vaults an upload replaces and the account is told about. An
 * account from before the signing keys gets them once: unlocking then stores
 * the password vault again (no mail), a recovery with the seed stores both
 * (the mail about the password says it).
 */
function vaultMails(before: readonly string[], uploaded: readonly VaultType[], addsSigningKeys: boolean): VaultType[] {
  const replaced = uploaded.filter((type) => before.includes(type));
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
    supabase.from('user_key_vaults').select('vault_type, encrypted_private_key, kdf_salt, kdf_iterations, encrypted_used_passwords').eq('user_id', user.id),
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
  // Beside the vaults, not in them: a page from before reads its rows strictly
  const usedPasswords = vaults.data.find((vault) => vault.vault_type === PASSWORD_VAULT)?.encrypted_used_passwords ?? null;
  return json({ success: true, publicKeys, vaults: vaults.data.map(({ encrypted_used_passwords: _, ...vault }) => vault), usedPasswords });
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

  // Vaults and public keys are platform data: only the server writes them, in
  // one step, and what the database held decides what this upload is
  const service = createSupabaseServiceClient();
  if (!service) {
    console.error('[vault] Saving needs the service client');
    return vaultError('saveFailed', 500, locale);
  }
  // Asked before the form was filled in (mfa/fresh.ts), which may take a while
  const factor = await factorOf(service, user.id);
  const { data: opened } = await supabase.auth.getSession();
  const confirmed = factor ? await hasFreshCode(service, user.id, opened.session?.access_token, factor, Date.now(), CODE_COUNTS_MS) : undefined;
  if (confirmed === undefined) return vaultError('saveFailed', 503, locale);
  const keys = upload.publicKeys;
  const { data, error } = await service
    .rpc('store_key_vaults', {
      p_user_id: user.id,
      p_keys: keys && {
        x25519: keys.x25519PublicKey,
        mlkem: keys.mlkemPublicKey,
        version: keys.keyVersion,
        ...(keys.ed25519PublicKey && keys.mldsaPublicKey ? { ed25519: keys.ed25519PublicKey, mldsa: keys.mldsaPublicKey } : {}),
      },
      p_vaults: upload.vaults.map((vault) => ({ type: vault.vaultType, envelope: vault.encryptedPrivateKey, salt: vault.kdfSalt, iterations: vault.iterations })),
      ...(upload.usedPasswords ? { p_used_passwords: upload.usedPasswords } : {}),
      p_confirmed: confirmed,
    })
    .single();
  if (error) {
    // Replacing an existing identity would make every character and grant wrapped for it unreadable
    if (error.details === 'identity_exists') return vaultError('identityExists', 409, locale);
    if (error.code === '23514' || error.code === '22P02') return vaultError('invalidRequest', 400, locale);
    if (error.details === 'code_needed') return json({ success: false, code: 'mfaRequired', error: context.locals.t('auth.guard.mfaRequired') }, 401);
    if (error.code === '42501') return vaultError('forbidden', 403, locale);
    console.error('[vault] Saving failed:', error.code);
    return vaultError('saveFailed', 500, locale);
  }

  for (const type of vaultMails(data.replaced, upload.vaults.map((vault) => vault.vaultType), data.added_signing_keys)) {
    await noteEvent(context, user.id, type === RECOVERY_VAULT ? 'seedRenewed' : 'vaultPasswordChanged');
    void sendSecurityMail(user, type === RECOVERY_VAULT ? 'recoverySeed' : 'vaultPassword', { origin: context.url.origin });
  }
  return json({ success: true });
};
