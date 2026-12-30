/**
 * POST /api/auth/mfa/verify: confirms a new TOTP factor and stores the digests
 * of fresh recovery codes.
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../../lib/auth/accountEvents';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { confirmSession } from '../../../../lib/auth/confirmedSessions';
import { forgetTrust } from '../../../../lib/auth/trustedDevices';
import { updateProfileAsServer } from '../../../../lib/auth/profileFlags';
import { generateRecoveryCodes, hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { wantsToStay } from '../../../../lib/auth/staySignedIn';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { readTextFields } from '../../../../lib/http';
import { isUuid } from '../../../../lib/validate';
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

  try {
    const body = await readTextFields(context.request, ['factorId', 'code'], 64);
    const factorId = body?.factorId ?? '';
    const code = body?.code ?? '';

    if (!isUuid(factorId) || !code) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.mfa.factorRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const trimmedCode = code.trim();

    // 1. Verify TOTP code with Supabase Auth MFA
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: trimmedCode,
    });

    if (verifyError) {
      console.error('[MFA Verify API] Challenge & Verify error:', errorCode(verifyError));
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.mfa.codeInvalid'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. Generate 8 Emergency Recovery Codes
    const recoveryCodes = generateRecoveryCodes(8);
    const hashedCodes = await Promise.all(
      recoveryCodes.map(async (c) => ({
        user_id: currentUser.id,
        code_hash: await hashRecoveryCode(c),
        is_used: false,
      }))
    );

    const serviceClient = createSupabaseServiceClient();
    const dbClient = serviceClient || supabase;

    // Every later step must succeed, or the factor is taken back: recovery codes
    // that were not stored must never be shown, and the account stays as it was.
    const enrollFailed = async (what: string, error: unknown) => {
      logApiError('mfa', what, error);
      await dbClient.from('user_recovery_codes').delete().eq('user_id', currentUser.id);
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
      if (unenrollError) logApiError('mfa', 'Taking the factor back failed', unenrollError);
      return apiError(context.locals.locale, 'api.mfa.enrollFailed', 500);
    };

    // Replace the earlier codes
    const { error: deleteCodesError } = await dbClient.from('user_recovery_codes').delete().eq('user_id', currentUser.id);
    if (deleteCodesError) return enrollFailed('Removing old recovery codes failed', deleteCodesError);

    const { error: insertCodesError } = await dbClient.from('user_recovery_codes').insert(hashedCodes);
    if (insertCodesError) return enrollFailed('Storing recovery codes failed', insertCodesError);

    // Devices remembered with mail codes have not shown the app
    if (!(await forgetTrust(currentUser.id))) return enrollFailed('Forgetting the remembered devices failed', null);

    // 3. Mark mfa_enabled = true in profiles and user metadata
    if (!(await updateProfileAsServer(serviceClient, currentUser.id, { mfa_enabled: true }))) {
      return enrollFailed('Marking the profile failed', null);
    }

    // Still confirmed when the app is taken off again
    const { data: opened } = await supabase.auth.getSession();
    await confirmSession(serviceClient, currentUser.id, opened.session?.access_token, 'app', wantsToStay(context));

    const { error: metadataError } = await supabase.auth.updateUser({ data: { mfa_enabled: true } });
    if (metadataError) logApiError('mfa', 'Saving the account metadata failed', metadataError);
    await noteEvent(context, currentUser.id, 'appOn');
    void sendSecurityMail(currentUser, 'mfaOn', { origin: context.url.origin });

    return new Response(
      JSON.stringify({
        success: true,
        message: context.locals.t('api.mfa.enabled'),
        recoveryCodes,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[MFA Verify API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
