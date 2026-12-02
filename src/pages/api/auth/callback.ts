import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ url, locals, redirect }) => {
  const code = url.searchParams.get('code');
  const next = url.searchParams.get('next') || '/dashboard';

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
