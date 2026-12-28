/**
 * POST /api/auth/logout: ends the session of this browser. With
 * `scope: 'everywhere'` it ends every session of the account.
 */
import type { APIRoute } from 'astro';
import { dropSessionCookies } from '../../../lib/supabase';
import { errorCode } from '../../../lib/api/errors';
import { ACCOUNT_HEADER } from '../../../lib/auth/accountGuard';
import { readTextFields } from '../../../lib/http';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';

/* Signs out through POST only, so a link or image elsewhere can't end a session (audit WP-11). */

export const POST: APIRoute = async (context) => {
  const { locals, request, redirect } = context;
  try {
    // Forms of open pages send no body; signing out of this browser never fails over one
    const fields = await readTextFields(request, ['scope']);
    const everywhere = fields?.scope === 'everywhere';
    // Without knowing who is signed in, nobody can say whose sessions would end
    if (everywhere && locals.signInUnclear) return new Response(JSON.stringify({ error: 'serverError' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    // A tab still showing another account must not end the sessions of the one signed in now
    if (everywhere && locals.user && request.headers.get(ACCOUNT_HEADER) !== locals.user.id) {
      return new Response(JSON.stringify({ error: 'accountChanged' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    }
    const { error } = await locals.supabase.auth.signOut({ scope: everywhere ? 'global' : 'local' });
    if (error) {
      console.error('[Auth Logout] Ending the session failed:', errorCode(error));
      if (everywhere) return new Response(JSON.stringify({ error: 'serverError' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    // Without an answer the library keeps the session; this browser is signed out all the same
    dropSessionCookies(context);
    // Open pages of the other devices hear nothing more ([SEC-15])
    if (everywhere && locals.user) closeStreamsOf(locals.user.id);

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
