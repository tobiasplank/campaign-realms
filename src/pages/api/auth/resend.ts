/**
 * Sends the sign-up confirmation again (phase 13). Always answers with
 * success after the same time (sameAnswer.ts), whatever the address;
 * Supabase Auth limits how often mails go out, which only the log says.
 *
 * POST /api/auth/resend { email, redirect? }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, safeRedirectPath } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { errorCode } from '../../../lib/api/errors';
import { answerAfter } from '../../../lib/auth/sameAnswer';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const body = ((await readJsonOrNull(request)) ?? {}) as { email?: unknown; redirect?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return json({ error: 'missingFields' }, 400);
  const next = safeRedirectPath(typeof body.redirect === 'string' ? body.redirect : null);

  const logFailure = (err: unknown) => console.error('[auth] Resending the confirmation failed:', errorCode(err));
  const answer = await answerAfter(
    locals.supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: confirmRedirectUrl(url.origin, next) } }),
    logFailure,
  );
  if (answer?.error) logFailure(answer.error);
  return json({ success: true });
};
