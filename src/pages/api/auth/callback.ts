/**
 * Return address of the external sign-in providers. After the code
 * exchange the same gates apply as for password logins (phase 13):
 * suspended accounts and the auth killswitch for non-admins.
 */
import type { APIRoute } from 'astro';
import { safeRedirectPath } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const code = url.searchParams.get('code');
  const next = safeRedirectPath(url.searchParams.get('next'));
  const fail = (errorCode: string) => redirect(`/login?error=${errorCode}&redirect=${encodeURIComponent(next)}`, 302);

  if (code) {
    try {
      const { data, error } = await locals.supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        const db = createSupabaseServiceClient() ?? locals.supabase;
        const [settings, { data: profile }] = await Promise.all([
          getSystemSettings(db),
          db.from('profiles').select('is_banned, is_admin').eq('id', data.user.id).maybeSingle(),
        ]);
        if (profile?.is_banned) {
          await locals.supabase.auth.signOut();
          return fail('userBanned');
        }
        if (!settings.auth_enabled && !profile?.is_admin) {
          await locals.supabase.auth.signOut();
          return fail('authDisabled');
        }
        return redirect(afterLoginPath(next), 302);
      }
      console.error('[auth] Code exchange failed:', error?.message);
    } catch (err) {
      console.error('[auth] Code exchange failed:', err);
    }
  }

  // Providers report a cancelled consent as ?error=access_denied
  return fail(url.searchParams.get('error') === 'access_denied' ? 'oauthCancelled' : 'oauthFailed');
};
