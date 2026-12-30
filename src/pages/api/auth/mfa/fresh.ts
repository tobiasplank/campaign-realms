/**
 * POST /api/auth/mfa/fresh: asked before a member replaces the vault password
 * or the 12 words. Either a code was shown in the last ten minutes, or the
 * answer (`mfaRequired`) sends the page to the code page, which comes back.
 */
import type { APIRoute } from 'astro';
import { apiError } from '../../../../lib/api/errors';
import { json } from '../../../../lib/http';
import { factorOf, refuseWithoutFreshCode } from '../../../../lib/auth/signInAttempt';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';

export const POST: APIRoute = async (context) => {
  const { data, error } = await createSupabaseServerClient(context).auth.getUser();
  if (error || !data.user) return apiError(context.locals.locale, 'api.unauthenticated', 401);
  const factor = await factorOf(createSupabaseServiceClient(), data.user.id);
  if (!factor) return apiError(context.locals.locale, 'api.serverError', 503);
  return (await refuseWithoutFreshCode(context, factor)) ?? json({ success: true });
};
