/**
 * Sends the email with the link to reset the login password. Always answers
 * with success, so the response does not reveal whether an address has an
 * account; Supabase Auth limits how often mails go out.
 *
 * POST /api/auth/forgot { email }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { PASSWORD_RESET_PATH } from '../../../lib/auth/passwordReset';
import { errorCode } from '../../../lib/api/errors';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const body = ((await readJsonOrNull(request)) ?? {}) as { email?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return json({ error: 'missingFields' }, 400);

  const { error } = await locals.supabase.auth.resetPasswordForEmail(email, {
    redirectTo: confirmRedirectUrl(url.origin, PASSWORD_RESET_PATH),
  });
  if (error) {
    if (error.status === 429) return json({ error: 'rateLimited' }, 429);
    console.error('[auth] Sending the password reset failed:', errorCode(error));
  }
  return json({ success: true });
};
