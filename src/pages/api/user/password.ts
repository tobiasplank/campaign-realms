import type { APIRoute } from 'astro';
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
  createSupabaseAnonClient,
} from '../../../lib/supabase';
import { hashRecoveryCode } from '../../../lib/mfa/recoveryCodes';
import { readProfileFlags, updateProfileAsServer } from '../../../lib/auth/profileFlags';
import { errorCode } from '../../../lib/api/errors';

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
    const body = await context.request.json();
    const {
      currentPassword,
      newPassword,
      confirmNewPassword,
      totpCode,
    } = body;

    if (!currentPassword) {
      return new Response(
        JSON.stringify({
          success: false,
          error: context.locals.t('api.password.currentRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!newPassword || typeof newPassword !== 'string') {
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
    let activeFactors: any[] = [];
    if (serviceClient) {
      const { data: factorsData } = await serviceClient.auth.admin.mfa.listFactors({
        userId: currentUser.id,
      });
      activeFactors = (factorsData?.factors || []).filter((f: any) => f.status === 'verified');
      if (activeFactors.length > 0) {
        isMfaActive = true;
      }
    } else {
      const { data: factorsData } = await supabase.auth.mfa.listFactors().catch(() => ({ data: null }));
      activeFactors = (factorsData?.totp || factorsData?.all || []).filter((f: any) => f.status === 'verified');
      if (activeFactors.length > 0) {
        isMfaActive = true;
      }
    }

    if (isMfaActive && (!totpCode || typeof totpCode !== 'string' || !totpCode.trim())) {
      return new Response(
        JSON.stringify({
          success: false,
          requiresMfa: true,
          error: context.locals.t('api.password.codeRequired'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify current password using non-persisting client (so we do not overwrite SSR session cookies)
    const anonClient = createSupabaseAnonClient();
    const verifyClient = anonClient || supabase;
    const { data: signInData, error: verifyError } = await verifyClient.auth.signInWithPassword({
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
    if (isMfaActive && totpCode) {
      const trimmedCode = totpCode.trim();
      const isRecoveryCode = trimmedCode.includes('-') || trimmedCode.length >= 8;

      if (isRecoveryCode) {
        const codeHash = await hashRecoveryCode(trimmedCode);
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
              requiresMfa: true,
              error: context.locals.t('api.mfa.recoveryInvalid'),
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }

        // Mark recovery code as used
        await dbClient
          .from('user_recovery_codes')
          .update({
            is_used: true,
            used_at: new Date().toISOString(),
          })
          .eq('id', matchedCode.id);
      } else {
        // Standard TOTP code
        let totpVerified = false;
        const targetFactor = activeFactors[0];

        if (verifyClient) {
          const { data: factors } = await verifyClient.auth.mfa.listFactors().catch(() => ({ data: null }));
          const factorToUse = (factors?.totp || factors?.all || []).find((f: any) => f.status === 'verified') || targetFactor;
          if (factorToUse) {
            const { error: totpErr } = await verifyClient.auth.mfa.challengeAndVerify({
              factorId: factorToUse.id,
              code: trimmedCode,
            });
            if (!totpErr) {
              totpVerified = true;
            }
          }
        }

        if (!totpVerified) {
          const { data: sessionFactors } = await supabase.auth.mfa.listFactors().catch(() => ({ data: null }));
          const factorToUse = (sessionFactors?.totp || []).find((f: any) => f.status === 'verified') || targetFactor;
          if (factorToUse) {
            const { error: sessionTotpErr } = await supabase.auth.mfa.challengeAndVerify({
              factorId: factorToUse.id,
              code: trimmedCode,
            });
            if (!sessionTotpErr) {
              totpVerified = true;
            }
          }
        }

        if (!totpVerified) {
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
  } catch (err: any) {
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
