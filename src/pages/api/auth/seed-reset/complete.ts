/**
 * Step 2 of the login password reset with the recovery seed: checks the
 * returned secret, then the second factor if the account uses one, signs the
 * user in, sets the new login password and ends all other sessions. The
 * vault is not touched.
 *
 * POST /api/auth/seed-reset/complete { challengeId, proof, password, confirmPassword, mfaCode? }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../../lib/http';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { base64ToBytes } from '../../../../lib/crypto/encoding';
import { digestsEqual, SEED_CHALLENGE_MAX_ATTEMPTS, sha256Hex } from '../../../../lib/auth/seedReset';
import { validateNewPassword } from '../../../../lib/auth/passwordReset';
import { hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { noteSignIn } from '../../../../lib/auth/devices';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { errorCode } from '../../../../lib/api/errors';
import { closeStreamsOf } from '../../../../lib/realtime/openStreams';
import { objectWith, UUID } from '../../../../lib/validate';

export const POST: APIRoute = async (context) => {
  const { request, locals } = context;
  const body = objectWith(await readJsonOrNull(request), ['challengeId', 'proof', 'password', 'confirmPassword', 'mfaCode']);
  if (!body) return json({ error: 'missingFields' }, 400);
  const { challengeId, proof, password, confirmPassword, mfaCode } = body;
  if (typeof challengeId !== 'string' || !UUID.test(challengeId) || typeof proof !== 'string' || proof.length > 100) {
    return json({ error: 'missingFields' }, 400);
  }
  const invalid = validateNewPassword(password, confirmPassword);
  if (invalid) return json({ error: invalid }, 400);

  const service = createSupabaseServiceClient();
  if (!service) return json({ error: 'serverError' }, 500);

  const { data: claimed } = await service
    .rpc('claim_password_seed_challenge', { p_id: challengeId, p_max_attempts: SEED_CHALLENGE_MAX_ATTEMPTS })
    .maybeSingle();
  if (!claimed) return json({ error: 'seedResetExpired' }, 400);

  let proofHash: string;
  try {
    proofHash = sha256Hex(base64ToBytes(proof));
  } catch {
    return json({ error: 'seedResetFailed' }, 403);
  }
  if (!claimed.user_id || !digestsEqual(proofHash, claimed.secret_hash)) return json({ error: 'seedResetFailed' }, 403);
  const userId = claimed.user_id;

  // Second factor before any session exists
  const { data: factorData } = await service.auth.admin.mfa.listFactors({ userId });
  const totp = (factorData?.factors ?? []).find((factor) => factor.status === 'verified' && factor.factor_type === 'totp');
  const code = typeof mfaCode === 'string' ? mfaCode.trim() : '';
  if (totp && !code) return json({ error: 'mfaRequired' }, 401);

  const { data: userData } = await service.auth.admin.getUserById(userId);
  const email = userData.user?.email;
  if (!email) return json({ error: 'seedResetFailed' }, 403);
  const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError || !link.properties?.hashed_token) {
    console.error('[auth] Seed reset sign-in link failed:', errorCode(linkError));
    return json({ error: 'serverError' }, 500);
  }
  const { error: verifyError } = await locals.supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (verifyError) {
    // Banned accounts end here
    console.error('[auth] Seed reset sign-in failed:', errorCode(verifyError));
    return json({ error: 'seedResetFailed' }, 403);
  }

  const withRecoveryCode = /-/.test(code) || code.length >= 8;
  if (totp) {
    const passed = withRecoveryCode ? await redeemMfaRecoveryCode(service, userId, code) : await verifyTotp(locals.supabase, totp.id, code);
    if (!passed) {
      await locals.supabase.auth.signOut({ scope: 'local' });
      return json({ error: 'mfaInvalid' }, 403);
    }
    if (withRecoveryCode && userData.user) void sendSecurityMail(userData.user, 'mfaRecovered', { origin: context.url.origin });
  }

  const { error: updateError } = await locals.supabase.auth.updateUser({ password: password as string });
  if (updateError) {
    await locals.supabase.auth.signOut({ scope: 'local' });
    if (updateError.code === 'same_password') return json({ error: 'samePassword' }, 400);
    if (updateError.code === 'weak_password') return json({ error: 'passwordMinLengthError' }, 400);
    console.error('[auth] Seed reset password update failed:', errorCode(updateError));
    return json({ error: 'serverError' }, 500);
  }

  // The new password ended the other sessions already; asked for once more, and tried again when that fails
  let { error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' });
  if (othersError) ({ error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' }));
  if (othersError) console.error('[auth] Ending the other sessions after a seed reset failed:', errorCode(othersError));
  closeStreamsOf(userId);
  await service.from('password_seed_challenges').update({ used_at: new Date().toISOString() }).eq('id', challengeId);
  if (userData.user) await noteSignIn(context, userData.user);
  return json({ success: true, userId });
};

async function verifyTotp(supabase: App.Locals['supabase'], factorId: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  return !error;
}

/** Same effect as at the login: the code is used up and MFA is reset */
async function redeemMfaRecoveryCode(service: NonNullable<ReturnType<typeof createSupabaseServiceClient>>, userId: string, code: string): Promise<boolean> {
  const { data: match } = await service
    .from('user_recovery_codes')
    .update({ is_used: true, used_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('code_hash', await hashRecoveryCode(code))
    .eq('is_used', false)
    .select('id')
    .maybeSingle();
  if (!match) return false;
  const { data: factorData } = await service.auth.admin.mfa.listFactors({ userId });
  for (const factor of factorData?.factors ?? []) {
    await service.auth.admin.mfa.deleteFactor({ id: factor.id, userId }).catch(() => undefined);
  }
  await service.from('profiles').update({ mfa_enabled: false, updated_at: new Date().toISOString() }).eq('id', userId);
  await service.auth.admin.updateUserById(userId, { user_metadata: { ...(await currentMetadata(service, userId)), mfa_enabled: false } });
  return true;
}

async function currentMetadata(service: NonNullable<ReturnType<typeof createSupabaseServiceClient>>, userId: string) {
  const { data } = await service.auth.admin.getUserById(userId);
  return data.user?.user_metadata ?? {};
}
