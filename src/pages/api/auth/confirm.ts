/**
 * Target of the links in confirmation emails (phase 13): sign-up and email
 * change. The templates in supabase/templates link here with
 * `token_hash` and `type`; verifying the hash works in any browser, unlike
 * the PKCE code, whose verifier only exists in the browser that signed up.
 *
 * GET /api/auth/confirm?next=<path>&token_hash=<hash>&type=signup|email_change|email
 */
import type { APIRoute } from 'astro';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeRedirectPath } from '../../../lib/http';
import { withNotice } from '../../../lib/ui/notice';

const TYPES: readonly EmailOtpType[] = ['signup', 'email_change', 'email'];

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const next = safeRedirectPath(url.searchParams.get('next'));

  if (!tokenHash || !type || !TYPES.includes(type)) return redirect('/login?error=confirmFailed', 302);

  const { data, error } = await locals.supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error('[auth] Confirming the email failed:', error.message);
    return redirect(`/login?error=confirmFailed&redirect=${encodeURIComponent(next)}`, 302);
  }
  // A changed address takes effect once the links to both addresses are
  // confirmed; the first one answers without a session
  if (type === 'email_change') return redirect(withNotice(next, data.session ? 'emailChanged' : 'emailChangePartial'), 302);
  return redirect(next, 302);
};
