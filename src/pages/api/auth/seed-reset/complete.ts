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
import type { AuthError } from '@supabase/supabase-js';
import { noteEvent } from '../../../../lib/auth/accountEvents';
import { json, readJsonOrNull } from '../../../../lib/http';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { base64ToBytes } from '../../../../lib/crypto/encoding';
import { digestsEqual, SEED_CHALLENGE_MAX_ATTEMPTS, sha256Hex } from '../../../../lib/auth/seedReset';
import { noteUsed, wasUsed } from '../../../../lib/auth/passwordHistory';
import { aboutUser, newPasswordError } from '../../../../lib/auth/passwordReset';
import { claimRecoveryCode, removeFactors } from '../../../../lib/mfa/recoveryServer';
import { confirmSession } from '../../../../lib/auth/confirmedSessions';
import { forgetStay } from '../../../../lib/auth/staySignedIn';
import { forgetTrust } from '../../../../lib/auth/trustedDevices';
import { noteSignIn } from '../../../../lib/auth/devices';
import { takeGuess, visitorOf } from '../../../../lib/auth/guessLimit';
import { isUnclear } from '../../../../lib/auth/sessionEnd';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { errorCode } from '../../../../lib/api/errors';
import { closeStreamsOf } from '../../../../lib/realtime/openStreams';
import { objectWith, UUID } from '../../../../lib/validate';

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
  if (typeof password !== 'string' || typeof confirmPassword !== 'string' || !password) return json({ error: 'missingFields' }, 400);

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
  if (isUnclear(userError)) return tryLater('account', userError);
  const account = userData.user;
  if (!account?.email) return json({ error: 'seedResetFailed' }, 403);
  const { email } = account;
  const invalid = await newPasswordError(password, confirmPassword, aboutUser(account));
  if (invalid) return json({ error: invalid }, 400);
  const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError || !link.properties?.hashed_token) return tryLater('sign-in link', linkError);
  // As with the link of a mail: nobody was asked whether to stay
  forgetStay(context);
  const { error: verifyError } = await locals.supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (isUnclear(verifyError)) return tryLater('sign-in', verifyError);
  if (verifyError) {
    // Banned accounts end here
    console.error('[auth] Seed reset sign-in failed:', errorCode(verifyError));
    return json({ error: 'seedResetFailed' }, 403);
  }

  /** Ends the session that was opened for the check */
  const stop = async (response: Response): Promise<Response> => {
    await locals.supabase.auth.signOut({ scope: 'local' });
    return response;
  };
  /** The password is set; `complete` is false while the second factor still has to be confirmed */
  const finish = async (complete: boolean): Promise<Response> => {
    await noteUsed(service, userId, password);
    await forgetTrust(userId);
    // The seed opens what a mailbox does, so it stands in for the mailed code. Unnoted, the next page asks for one
    const { data: opened } = await locals.supabase.auth.getSession();
    await confirmSession(service, userId, opened.session?.access_token, 'seed', false);
    closeStreamsOf(userId);
    // An open challenge ends by itself after a few minutes
    const { error } = await service.from('password_seed_challenges').update({ used_at: new Date().toISOString() }).eq('id', challengeId);
    if (error) console.error('[auth] Closing the seed reset challenge failed:', errorCode(error));
    if (complete) await noteSignIn(context, account);
    return json({ success: true, userId });
  };

  /** One of the last five passwords is not taken again; said only once the second factor was shown */
  const refuseUsed = async (): Promise<Response | null> => {
    const used = await wasUsed(service, userId, password);
    if (used === undefined) return tryLater('earlier passwords', null);
    return used ? json({ error: 'passwordUsed' }, 400) : null;
  };
  const visitor = await visitorOf(context, userId);

  // As at the sign-in, a recovery code takes the second factor off. The
  // password is set before that, by the server, because the account itself
  // may not while the factor is there. That ends every session, so a new one follows.
  if (totp && (code.includes('-') || code.length >= 8)) {
    const guess = takeGuess('code', userId, visitor);
    if (guess.refused) return stop(tooManyCodes(guess.refused));
    const claim = await claimRecoveryCode(service, userId, code);
    if (claim.state === 'claimed') guess.right();
    if (claim.state === 'unanswered') guess.unchecked();
    if (claim.state !== 'claimed') return stop(claim.state === 'refused' ? json({ error: 'mfaInvalid' }, 403) : json({ error: 'tryLater' }, 503));
    const refusal = await refuseUsed();
    if (refusal) {
      await claim.giveBack();
      return stop(refusal);
    }
    const { error: setError } = await service.auth.admin.updateUserById(userId, { password });
    if (setError) {
      await claim.giveBack();
      return stop(passwordRefused(setError));
    }
    await noteEvent(context, userId, 'passwordChanged');
    void sendSecurityMail(account, 'passwordChanged', { origin: context.url.origin });
    const removed = await removeFactors(service, userId);
    if (removed) await noteEvent(context, userId, 'recoveryCodeUsed');
    if (removed) void sendSecurityMail(account, 'mfaRecovered', { origin: context.url.origin });
    // The new password counts all the same; the sign-in then asks for the factor, and the code still works there
    else await claim.giveBack();
    const { error: signInError } = await locals.supabase.auth.signInWithPassword({ email, password });
    if (signInError) console.error('[auth] Signing in after a seed reset failed:', errorCode(signInError));
    return finish(removed);
  }
  if (totp) {
    const guess = takeGuess('code', userId, visitor);
    if (guess.refused) return stop(tooManyCodes(guess.refused));
    const checked = await verifyTotp(locals.supabase, totp.id, code);
    if (checked === 'passed') guess.right();
    if (checked === 'unanswered') guess.unchecked();
    if (checked !== 'passed') return stop(checked === 'refused' ? json({ error: 'mfaInvalid' }, 403) : json({ error: 'tryLater' }, 503));
  }

  const refusal = await refuseUsed();
  if (refusal) return stop(refusal);
  const { error: updateError } = await locals.supabase.auth.updateUser({ password });
  if (updateError) return stop(passwordRefused(updateError));

  // The new password ended the other sessions already; asked for once more, and tried again when that fails
  let { error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' });
  if (othersError) ({ error: othersError } = await locals.supabase.auth.signOut({ scope: 'others' }));
  if (othersError) console.error('[auth] Ending the other sessions after a seed reset failed:', errorCode(othersError));
  await noteEvent(context, userId, 'passwordChanged');
  return finish(true);
};

const tooManyCodes = (whom: 'here' | 'account'): Response => json({ error: whom === 'here' ? 'tooManyCodes' : 'tooManyCodesAccount' }, 429);

/** Why the new password was not taken */
function passwordRefused(error: AuthError): Response {
  if (error.code === 'same_password') return json({ error: 'samePassword' }, 400);
  if (error.code === 'weak_password') return json({ error: 'passwordRules' }, 400);
  return tryLater('password update', error);
}

async function verifyTotp(supabase: App.Locals['supabase'], factorId: string, code: string): Promise<Checked> {
  if (!/^\d{6}$/.test(code)) return 'refused';
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!isUnclear(error)) return error ? 'refused' : 'passed';
  console.error('[auth] Seed reset, code check failed:', errorCode(error));
  return 'unanswered';
}
