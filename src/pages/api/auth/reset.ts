/**
 * Sets a new login password after the recovery link (see
 * src/lib/auth/passwordReset.ts). Only a session opened through that link
 * within the last minutes may do this; everyone else changes the password
 * in the settings with the current one.
 *
 * POST /api/auth/reset { password, confirmPassword }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { hasRecentRecovery, validateNewPassword } from '../../../lib/auth/passwordReset';
import { forgetTrust } from '../../../lib/auth/trustedDevices';
import { noteSignIn } from '../../../lib/auth/devices';
import { errorCode } from '../../../lib/api/errors';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';

export const POST: APIRoute = async (context) => {
  const { request, locals } = context;
  const { data: claimsData, error: claimsError } = await locals.supabase.auth.getClaims();
  if (claimsError || !claimsData?.claims) return json({ error: 'resetExpired' }, 401);
  if (!hasRecentRecovery(claimsData.claims.amr as Parameters<typeof hasRecentRecovery>[0])) return json({ error: 'resetExpired' }, 403);

  const body = ((await readJsonOrNull(request)) ?? {}) as { password?: unknown; confirmPassword?: unknown };
  const invalid = validateNewPassword(body.password, body.confirmPassword);
  if (invalid) return json({ error: invalid }, 400);

  const { data, error } = await locals.supabase.auth.updateUser({ password: body.password as string });
  if (error) {
    if (error.status === 429) return json({ error: 'rateLimited' }, 429);
    if (error.code === 'same_password') return json({ error: 'samePassword' }, 400);
    if (error.code === 'weak_password') return json({ error: 'passwordMinLengthError' }, 400);
    console.error('[auth] Resetting the password failed:', errorCode(error));
    return json({ error: 'serverError' }, 500);
  }
  // The other sessions ended with the password; their open streams end here
  await forgetTrust(data.user.id);
  closeStreamsOf(data.user.id);
  await noteSignIn(context, data.user);
  return json({ success: true, redirect: afterLoginPath('/dashboard') });
};
