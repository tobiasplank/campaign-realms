/**
 * POST /api/auth/mfa/enroll: starts enrolling a TOTP factor (QR code and
 * secret for the authenticator app).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { hasMfaFactor, readSessionAssurance } from '../../../../lib/auth/mfaGate';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { json } from '../../../../lib/http';
import { translate } from '../../../../i18n';
import { errorCode } from '../../../../lib/api/errors';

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

  // Replacing a verified factor needs an aal2 session; the password alone never does (WP-02)
  const assurance = await readSessionAssurance(supabase);
  if (hasMfaFactor(assurance) && assurance.current !== 'aal2') {
    const locale = context.locals.locale ?? 'en';
    return json({ success: false, code: 'mfaRequired', error: translate(locale, 'auth.guard.mfaRequired') }, 401);
  }

  try {
    const friendlyName =
      currentUser.user_metadata?.displayName ||
      currentUser.user_metadata?.username ||
      currentUser.email ||
      'CampaignRealms Adventurer';

    const serviceClient = createSupabaseServiceClient();

    // 1. Clean up any stale/unverified or existing factors before starting a fresh enrollment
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
        if (factors.some((factor) => factor.status === 'verified')) void sendSecurityMail(currentUser, 'mfaReplaced', { origin: context.url.origin });
      } catch (adminErr) {
        console.warn('[MFA Enroll API] Admin factor cleanup warning:', errorCode(adminErr));
      }
    } else {
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      const existingFactors = factorsData?.all || factorsData?.totp || [];
      for (const factor of existingFactors) {
        if (factor.status === 'unverified' || factor.friendly_name === friendlyName) {
          await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => {});
        }
      }
    }

    // 2. Enroll a new TOTP factor
    const { data: enrollData, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      issuer: 'CampaignRealms',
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
