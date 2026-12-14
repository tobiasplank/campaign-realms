/**
 * Sends the sign-up confirmation again (phase 13). Always answers with
 * success, so the response does not reveal whether an address has an
 * account; Supabase Auth limits how often mails go out.
 *
 * POST /api/auth/resend { email, redirect? }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, safeRedirectPath } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { errorCode } from '../../../lib/api/errors';

export const POST: APIRoute = async ({ request, locals, url }) => {
  const body = ((await readJsonOrNull(request)) ?? {}) as { email?: unknown; redirect?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return json({ error: 'missingFields' }, 400);
  const next = safeRedirectPath(typeof body.redirect === 'string' ? body.redirect : null);

  const { error } = await locals.supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: confirmRedirectUrl(url.origin, next) } });
  if (error) {
    // Rate limits are worth telling; everything else stays silent
    if (error.status === 429) return json({ error: 'rateLimited' }, 429);
    console.error('[auth] Resending the confirmation failed:', errorCode(error));
  }
  return json({ success: true });
};
