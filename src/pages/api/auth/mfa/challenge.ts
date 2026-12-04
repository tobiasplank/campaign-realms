import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { safeRedirectPath } from '../../../../lib/http';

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
        error: 'Session expired or unauthenticated. Please sign in again.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { code, type = 'totp' } = body;
    const redirectTarget = safeRedirectPath(typeof body.redirect === 'string' ? body.redirect : null);

    if (!code || typeof code !== 'string') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Verification code is required.',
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
            error: 'Invalid or already used recovery code.',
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

      // Since an emergency recovery code was used (device is lost/inaccessible),
      // reset/unenroll active factors and disable mfa_enabled so the user can enter and re-enroll
      if (serviceClient) {
        try {
          const { data: adminFactors } = await serviceClient.auth.admin.mfa.listFactors({
            userId: currentUser.id,
          });
          const factors = adminFactors?.factors || [];
          for (const factor of factors) {
            await serviceClient.auth.admin.mfa.deleteFactor({
              id: factor.id,
              userId: currentUser.id,
            }).catch(() => {});
          }
        } catch (adminErr) {
          console.warn('[MFA Challenge API] Admin factor cleanup warning:', adminErr);
        }
      }

      const { data: factorsData } = await supabase.auth.mfa.listFactors().catch(() => ({ data: null }));
      const allFactors = factorsData?.all || factorsData?.totp || [];
      for (const factor of allFactors) {
        await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => {});
      }

      await dbClient
        .from('profiles')
        .update({
          mfa_enabled: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', currentUser.id);

      await supabase.auth.updateUser({
        data: {
          mfa_enabled: false,
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          redirect: redirectTarget,
          message: 'Authenticated with emergency recovery code. Multi-factor authentication has been reset.',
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
            error: 'No active TOTP factor found for this account.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const verifiedFactor = factorsData.totp.find((f) => f.status === 'verified') || factorsData.totp[0];

      const { data: verifyData, error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: verifiedFactor.id,
        code: trimmedCode,
      });

      if (verifyError) {
        console.error('[MFA Challenge API] TOTP verification failed:', verifyError);
        return new Response(
          JSON.stringify({
            success: false,
            error: verifyError.message || 'Invalid 6-digit verification code.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          redirect: redirectTarget,
          message: 'Two-factor authentication verified successfully.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
  } catch (err: any) {
    console.error('[MFA Challenge API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'An unexpected error occurred during verification.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
