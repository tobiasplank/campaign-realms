import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';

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
        error: 'Unauthenticated. Please sign in to disable multi-factor authentication.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json().catch(() => ({}));
    const { password } = body;

    // If password provided, verify it first for extra security
    if (password && currentUser.email) {
      const { error: passError } = await supabase.auth.signInWithPassword({
        email: currentUser.email,
        password,
      });

      if (passError) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Invalid password. Cannot disable 2FA.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    const serviceClient = createSupabaseServiceClient();

    // 1. Delete all MFA factors using service-role admin API (bypasses AAL2 restrictions) or fallback to user client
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
        console.warn('[MFA Unenroll API] Admin factor cleanup warning:', adminErr);
      }
    }

    const { data: factorsData } = await supabase.auth.mfa.listFactors().catch(() => ({ data: null }));
    const allFactors = factorsData?.all || factorsData?.totp || [];
    for (const factor of allFactors) {
      await supabase.auth.mfa.unenroll({
        factorId: factor.id,
      }).catch(() => {});
    }

    const dbClient = serviceClient || supabase;

    // Delete recovery codes
    await dbClient.from('user_recovery_codes').delete().eq('user_id', currentUser.id);

    // Update profiles and auth metadata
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
        message: 'Two-factor authentication has been disabled.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[MFA Unenroll API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'An unexpected error occurred while disabling MFA.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
