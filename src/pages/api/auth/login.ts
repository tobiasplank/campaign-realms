/**
 * POST /api/auth/login: password sign-in by email or user name on the cookie
 * session; answers dictionary codes the login page translates.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { readTextFields, safeRedirectPath } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { readProfileFlags } from '../../../lib/auth/profileFlags';
import { noteSignIn } from '../../../lib/auth/devices';
import { errorCode } from '../../../lib/api/errors';
import { isUnclear } from '../../../lib/auth/sessionEnd';

/** No answer says nothing about the password: whoever is told it is wrong resets a good one */
const notNow = (error: 'tryLater' | 'rateLimited') => new Response(JSON.stringify({ error }), { status: error === 'tryLater' ? 503 : 429, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async (context) => {
  const { request, locals } = context;
  try {
    const fields = await readTextFields(request, ['identifier', 'password', 'redirect']);
    if (!fields) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const identifier = fields.identifier.trim();
    const password = fields.password;
    const redirectTarget = fields.redirect || null;

    if (!identifier || !password) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const serviceClient = createSupabaseServiceClient();
    const dbClient = serviceClient || locals.supabase;

    // Check system settings killswitches
    const settings = await getSystemSettings(dbClient);
    if (!settings.password_auth_allowed) {
      return new Response(
        JSON.stringify({ error: 'passwordAuthDisabled' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const isEmail = identifier.includes('@');
    let emailToUse = identifier;

    // If identifier is a username, resolve to email. Email addresses live only
    // in auth.users; find_user_by_identifier is executable by the service role only.
    if (!isEmail) {
      let resolvedEmail: string | null = null;

      if (serviceClient) {
        const { data: match, error: lookupError } = await serviceClient
          .rpc('find_user_by_identifier', { p_identifier: identifier })
          .maybeSingle();
        if (lookupError) {
          console.warn('[Auth Login] Username lookup failed:', errorCode(lookupError));
          return notNow('tryLater');
        }
        resolvedEmail = match?.email ?? null;
      } else {
        console.warn('[Auth Login] Username login needs SUPABASE_SERVICE_ROLE_KEY on the server.');
      }

      if (!resolvedEmail) {
        return new Response(
          JSON.stringify({ error: 'invalidCredentials' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      emailToUse = resolvedEmail;
    }

    // Authenticate with Supabase Auth
    const { data, error } = await locals.supabase.auth.signInWithPassword({
      email: emailToUse,
      password,
    });

    if (error || !data.user) {
      // Only reported after a correct password, so it reveals nothing new
      if (error?.code === 'email_not_confirmed') {
        return new Response(JSON.stringify({ error: 'emailNotConfirmed', email: emailToUse }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // Answered before the password is checked, so it also shows after a wrong one
      if (error?.code === 'user_banned') {
        return new Response(JSON.stringify({ error: 'userBanned' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
      }
      if (isUnclear(error)) {
        console.warn('[Auth Login] The sign-in service gave no answer:', errorCode(error));
        return notNow(error?.status === 429 ? 'rateLimited' : 'tryLater');
      }
      return new Response(
        JSON.stringify({ error: 'invalidCredentials' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // user_metadata is writable by the user and never decides anything here:
    // the flags come from the profile through the service role (WP-01), and the
    // profile row (with its checked username) is made by handle_new_user.
    const flags = await readProfileFlags(serviceClient, data.user.id);
    if (!flags) {
      await locals.supabase.auth.signOut({ scope: 'local' });
      return new Response(
        JSON.stringify({ error: 'serverError' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const { isBanned, isAdmin } = flags;
    const metaUsername: unknown = data.user.user_metadata?.username;
    const finalUsername = typeof metaUsername === 'string' ? metaUsername : null;

    // Check if user is banned
    if (isBanned) {
      await locals.supabase.auth.signOut();
      return new Response(
        JSON.stringify({
          error: 'userBanned',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if auth is disabled for non-admins
    if (!settings.auth_enabled && !isAdmin) {
      await locals.supabase.auth.signOut({ scope: 'local' });
      return new Response(
        JSON.stringify({
          error: 'authDisabled',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // The factors come with the answer of the sign-in service
    if (flags.mfaEnabled || data.user.factors?.some((factor) => factor.status === 'verified')) {
      return new Response(
        JSON.stringify({
          success: true,
          mfaRequired: true,
          redirect: `/login/mfa?redirect=${encodeURIComponent(afterLoginPath(safeRedirectPath(redirectTarget)))}`,
          user: {
            id: data.user.id,
            email: data.user.email,
            username: finalUsername,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // With a second factor the sign-in is complete only after mfa/challenge.ts
    await noteSignIn(context, data.user);
    return new Response(
      JSON.stringify({
        success: true,
        // Next step: unlock the vault for this browser (skippable)
        redirect: afterLoginPath(safeRedirectPath(redirectTarget)),
        user: {
          id: data.user.id,
          email: data.user.email,
          username: finalUsername,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Auth Login] Failed:', errorCode(err));
    return new Response(
      JSON.stringify({ error: 'serverError' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
