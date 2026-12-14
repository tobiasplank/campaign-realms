import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { updateProfileAsServer } from '../../../../lib/auth/profileFlags';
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
        error: context.locals.t('api.unauthenticated'),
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
          error: context.locals.t('api.mfa.factorRequired'),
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

    // Delete existing unused recovery codes for clean slate
    await dbClient.from('user_recovery_codes').delete().eq('user_id', currentUser.id);

    // Insert new hashed recovery codes
    const { error: insertCodesError } = await dbClient.from('user_recovery_codes').insert(hashedCodes);
    if (insertCodesError) {
      console.error('[MFA Verify API] Error inserting recovery codes:', insertCodesError);
    }

    // 3. Mark mfa_enabled = true in profiles and user metadata
    await updateProfileAsServer(serviceClient, currentUser.id, { mfa_enabled: true });

    await supabase.auth.updateUser({
      data: {
        mfa_enabled: true,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: context.locals.t('api.mfa.enabled'),
        recoveryCodes,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[MFA Verify API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: context.locals.t('api.serverError'),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
