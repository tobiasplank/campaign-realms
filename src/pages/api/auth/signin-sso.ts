/**
 * GET /api/auth/signin-sso: starts the OAuth sign-in of an enabled provider
 * and returns to a safe redirect target ([SEC-7]).
 */
import type { APIRoute } from 'astro';
import { safeRedirectPath } from '../../../lib/http';
import { enabledSsoProviders, isSsoProvider } from '../../../lib/auth/providers';
import { errorCode } from '../../../lib/api/errors';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const provider = url.searchParams.get('provider');
  const next = safeRedirectPath(url.searchParams.get('next'));

  if (!isSsoProvider(provider) || !(await enabledSsoProviders()).includes(provider)) {
    return redirect('/login?error=oauthFailed', 302);
  }

  const origin = url.origin;
  const redirectTo = `${origin}/api/auth/callback?next=${encodeURIComponent(next)}`;

  try {
    const { data, error } = await locals.supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
      },
    });

    if (error || !data?.url) {
      console.error('[auth] Starting the sign-in with', provider, 'failed:', errorCode(error));
      return redirect('/login?error=oauthFailed', 302);
    }

    return redirect(data.url, 302);
  } catch (err) {
    console.error('[auth] Starting the sign-in failed:', errorCode(err));
    return redirect('/login?error=oauthFailed', 302);
  }
};
