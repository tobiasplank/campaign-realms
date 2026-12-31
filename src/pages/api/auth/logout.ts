/**
 * POST /api/auth/logout: ends the session of this browser and the account's
 * live connections; those of the other devices come back by themselves. With
 * `scope: 'everywhere'` it ends every session of the account, as a new
 * password (api/user/password.ts, auth/reset.ts, auth/seed-reset/complete.ts)
 * and a ban do.
 */
import type { APIRoute } from 'astro';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { dropSessionCookies } from '../../../lib/supabase';
import { errorCode } from '../../../lib/api/errors';
import { leaveAttempt } from '../../../lib/auth/signInAttempt';
import { forgetStay } from '../../../lib/auth/staySignedIn';
import { forgetTrust } from '../../../lib/auth/trustedDevices';
import { ACCOUNT_HEADER } from '../../../lib/auth/accountGuard';
import { readTextFields } from '../../../lib/http';
import { closeStreamsOf, closeStreamsWith } from '../../../lib/realtime/openStreams';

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
    const { auth } = locals.supabase;
    // 'local' forgets the sign-in before it asks the service, so a second try and the streams need the token from before
    const token = everywhere ? undefined : (await auth.getSession()).data.session?.access_token;
    let { error } = await auth.signOut({ scope: everywhere ? 'global' : 'local' });
    if (error && everywhere) ({ error } = await auth.signOut({ scope: 'global' }));
    else if (error && token) ({ error } = await auth.admin.signOut(token, 'local'));
    if (error) {
      console.error('[Auth Logout] Ending the session failed:', errorCode(error));
      if (everywhere) return new Response(JSON.stringify({ error: 'serverError' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    // Without an answer the library may keep the session; this browser is signed out all the same
    dropSessionCookies(context);
    forgetStay(context);
    await leaveAttempt(context);
    if (everywhere && locals.user) await forgetTrust(locals.user.id);
    if (everywhere && locals.user) await noteEvent(context, locals.user.id, 'signedOutEverywhere');
    // After it, so the ones that come back are asked for a sign-in that still counts ([SEC-15])
    if (locals.user) closeStreamsOf(locals.user.id);
    // Nobody can say whose sign-in it was: the other tabs of this browser hear nothing more
    else if (token) closeStreamsWith(token);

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
