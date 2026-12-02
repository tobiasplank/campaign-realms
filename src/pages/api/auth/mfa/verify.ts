import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { generateRecoveryCodes, hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';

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
        error: 'Unauthenticated. Please sign in to verify multi-factor authentication.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { factorId, code } = body;

    if (!factorId || !code) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Factor ID and 6-digit verification code are required.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const trimmedCode = code.toString().trim();

    // 1. Verify TOTP code with Supabase Auth MFA
    const { data: verifyData, error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: trimmedCode,
    });

    if (verifyError) {
      console.error('[MFA Verify API] Challenge & Verify error:', verifyError);
      return new Response(
        JSON.stringify({
          success: false,
          error: verifyError.message || 'Invalid verification code. Please check your authenticator app and try again.',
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

    // Delete existing unused recovery codes for clean slate
    await dbClient.from('user_recovery_codes').delete().eq('user_id', currentUser.id);

    // Insert new hashed recovery codes
    const { error: insertCodesError } = await dbClient.from('user_recovery_codes').insert(hashedCodes);
    if (insertCodesError) {
      console.error('[MFA Verify API] Error inserting recovery codes:', insertCodesError);
    }

    // 3. Mark mfa_enabled = true in profiles and user metadata
    await dbClient
      .from('profiles')
      .update({
        mfa_enabled: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentUser.id);

    await supabase.auth.updateUser({
      data: {
        mfa_enabled: true,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Two-factor authentication successfully enabled.',
        recoveryCodes,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[MFA Verify API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'An unexpected error occurred during MFA verification.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
