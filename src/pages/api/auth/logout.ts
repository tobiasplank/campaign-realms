/**
 * POST /api/auth/logout: ends the cookie session and the account's live
 * connections. Those of a device that stays signed in come back by themselves.
 */
import type { APIRoute } from 'astro';
import { errorCode } from '../../../lib/api/errors';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';

/* Signs out through POST only, so a link or image elsewhere can't end a session (audit WP-11). */

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  try {
    await locals.supabase.auth.signOut();
    // After it, so the ones that come back are asked for a sign-in that still counts
    if (locals.user) closeStreamsOf(locals.user.id);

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
