/**
 * Target of the links in confirmation emails (phase 13): sign-up, email
 * change and login password reset. The templates in supabase/templates link here with
 * `token_hash` and `type`; verifying the hash works in any browser, unlike
 * the PKCE code, whose verifier only exists in the browser that signed up.
 *
 * GET /api/auth/confirm?next=<path>&token_hash=<hash>&type=signup|email_change|email|recovery
 */
import type { APIContext, APIRoute } from 'astro';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeRedirectPath } from '../../../lib/http';
import { afterSignUpPath } from '../../../lib/auth/vaultOnboarding';
import { ADDRESS_CHANGED_PATH, PASSWORD_FORGOT_PATH, PASSWORD_RESET_PATH } from '../../../lib/auth/passwordReset';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { endDevice } from '../../../lib/auth/accountDevices';
import { confirmSession, sessionIdOf } from '../../../lib/auth/confirmedSessions';
import { forgetTrust } from '../../../lib/auth/trustedDevices';
import { forgetStay, wantsToStay } from '../../../lib/auth/staySignedIn';
import { noteSignIn } from '../../../lib/auth/devices';
import { sendSecurityMail } from '../../../lib/mail/security';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { withNotice } from '../../../lib/ui/notice';
import { errorCode } from '../../../lib/api/errors';

const TYPES: readonly EmailOtpType[] = ['signup', 'email_change', 'email', 'recovery'];

/** The account and the address a change replaces, read while the link still counts */
async function pendingChange(tokenHash: string): Promise<{ userId: string; oldEmail: string } | null> {
  const { data, error } = (await createSupabaseServiceClient()?.rpc('pending_email_change', { p_token_hash: tokenHash }).maybeSingle()) ?? { data: null, error: null };
  if (error) console.error('[auth] Reading the pending email change failed:', errorCode(error));
  return data ? { userId: data.user_id, oldEmail: data.old_email } : null;
}

/** Once the change took effect (after the second link): forgets the remembered devices and tells both addresses */
async function finishChange(context: Pick<APIContext, 'request' | 'url'>, { userId, oldEmail }: { userId: string; oldEmail: string }): Promise<void> {
  const user = (await createSupabaseServiceClient()?.auth.admin.getUserById(userId))?.data.user;
  if (!user?.email || user.email === oldEmail) return;
  await forgetTrust(userId);
  await noteEvent(context, userId, 'emailChanged');
  for (const to of [oldEmail, user.email]) void sendSecurityMail(user, 'emailChanged', { to, origin: context.url.origin, oldEmail, newEmail: user.email });
}

/** The link signed this browser in anew: its sign-in from before ends, or the browser would be on the list of devices twice */
async function endSignInBefore(userId: string, before: string | null, now: string | null): Promise<void> {
  if (!before || !now || before === now) return;
  if (await endDevice(userId, before)) closeStreamsOf(userId);
}

export const GET: APIRoute = async (context) => {
  const { url, locals, redirect } = context;
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const next = safeRedirectPath(url.searchParams.get('next'));

  if (!tokenHash || !type || !TYPES.includes(type)) return redirect('/login?error=confirmFailed', 302);

  // Who can't type the password was not asked whether to stay
  if (type === 'recovery') forgetStay(context);
  const change = type === 'email_change' ? await pendingChange(tokenHash) : null;
  const before = change && change.userId === locals.user?.id ? sessionIdOf((await locals.supabase.auth.getSession()).data.session?.access_token) : null;
  const { data, error } = await locals.supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.error('[auth] Confirming the email failed:', errorCode(error));
    if (type === 'recovery') return redirect(`${PASSWORD_FORGOT_PATH}?error=resetExpired`, 302);
    return redirect(`/login?error=confirmFailed&redirect=${encodeURIComponent(next)}`, 302);
  }
  // The link came to the mailbox a code would go to, so it is the second factor;
  // an account with an app still needs that. Unnoted, the next page asks for a code.
  if (data.session && data.user) await confirmSession(createSupabaseServiceClient(), data.user.id, data.session.access_token, 'link', wantsToStay(context));
  // Only the second link brings a session; before it the old address stays, and so do the devices
  if (type === 'email_change' && data.session && data.user) {
    await forgetTrust(data.user.id);
    if (data.user.id === change?.userId) await endSignInBefore(data.user.id, before, sessionIdOf(data.session.access_token));
  }
  // The reset link only ever leads to the new password form
  if (type === 'recovery') return redirect(PASSWORD_RESET_PATH, 302);
  if (change) await finishChange(context, change);
  // A changed address takes effect once the links to both addresses are
  // confirmed; the first one answers without a session
  if (type === 'email_change') return redirect(data.session ? withNotice(next, 'emailChanged') : `${ADDRESS_CHANGED_PATH}?redirect=${encodeURIComponent(next)}`, 302);
  if (type === 'signup' && data.session && data.user) await noteSignIn(context, data.user);
  // The registration goes on: app or mail for the codes, the vault, then the target
  if (type === 'signup' && data.session) return redirect(afterSignUpPath(next), 302);
  return redirect(next, 302);
};
