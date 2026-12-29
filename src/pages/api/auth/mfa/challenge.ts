/**
 * POST /api/auth/mfa/challenge: raises the session to aal2 with a TOTP code or
 * a one-time recovery code.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { isUnclear } from '../../../../lib/auth/sessionEnd';
import { claimRecoveryCode, removeFactors } from '../../../../lib/mfa/recoveryServer';
import { noteSignIn } from '../../../../lib/auth/devices';
import { takeGuess, visitorOf } from '../../../../lib/auth/guessLimit';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { readTextFields, safeRedirectPath } from '../../../../lib/http';
import { apiError, errorCode } from '../../../../lib/api/errors';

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
        error: context.locals.t('auth.errors.sessionExpired'),
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await readTextFields(context.request, ['code', 'type', 'redirect'], 2048);
    const code = body?.code ?? '';
    const type = body?.type || 'totp';
    const redirectTarget = safeRedirectPath(body?.redirect || null);

    if (!code || code.length > 64 || (type !== 'totp' && type !== 'recovery')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.mfa.codeRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const trimmedCode = code.trim();

    // Determine whether code is a Recovery Code (contains '-' or 8+ chars) or TOTP (6 digits)
    const isRecoveryCode = type === 'recovery' || trimmedCode.includes('-') || trimmedCode.length >= 8;

    const visitor = await visitorOf(context, currentUser.id);
    const tooMany = (whom: 'here' | 'account') => apiError(context.locals.locale, whom === 'here' ? 'auth.errors.tooManyCodes' : 'auth.errors.tooManyCodesAccount', 429);

    if (isRecoveryCode) {
      // 1. Verify Emergency Recovery Code
      const serviceClient = createSupabaseServiceClient();
      if (!serviceClient) return apiError(context.locals.locale, 'api.serverError', 503);
      const guess = takeGuess('code', currentUser.id, visitor);
      if (guess.refused) return tooMany(guess.refused);
      const claim = await claimRecoveryCode(serviceClient, currentUser.id, trimmedCode);
      if (claim.state === 'claimed') guess.right();
      if (claim.state === 'unanswered') guess.unchecked();
      if (claim.state === 'unanswered') return apiError(context.locals.locale, 'api.serverError', 503);
      if (claim.state === 'refused') return apiError(context.locals.locale, 'api.mfa.recoveryInvalid', 400);
      // The device is lost: the factor goes, so the member can enter and set it up again. When it stays, so does the code.
      if (!(await removeFactors(serviceClient, currentUser.id))) {
        await claim.giveBack();
        return apiError(context.locals.locale, 'api.serverError', 503);
      }
      void sendSecurityMail(currentUser, 'mfaRecovered', { origin: context.url.origin });
      await noteSignIn(context, currentUser);

      return new Response(
        JSON.stringify({
          success: true,
          redirect: redirectTarget,
          message: context.locals.t('api.mfa.recoveryUsed'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    } else {
      // 2. Verify Standard TOTP Code
      const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
      if (factorsError) return apiError(context.locals.locale, 'api.serverError', 503);
      if (!factorsData.totp.length) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.mfa.noFactor'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const verifiedFactor = factorsData.totp.find((f) => f.status === 'verified') || factorsData.totp[0];

      const guess = takeGuess('code', currentUser.id, visitor);
      if (guess.refused) return tooMany(guess.refused);
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: verifiedFactor.id,
        code: trimmedCode,
      });

      if (!verifyError) guess.right();
      else if (isUnclear(verifyError)) guess.unchecked();
      if (isUnclear(verifyError)) return apiError(context.locals.locale, 'api.serverError', 503);
      if (verifyError) {
        console.error('[MFA Challenge API] TOTP verification failed:', errorCode(verifyError));
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.mfa.codeInvalid'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      await noteSignIn(context, currentUser);

      return new Response(
        JSON.stringify({
          success: true,
          redirect: redirectTarget,
          message: context.locals.t('api.mfa.verified'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
  } catch (err) {
    console.error('[MFA Challenge API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
