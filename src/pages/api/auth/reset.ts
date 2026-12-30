/**
 * Sets a new login password after the recovery link (see
 * src/lib/auth/passwordReset.ts). Only a session opened through that link
 * within the last minutes may do this; everyone else changes the password
 * in the settings with the current one.
 *
 * POST /api/auth/reset { password, confirmPassword }
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { json, readJsonOrNull } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { aboutUser, hasRecentRecovery, newPasswordError } from '../../../lib/auth/passwordReset';
import { noteUsed, wasUsed } from '../../../lib/auth/passwordHistory';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { forgetTrust } from '../../../lib/auth/trustedDevices';
import { noteSignIn } from '../../../lib/auth/devices';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { errorCode } from '../../../lib/api/errors';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';

export const POST: APIRoute = async (context) => {
  const { request, locals } = context;
  const { data: claimsData, error: claimsError } = await locals.supabase.auth.getClaims();
  if (claimsError || !claimsData?.claims) return json({ error: 'resetExpired' }, 401);
  if (!hasRecentRecovery(claimsData.claims.amr as Parameters<typeof hasRecentRecovery>[0])) return json({ error: 'resetExpired' }, 403);

  const body = ((await readJsonOrNull(request)) ?? {}) as { password?: unknown; confirmPassword?: unknown };
  const { data: own, error: ownError } = await locals.supabase.auth.getUser();
  if (ownError || !own.user) return isUnclear(ownError) ? json({ error: 'tryLater' }, 503) : json({ error: 'resetExpired' }, 401);
  const invalid = await newPasswordError(body.password, body.confirmPassword, aboutUser(own.user));
  if (invalid) return json({ error: invalid }, 400);
  const password = body.password as string;

  const service = createSupabaseServiceClient();
  const used = service ? await wasUsed(service, own.user.id, password) : undefined;
  if (!service || used === undefined) return json({ error: 'tryLater' }, 503);
  if (used) return json({ error: 'passwordUsed' }, 400);

  const { data, error } = await locals.supabase.auth.updateUser({ password });
  if (error) {
    if (error.status === 429) return json({ error: 'rateLimited' }, 429);
    if (error.code === 'same_password') return json({ error: 'samePassword' }, 400);
    if (error.code === 'weak_password') return json({ error: 'passwordRules' }, 400);
    console.error('[auth] Resetting the password failed:', errorCode(error));
    return json({ error: 'serverError' }, 500);
  }
  // The other sessions ended with the password; their open streams end here
  await noteUsed(service, data.user.id, password);
  await forgetTrust(data.user.id);
  closeStreamsOf(data.user.id);
  await noteEvent(context, data.user.id, 'passwordChanged');
  await noteSignIn(context, data.user);
  return json({ success: true, redirect: afterLoginPath('/dashboard') });
};
