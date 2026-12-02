import type { APIRoute } from 'astro';
import { safeRedirectPath } from '../../../lib/http';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const code = url.searchParams.get('code');
  const next = safeRedirectPath(url.searchParams.get('next'));

  if (code) {
    try {
      const { error } = await locals.supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return redirect(next, 302);
      }
    } catch {
      // Exchange error fallback
    }
  }

  return redirect('/login?error=oauth_failed', 302);
};
