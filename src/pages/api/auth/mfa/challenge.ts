/**
 * POST /api/auth/mfa/challenge: raises the session to aal2 with a TOTP code or
 * a one-time recovery code.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { updateProfileAsServer } from '../../../../lib/auth/profileFlags';
import { hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { noteSignIn } from '../../../../lib/auth/devices';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { readTextFields, safeRedirectPath } from '../../../../lib/http';
import { apiError, errorCode, exceptionResponse, logApiError } from '../../../../lib/api/errors';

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

    if (isRecoveryCode) {
      // 1. Verify Emergency Recovery Code
      const codeHash = await hashRecoveryCode(trimmedCode);
      const serviceClient = createSupabaseServiceClient();
      const dbClient = serviceClient || supabase;

      const { data: matchedCode, error: queryError } = await dbClient
        .from('user_recovery_codes')
        .select('id, is_used')
        .eq('user_id', currentUser.id)
        .eq('code_hash', codeHash)
        .eq('is_used', false)
        .maybeSingle();

      if (queryError || !matchedCode) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.mfa.recoveryInvalid'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Mark the code as used; only an update that still finds it unused counts,
      // so the same code can't be used twice (also not by two requests at once)
      const { data: claimed, error: claimError } = await dbClient
        .from('user_recovery_codes')
        .update({ is_used: true, used_at: new Date().toISOString() })
        .eq('id', matchedCode.id)
        .eq('is_used', false)
        .select('id');
      if (claimError || !claimed?.length) {
        if (claimError) logApiError('mfa', 'Marking the recovery code failed', claimError);
        return apiError(context.locals.locale, 'api.mfa.recoveryInvalid', 400);
      }

      // The device is lost: remove the factors and turn the flag off so the user can enter and set it up again.
      // A failure leaves the account locked behind the factor, so it is answered as an error.
      if (!serviceClient) return apiError(context.locals.locale, 'api.serverError', 503);
      const { data: adminFactors, error: listError } = await serviceClient.auth.admin.mfa.listFactors({ userId: currentUser.id });
      if (listError) return exceptionResponse(listError, context.locals.locale, 'mfa');
      for (const factor of adminFactors?.factors ?? []) {
        const { error: deleteError } = await serviceClient.auth.admin.mfa.deleteFactor({ id: factor.id, userId: currentUser.id });
        if (deleteError) return exceptionResponse(deleteError, context.locals.locale, 'mfa');
      }

      if (!(await updateProfileAsServer(serviceClient, currentUser.id, { mfa_enabled: false }))) {
        return apiError(context.locals.locale, 'api.serverError', 500);
      }
      const { error: metadataError } = await supabase.auth.updateUser({ data: { mfa_enabled: false } });
      if (metadataError) logApiError('mfa', 'Saving the account metadata failed', metadataError);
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
      if (factorsError || !factorsData?.totp?.length) {
        return new Response(
          JSON.stringify({
            success: false,
            error: context.locals.t('api.mfa.noFactor'),
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const verifiedFactor = factorsData.totp.find((f) => f.status === 'verified') || factorsData.totp[0];

      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: verifiedFactor.id,
        code: trimmedCode,
      });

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
