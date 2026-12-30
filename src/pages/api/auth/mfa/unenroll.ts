/**
 * Turns two-factor authentication off (audit fix WP-02, finding F-A3-1).
 * Needs an aal2 session, a code of the app from the last ten minutes and the
 * current password; the password alone never
 * removes a factor. Refused while the platform enforces MFA. A lost device is
 * handled by the recovery code path in mfa/challenge.ts.
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../../lib/auth/accountEvents';
import { createSupabaseAnonClient, createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { refuseWithoutFreshCode } from '../../../../lib/auth/signInAttempt';
import { forgetTrust } from '../../../../lib/auth/trustedDevices';
import { updateProfileAsServer } from '../../../../lib/auth/profileFlags';
import { hasMfaFactor, readSessionAssurance } from '../../../../lib/auth/mfaGate';
import { IN_SETTINGS, takeGuess } from '../../../../lib/auth/guessLimit';
import { isUnclear } from '../../../../lib/auth/sessionEnd';
import { getSystemSettings } from '../../../../lib/settings';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { json, readJsonBody } from '../../../../lib/http';
import { translate } from '../../../../i18n';

const MAX_BODY_BYTES = 2_000;

export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale ?? 'en';
  const fail = (key: string, status: number) => json({ success: false, code: key, error: translate(locale, `auth.guard.${key}`) }, status);
  const supabase = createSupabaseServerClient(context);

  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !currentUser) return fail('unauthenticated', 401);

  const service = createSupabaseServiceClient();
  const anon = createSupabaseAnonClient();
  if (!service || !anon) return fail('unavailable', 503);

  const assurance = await readSessionAssurance(supabase, currentUser);
  if (!assurance) return fail('unavailable', 503);
  // Asked twice: the confirmed account and the full list of what is deleted below
  const { data: factorList, error: listError } = await service.auth.admin.mfa.listFactors({ userId: currentUser.id });
  if (listError) {
    console.error('[auth] Listing MFA factors failed:', listError.status ?? 'unknown');
    return fail('unavailable', 503);
  }
  const { factors } = factorList;
  const active = hasMfaFactor(assurance) || factors.some((factor) => factor.status === 'verified');
  if (active && assurance.current !== 'aal2') return fail('mfaRequired', 401);

  const settings = await getSystemSettings(service);
  if (settings.mfa_enforced_globally) return fail('mfaEnforced', 403);

  const refusal = factors.some((factor) => factor.status === 'verified') ? await refuseWithoutFreshCode(context, 'app') : null;
  if (refusal) return refusal;

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  const value = body.ok ? body.value : null;
  const password = typeof value === 'object' && value !== null && 'password' in value ? value.password : null;
  if (typeof password !== 'string' || !password || !currentUser.email) return fail('passwordRequired', 400);

  // Checked with a separate client so the request's own session stays as it is
  const guess = takeGuess('password', currentUser.id, IN_SETTINGS);
  if (guess.refused) return fail('tooManyPasswords', 429);
  const { error: passwordError } = await anon.auth.signInWithPassword({ email: currentUser.email, password });
  if (!passwordError) guess.right();
  else if (isUnclear(passwordError)) guess.unchecked();
  if (passwordError) return fail('passwordInvalid', 403);

  for (const factor of factors) {
    const { error } = await service.auth.admin.mfa.deleteFactor({ id: factor.id, userId: currentUser.id });
    if (error) {
      console.error('[auth] Deleting an MFA factor failed:', error.status ?? 'unknown');
      return fail('disableFailed', 500);
    }
  }

  // Every step can be repeated, so a failure answers with an error and the user tries again
  const { error: codesError } = await service.from('user_recovery_codes').delete().eq('user_id', currentUser.id);
  if (codesError) {
    console.error('[auth] Deleting recovery codes failed:', codesError.code);
    return fail('disableFailed', 500);
  }
  if (!(await updateProfileAsServer(service, currentUser.id, { mfa_enabled: false }))) return fail('disableFailed', 500);
  await forgetTrust(currentUser.id);
  // This session stays confirmed by the code of the app it has just shown
  const { error: metadataError } = await supabase.auth.updateUser({ data: { mfa_enabled: false } });
  if (metadataError) console.error('[auth] Saving the account metadata failed:', metadataError.status ?? 'unknown');

  await noteEvent(context, currentUser.id, 'appOff');
  void sendSecurityMail(currentUser, 'mfaOff', { origin: context.url.origin });
  return json({ success: true });
};
