/**
 * Step 2 of the login password reset with the recovery seed: checks the
 * returned secret, then the second factor if the account uses one, signs the
 * user in, sets the new login password and ends all other sessions. The
 * vault is not touched. Every answer is needed: when one is missing, the
 * route stops there and asks to try again later (`tryLater`).
 *
 * POST /api/auth/seed-reset/complete { challengeId, proof, password, confirmPassword, mfaCode? }
 */
import type { APIRoute } from 'astro';
import type { User } from '@supabase/supabase-js';
import { json, readJsonOrNull } from '../../../../lib/http';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { base64ToBytes } from '../../../../lib/crypto/encoding';
import { digestsEqual, SEED_CHALLENGE_MAX_ATTEMPTS, sha256Hex } from '../../../../lib/auth/seedReset';
import { validateNewPassword } from '../../../../lib/auth/passwordReset';
import { hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { noteSignIn } from '../../../../lib/auth/devices';
import { isOutage } from '../../../../lib/auth/outage';
import { updateProfileAsServer } from '../../../../lib/auth/profileFlags';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { errorCode } from '../../../../lib/api/errors';
import { closeStreamsOf } from '../../../../lib/realtime/openStreams';
import { objectWith, UUID } from '../../../../lib/validate';

type ServiceClient = NonNullable<ReturnType<typeof createSupabaseServiceClient>>;
type Checked = 'passed' | 'refused' | 'unanswered';

/** Logs what got no answer and asks to try again later */
function tryLater(what: string, error: unknown): Response {
  console.error(`[auth] Seed reset, ${what} failed:`, errorCode(error));
  return json({ error: 'tryLater' }, 503);
}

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
  if (!service) return tryLater('service client', null);

  const { data: claimed, error: claimError } = await service
    .rpc('claim_password_seed_challenge', { p_id: challengeId, p_max_attempts: SEED_CHALLENGE_MAX_ATTEMPTS })
    .maybeSingle();
  if (claimError) return tryLater('challenge', claimError);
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
  const { data: factorData, error: factorError } = await service.auth.admin.mfa.listFactors({ userId });
  if (factorError) return tryLater('second factor list', factorError);
  const totp = factorData.factors.find((factor) => factor.status === 'verified' && factor.factor_type === 'totp');
  const code = typeof mfaCode === 'string' ? mfaCode.trim() : '';
  if (totp && !code) return json({ error: 'mfaRequired' }, 401);

  const { data: userData, error: userError } = await service.auth.admin.getUserById(userId);
  if (isOutage(userError)) return tryLater('account', userError);
  const account = userData.user;
  if (!account?.email) return json({ error: 'seedResetFailed' }, 403);
  const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: 'magiclink', email: account.email });
  if (linkError || !link.properties?.hashed_token) return tryLater('sign-in link', linkError);
  const { error: verifyError } = await locals.supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (isOutage(verifyError)) return tryLater('sign-in', verifyError);
  if (verifyError) {
    // Banned accounts end here
    console.error('[auth] Seed reset sign-in failed:', errorCode(verifyError));
    return json({ error: 'seedResetFailed' }, 403);
  }

  const withRecoveryCode = /-/.test(code) || code.length >= 8;
  if (totp) {
    const checked = withRecoveryCode ? await redeemMfaRecoveryCode(service, account, factorData.factors, code) : await verifyTotp(locals.supabase, totp.id, code);
    if (checked !== 'passed') {
      await locals.supabase.auth.signOut({ scope: 'local' });
      return checked === 'refused' ? json({ error: 'mfaInvalid' }, 403) : json({ error: 'tryLater' }, 503);
    }
    if (withRecoveryCode) void sendSecurityMail(account, 'mfaRecovered', { origin: context.url.origin });
  }

  const { error: updateError } = await locals.supabase.auth.updateUser({ password: password as string });
  if (updateError) {
    await locals.supabase.auth.signOut({ scope: 'local' });
    if (updateError.code === 'same_password') return json({ error: 'samePassword' }, 400);
    if (updateError.code === 'weak_password') return json({ error: 'passwordMinLengthError' }, 400);
    return tryLater('password update', updateError);
  }

  // The new password ended the other sessions already; asked for once more, and tried again when that fails
  let { error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' });
  if (othersError) ({ error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' }));
  if (othersError) console.error('[auth] Ending the other sessions after a seed reset failed:', errorCode(othersError));
  closeStreamsOf(userId);
  // The password is set; an open challenge ends by itself after a few minutes
  const { error: usedError } = await service.from('password_seed_challenges').update({ used_at: new Date().toISOString() }).eq('id', challengeId);
  if (usedError) console.error('[auth] Closing the seed reset challenge failed:', errorCode(usedError));
  await noteSignIn(context, account);
  return json({ success: true, userId });
};

async function verifyTotp(supabase: App.Locals['supabase'], factorId: string, code: string): Promise<Checked> {
  if (!/^\d{6}$/.test(code)) return 'refused';
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!isOutage(error)) return error ? 'refused' : 'passed';
  console.error('[auth] Seed reset, code check failed:', errorCode(error));
  return 'unanswered';
}

/**
 * Same effect as at the login: the code is used up and MFA is reset. When the
 * reset can't be finished, the code counts as unused again, so that the next
 * try can take it.
 */
async function redeemMfaRecoveryCode(service: ServiceClient, account: User, factors: readonly { id: string; status: string }[], code: string): Promise<Checked> {
  const userId = account.id;
  const { data: match, error: codeError } = await service
    .from('user_recovery_codes')
    .update({ is_used: true, used_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('code_hash', await hashRecoveryCode(code))
    .eq('is_used', false)
    .select('id')
    .maybeSingle();
  if (codeError) {
    console.error('[auth] Seed reset, recovery code failed:', errorCode(codeError));
    return 'unanswered';
  }
  if (!match) return 'refused';

  const giveBack = async (): Promise<Checked> => {
    await updateProfileAsServer(service, userId, { mfa_enabled: true });
    const { error } = await service.from('user_recovery_codes').update({ is_used: false, used_at: null }).eq('id', match.id);
    if (error) console.error('[auth] Giving the recovery code back failed:', errorCode(error));
    return 'unanswered';
  };
  if (!(await updateProfileAsServer(service, userId, { mfa_enabled: false }))) return giveBack();
  // The verified factor goes last: until then the account stays behind it
  for (const factor of [...factors].sort((a, b) => Number(a.status === 'verified') - Number(b.status === 'verified'))) {
    const { error } = await service.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
    // One that is gone already is as good as removed
    if (error && error.status !== 404) {
      console.error('[auth] Seed reset, removing a factor failed:', errorCode(error));
      return giveBack();
    }
  }
  // Only shown in the settings; the gate asks the factors themselves
  const { error: metadataError } = await service.auth.admin.updateUserById(userId, { user_metadata: { ...account.user_metadata, mfa_enabled: false } });
  if (metadataError) console.error('[auth] Saving the account metadata failed:', errorCode(metadataError));
  return 'passed';
}
