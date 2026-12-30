/**
 * Sends the email with the link to reset the login password. Always answers
 * with success after the same time (sameAnswer.ts), whatever the address;
 * Supabase Auth limits how often mails go out, which only the log says.
 *
 * POST /api/auth/forgot { email }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { PASSWORD_RESET_PATH } from '../../../lib/auth/passwordReset';
import { errorCode } from '../../../lib/api/errors';
import { answerAfter } from '../../../lib/auth/sameAnswer';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const body = ((await readJsonOrNull(request)) ?? {}) as { email?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return json({ error: 'missingFields' }, 400);

  const logFailure = (err: unknown) => console.error('[auth] Sending the password reset failed:', errorCode(err));
  const answer = await answerAfter(
    locals.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: confirmRedirectUrl(url.origin, PASSWORD_RESET_PATH),
    }),
    logFailure,
  );
  if (answer?.error) logFailure(answer.error);
  return json({ success: true });
};
