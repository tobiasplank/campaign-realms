import type { APIRoute } from 'astro';
import type { Provider } from '@supabase/supabase-js';
import { safeRedirectPath } from '../../../lib/http';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const provider = url.searchParams.get('provider') as Provider | null;
  const next = safeRedirectPath(url.searchParams.get('next'));

  if (!provider) {
    return redirect('/login?error=missing_provider', 302);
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
      return redirect(`/login?error=${encodeURIComponent(error?.message || 'oauth_init_failed')}`, 302);
    }

    return redirect(data.url, 302);
  } catch (err: any) {
    return redirect(`/login?error=${encodeURIComponent(err?.message || 'server_error')}`, 302);
  }
};
