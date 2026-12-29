/**
 * POST /api/auth/mfa/enroll: starts enrolling a TOTP factor (QR code and
 * secret for the authenticator app).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { hasMfaFactor, readSessionAssurance } from '../../../../lib/auth/mfaGate';
import { askForCode, needsMailCode, PROBLEM_STATUS } from '../../../../lib/auth/signInAttempt';
import { forgetTrust } from '../../../../lib/auth/trustedDevices';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { json } from '../../../../lib/http';
import { apiError, errorCode, logApiError } from '../../../../lib/api/errors';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.unauthenticated'),
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Replacing a verified factor needs an aal2 session; the password alone never does (WP-02).
  // Asked twice, because the old factors are deleted below: the confirmed account and the full list.
  const serviceClient = createSupabaseServiceClient();
  const assurance = await readSessionAssurance(supabase, currentUser);
  if (!serviceClient || !assurance) return apiError(context.locals.locale, 'api.serverError', 503);
  const { data: factorList, error: listError } = await serviceClient.auth.admin.mfa.listFactors({ userId: currentUser.id });
  if (listError) {
    logApiError('MFA Enroll API', 'Listing the factors failed', listError);
    return apiError(context.locals.locale, 'api.serverError', 503);
  }
  const { factors } = factorList;
  const replaces = factors.some((factor) => factor.status === 'verified');
  if ((replaces || hasMfaFactor(assurance)) && assurance.current !== 'aal2') {
    return json({ success: false, code: 'mfaRequired', error: context.locals.t('auth.guard.mfaRequired') }, 401);
  }

  // An app shuts everybody else out, so a session that never showed a code itself asks for one first; the page goes to it
  if (assurance.current !== 'aal2') {
    const { data: stored } = await supabase.auth.getSession();
    const needsCode = await needsMailCode(currentUser.id, stored.session?.access_token);
    if (needsCode === undefined || !stored.session) return apiError(context.locals.locale, 'api.serverError', 503);
    if (needsCode) {
      const problem = await askForCode(context, currentUser, stored.session, 'mail', { confirms: true });
      if (problem) return apiError(context.locals.locale, `auth.errors.${problem}`, PROBLEM_STATUS[problem]);
      return json({ success: false, code: 'mfaRequired', error: context.locals.t('auth.guard.mfaRequired') }, 401);
    }
  }

  try {
    const friendlyName =
      currentUser.user_metadata?.displayName ||
      currentUser.user_metadata?.username ||
      currentUser.email ||
      'Campaign Realms Adventurer';

    // 1. Remove what is there before a fresh enrollment
    let failed = false;
    for (const factor of factors) {
      const { error } = await serviceClient.auth.admin.mfa.deleteFactor({ id: factor.id, userId: currentUser.id });
      if (!error) continue;
      failed = true;
      logApiError('MFA Enroll API', 'Removing an old factor failed', error);
    }
    // Only the answer may be missing, so the list decides; while the old app counts, there is no new one
    if (replaces && failed) {
      const { data: left, error } = await serviceClient.auth.admin.mfa.listFactors({ userId: currentUser.id });
      if (error || left.factors.some((factor) => factor.status === 'verified')) return apiError(context.locals.locale, 'api.serverError', 503);
    }
    if (replaces) await forgetTrust(currentUser.id);
    if (replaces) void sendSecurityMail(currentUser, 'mfaReplaced', { origin: context.url.origin });

    // 2. Enroll a new TOTP factor
    const { data: enrollData, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      issuer: 'Campaign Realms',
      friendlyName,
    });

    if (enrollError || !enrollData) {
      console.error('[MFA Enroll API] Error:', errorCode(enrollError));
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.mfa.enrollFailed'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        factorId: enrollData.id,
        qrCode: enrollData.totp.qr_code,
        secret: enrollData.totp.secret,
        uri: enrollData.totp.uri,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[MFA Enroll API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
