/**
 * POST /api/auth/mfa/codes: new recovery codes for an account with an app,
 * after a code of that app from the last ten minutes. The old ones stop
 * counting in the same step; the new ones are shown once and never again.
 */
import type { APIRoute } from 'astro';
import { apiError, errorCode, logApiError } from '../../../../lib/api/errors';
import { noteEvent } from '../../../../lib/auth/accountEvents';
import { factorOf, refuseWithoutFreshCode } from '../../../../lib/auth/signInAttempt';
import { json } from '../../../../lib/http';
import { generateRecoveryCodes, hashRecoveryCode } from '../../../../lib/mfa/recoveryCodes';
import { createSupabaseServiceClient } from '../../../../lib/supabase';

export const POST: APIRoute = async (context) => {
  const { locale, user } = context.locals;
  if (!user) return apiError(locale, 'api.unauthenticated', 401);
  try {
    const service = createSupabaseServiceClient();
    const factor = await factorOf(service, user.id);
    if (!service || !factor) return apiError(locale, 'api.serverError', 503);
    // Without an app codes come by mail and nobody needs these
    if (factor !== 'app') return apiError(locale, 'api.invalidRequest', 400);
    const refusal = await refuseWithoutFreshCode(context, 'app');
    if (refusal) return refusal;

    const recoveryCodes = generateRecoveryCodes(8);
    const { error } = await service.rpc('replace_recovery_codes', { p_user_id: user.id, p_hashes: await Promise.all(recoveryCodes.map(hashRecoveryCode)) });
    if (error) {
      logApiError('mfa', 'Replacing the recovery codes failed', error);
      return apiError(locale, 'api.serverError', 503);
    }
    await noteEvent(context, user.id, 'recoveryCodesRenewed');
    return json({ success: true, recoveryCodes });
  } catch (err) {
    console.error('[mfa] Replacing the recovery codes failed:', errorCode(err));
    return apiError(locale, 'api.serverError', 500);
  }
};
