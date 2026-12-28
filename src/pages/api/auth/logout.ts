/**
 * POST /api/auth/logout: ends the cookie session.
 */
import type { APIRoute } from 'astro';
import { dropSessionCookies } from '../../../lib/supabase';
import { errorCode } from '../../../lib/api/errors';

/* Signs out through POST only, so a link or image elsewhere can't end a session (audit WP-11). */

export const POST: APIRoute = async (context) => {
  const { locals, request, redirect } = context;
  try {
    await locals.supabase.auth.signOut();
    // Without an answer the library keeps the session; this browser is signed out all the same
    dropSessionCookies(context);

    const contentType = request.headers.get('content-type') || '';
    const accept = request.headers.get('accept') || '';

    if (contentType.includes('application/json') || accept.includes('application/json')) {
      return new Response(
        JSON.stringify({ success: true, redirect: '/login' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return redirect('/login', 302);
  } catch (err) {
    console.error('[Auth Logout] Failed:', errorCode(err));
    return new Response(
      JSON.stringify({ error: 'serverError' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
