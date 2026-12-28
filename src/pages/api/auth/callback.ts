/**
 * Return address of the external sign-in providers. After the code
 * exchange the same gates apply as for password logins (phase 13):
 * suspended accounts and the auth killswitch for non-admins.
 */
import type { APIRoute } from 'astro';
import { safeRedirectPath } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { readProfileFlags } from '../../../lib/auth/profileFlags';
import { getSystemSettings } from '../../../lib/settings';
import { noteSignIn } from '../../../lib/auth/devices';
import { errorCode } from '../../../lib/api/errors';

export const GET: APIRoute = async (context) => {
  const { url, locals, redirect } = context;
  const code = url.searchParams.get('code');
  const next = safeRedirectPath(url.searchParams.get('next'));
  const fail = (errorCode: string) => redirect(`/login?error=${errorCode}&redirect=${encodeURIComponent(next)}`, 302);

  if (code) {
    try {
      const { data, error } = await locals.supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        const service = createSupabaseServiceClient();
        const [settings, flags] = await Promise.all([
          getSystemSettings(service ?? locals.supabase),
          readProfileFlags(service, data.user.id),
        ]);
        // Without the account's flags nobody comes in, as in login.ts
        if (!flags) {
          await locals.supabase.auth.signOut({ scope: 'local' });
          return fail('tryLater');
        }
        if (flags.isBanned) {
          await locals.supabase.auth.signOut();
          return fail('userBanned');
        }
        if (!settings.auth_enabled && !flags.isAdmin) {
          await locals.supabase.auth.signOut({ scope: 'local' });
          return fail('authDisabled');
        }
        // With a second factor the sign-in is complete only after mfa/challenge.ts
        if (!flags.mfaEnabled) await noteSignIn(context, data.user);
        return redirect(afterLoginPath(next), 302);
      }
      if (error?.code === 'user_banned') return fail('userBanned');
      console.error('[auth] Code exchange failed:', errorCode(error));
    } catch (err) {
      console.error('[auth] Code exchange failed:', errorCode(err));
    }
  }

  // Suspended accounts are refused by the sign-in service itself
  if (url.searchParams.get('error_code') === 'user_banned') return fail('userBanned');
  // Providers report a cancelled consent as ?error=access_denied
  return fail(url.searchParams.get('error') === 'access_denied' ? 'oauthCancelled' : 'oauthFailed');
};
