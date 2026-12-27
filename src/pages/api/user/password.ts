/**
 * POST /api/user/password: changes the password after checking the current one
 * on the anon client, keeping the session and its aal2 ([SEC-3]).
 */
import type { APIRoute } from 'astro';
import { sendSecurityMail } from '../../../lib/mail/security';
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  createSupabaseAnonClient,
} from '../../../lib/supabase';
import { hashRecoveryCode } from '../../../lib/mfa/recoveryCodes';
import { readProfileFlags, updateProfileAsServer } from '../../../lib/auth/profileFlags';
import { apiError, errorCode, logApiError } from '../../../lib/api/errors';
import { readTextFields } from '../../../lib/http';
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

    // NIST SP 800-63B: Minimum 12 characters
    if (newPassword.length < 12) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.tooShort', { min: 12 }),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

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

    const serviceClient = createSupabaseServiceClient();
    const dbClient = serviceClient || supabase;

    // Check if MFA is active on the account
    const flags = await readProfileFlags(serviceClient, currentUser.id);

    let isMfaActive = flags?.mfaEnabled ?? false;

    // Also inspect active factors
    let activeFactors: { id: string }[] = [];
    if (serviceClient) {
      const { data: factorsData } = await serviceClient.auth.admin.mfa.listFactors({
        userId: currentUser.id,
      });
      activeFactors = (factorsData?.factors ?? []).filter((factor) => factor.status === 'verified');
    } else {
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      activeFactors = (factorsData?.totp ?? []).filter((factor) => factor.status === 'verified');
    }
    if (activeFactors.length > 0) isMfaActive = true;

    const trimmedCode = totpCode.trim();
    if (isMfaActive && !trimmedCode) {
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
    if (!verifyClient) {
      console.error('[Password API] Anon client unavailable');
      return apiError(context.locals.locale, 'api.serverError', 500);
    }
    const { error: verifyError } = await verifyClient.auth.signInWithPassword({
      email: currentUser.email,
      password: currentPassword,
    });

    if (verifyError) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.currentInvalid'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 2. If MFA is enabled, verify the TOTP code or recovery code
    if (isMfaActive) {
      const isRecoveryCode = trimmedCode.includes('-') || trimmedCode.length >= 8;

      if (isRecoveryCode) {
        // Claimed atomically: only an unused code turns into a used one.
        const codeHash = await hashRecoveryCode(trimmedCode);
        const { data: claimed, error: claimError } = await dbClient
          .from('user_recovery_codes')
          .update({ is_used: true, used_at: new Date().toISOString() })
          .eq('user_id', currentUser.id)
          .eq('code_hash', codeHash)
          .eq('is_used', false)
          .select('id');

        if (claimError) logApiError('Password API', 'Recovery code claim', claimError);
        if (claimError || !claimed || claimed.length === 0) {
          return new Response(
            JSON.stringify({
              success: false,
              requiresMfa: true,
              error: context.locals.t('api.mfa.recoveryInvalid'),
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        void sendSecurityMail(currentUser, 'recoveryCodeUsed', { origin: context.url.origin });
      } else {
        const { data: factors } = await verifyClient.auth.mfa.listFactors();
        const factor = (factors?.totp ?? []).find((entry) => entry.status === 'verified') ?? activeFactors[0];
        const totpError = factor
          ? (await verifyClient.auth.mfa.challengeAndVerify({ factorId: factor.id, code: trimmedCode })).error
          : true;

        if (totpError) {
          return new Response(
            JSON.stringify({
              success: false,
              requiresMfa: true,
              error: context.locals.t('api.password.codeInvalid'),
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
    }

    // 3. Update the password through this session (WP-02): Supabase signs out
    // every other session and keeps this one. The admin API would end this
    // session too.
    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      console.error('[Password API] Auth password update error:', errorCode(updateError));
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.failed'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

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
