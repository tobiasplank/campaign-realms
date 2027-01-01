/**
 * POST /api/user/password: changes the password after checking the current one
 * on the anon client, keeping the session and its aal2 ([SEC-3]). When a
 * check gets no answer, nothing is changed and the member is asked to try
 * again later. A remembered device is not enough: the member shows the app's
 * code, or one we send by mail unless this session had one in the last ten
 * minutes. While the mails are paused there is only the way over the recovery seed.
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { sendSecurityMail } from '../../../lib/mail/security';
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  createSupabaseAnonClient,
} from '../../../lib/supabase';
import { IN_SETTINGS, takeGuess } from '../../../lib/auth/guessLimit';
import { readSessionAssurance } from '../../../lib/auth/mfaGate';
import { secondFactorOf, showAppCode, showMailCode, type Shown } from '../../../lib/auth/settingsCode';
import { noteFirst, noteUsed, wasUsed } from '../../../lib/auth/passwordHistory';
import { aboutUser, newPasswordError } from '../../../lib/auth/passwordReset';
import { forgetTrust } from '../../../lib/auth/trustedDevices';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { readProfileFlags, updateProfileAsServer } from '../../../lib/auth/profileFlags';
import { apiError, errorCode, logApiError } from '../../../lib/api/errors';
import { json, readTextFields } from '../../../lib/http';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  // Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser || !currentUser.email) {
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.unauthenticated'),
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await readTextFields(context.request, ['currentPassword', 'newPassword', 'confirmNewPassword', 'totpCode']);
    if (!body) return apiError(context.locals.locale, 'api.invalidRequest', 400);
    const { currentPassword, newPassword, confirmNewPassword, totpCode } = body;

    /** `aboutPassword`: the page says it below the new password */
    const refusePassword = (why: 'passwordRules' | 'passwordUsed') => json({ success: false, aboutPassword: true, wasUsed: why === 'passwordUsed', error: context.locals.t(`auth.errors.${why}`) }, 400);

    if (!currentPassword) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.currentRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!newPassword) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.newRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (await newPasswordError(newPassword, newPassword, aboutUser(currentUser))) return refusePassword('passwordRules');

    if (confirmNewPassword && newPassword !== confirmNewPassword) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.mismatch'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (newPassword === currentPassword) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.sameAsCurrent'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const tryLater = (what: string, error: unknown): Response => {
      logApiError('Password API', what, error);
      return apiError(context.locals.locale, 'api.serverError', 503);
    };

    // Whether the account has a second factor: the flag and the factors themselves
    const serviceClient = createSupabaseServiceClient();
    if (!serviceClient) return tryLater('Service client unavailable', null);
    const flags = await readProfileFlags(serviceClient, currentUser.id);
    if (!flags) return tryLater('Reading the account failed', null);
    const factor = await secondFactorOf('Password API', serviceClient, currentUser.id, flags.mfaEnabled);
    if (!factor) return apiError(context.locals.locale, 'api.serverError', 503);

    const trimmedCode = totpCode.trim();
    if (factor.active && !trimmedCode) {
      return new Response(
        JSON.stringify({
          success: false,
          requiresMfa: true,
          error: context.locals.t('api.password.codeRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify the current password on a client that persists nothing, so the
    // check never touches this session's cookies; without one there is no check.
    const verifyClient = createSupabaseAnonClient();
    if (!verifyClient) return tryLater('Anon client unavailable', null);
    const guess = takeGuess('password', currentUser.id, IN_SETTINGS);
    if (guess.refused) return apiError(context.locals.locale, 'auth.guard.tooManyPasswords', 429);
    const { error: verifyError } = await verifyClient.auth.signInWithPassword({
      email: currentUser.email,
      password: currentPassword,
    });

    if (!verifyError) guess.right();
    else if (isUnclear(verifyError)) guess.unchecked();
    if (isUnclear(verifyError)) return tryLater('Checking the current password failed', verifyError);
    if (verifyError) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.currentInvalid'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Before a code is used up for it
    await noteFirst(serviceClient, currentUser.id, currentPassword);
    const used = await wasUsed(serviceClient, currentUser.id, newPassword);
    if (used === undefined) return tryLater('Reading the earlier passwords failed', null);
    if (used) return refusePassword('passwordUsed');

    // 2. The code of the app or a recovery code, without an app one sent by mail
    let shown: Shown;
    if (factor.active) {
      // On a remembered device the session itself has to rise, or the service refuses the new password; only the app does that
      const assurance = await readSessionAssurance(supabase, currentUser);
      if (!assurance) return tryLater('Reading the session failed', null);
      const raises = assurance.current !== 'aal2';
      shown = await showAppCode('Password API', context, { service: serviceClient, userId: currentUser.id, appId: factor.appId, code: trimmedCode, on: raises ? supabase : verifyClient, raises });
    } else {
      shown = await showMailCode('Password API', context, { service: serviceClient, supabase, user: currentUser, code: trimmedCode, sent: context.locals.t('api.password.codeSent') });
    }
    if (shown.refusal) return shown.refusal;
    const { claim } = shown;

    // 3. Update the password through this session (WP-02): Supabase signs out
    // every other session and keeps this one. The admin API would end this
    // session too.
    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      await claim?.giveBack();
      if (isUnclear(updateError)) return tryLater('Setting the password failed', updateError);
      console.error('[Password API] Auth password update error:', errorCode(updateError));
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.failed'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (claim) await noteEvent(context, currentUser.id, 'recoveryCodeUsed');
    await noteEvent(context, currentUser.id, 'passwordChanged');
    if (claim) void sendSecurityMail(currentUser, 'recoveryCodeUsed', { origin: context.url.origin });
    await noteUsed(serviceClient, currentUser.id, newPassword);
    await forgetTrust(currentUser.id);
    closeStreamsOf(currentUser.id);

    // 4. Update profiles table with last_password_change timestamp
    // The password itself is already changed; a missing timestamp only affects the display
    if (!(await updateProfileAsServer(serviceClient, currentUser.id, { last_password_change: new Date().toISOString() }))) {
      console.error('[Password API] Recording the change date failed');
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: context.locals.t('api.password.updated'),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Password API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
