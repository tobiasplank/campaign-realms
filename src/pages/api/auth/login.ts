/**
 * POST /api/auth/login: password sign-in by email or user name. The browser
 * waits for the second factor (lib/auth/signInAttempt.ts, mfa/challenge.ts);
 * `stay` keeps it signed in afterwards (lib/auth/staySignedIn.ts). Answers
 * dictionary codes the login page translates. The assistant names itself as
 * `client` and sends the secret it keeps as `device`.
 */
import type { APIRoute } from 'astro';
import { createSupabaseAnonClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { readTextFields, safeRedirectPath } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';
import { readProfileFlags } from '../../../lib/auth/profileFlags';
import { DEVICE_COOKIE, noteSignIn } from '../../../lib/auth/devices';
import { takeGuess, visitorOf } from '../../../lib/auth/guessLimit';
import { MFA_CHALLENGE_PATH } from '../../../lib/auth/mfaGate';
import { noteFirst } from '../../../lib/auth/passwordHistory';
import { continueSignIn, PROBLEM_STATUS } from '../../../lib/auth/signInAttempt';
import { wishToStay } from '../../../lib/auth/staySignedIn';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { errorCode } from '../../../lib/api/errors';

/** No answer says nothing about the password: whoever is told it is wrong resets a good one */
const notNow = (error: 'tryLater' | 'rateLimited') => new Response(JSON.stringify({ error }), { status: error === 'tryLater' ? 503 : 429, headers: { 'Content-Type': 'application/json' } });

/** Refusals come only at multiples of this time, so their speed tells nothing either */
const REFUSAL_STEP_MS = 500;

/**
 * The one answer to a sign-in that did not work: unknown name, wrong
 * password, or an account that is suspended or being deleted. The sign-in
 * service reports the last before it looks at the password, so telling them
 * apart would tell everybody. The text names every reason. `startedAt`:
 * once the request was read, so nobody uses up the time by sending slowly.
 */
async function refused(startedAt: number): Promise<Response> {
  await new Promise((resolve) => setTimeout(resolve, REFUSAL_STEP_MS - ((performance.now() - startedAt) % REFUSAL_STEP_MS)));
  return new Response(JSON.stringify({ error: 'invalidCredentials' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
}

export const POST: APIRoute = async (context) => {
  const { request, locals } = context;
  try {
    const fields = await readTextFields(request, ['identifier', 'password', 'redirect', 'client', 'device', 'stay']);
    const startedAt = performance.now();
    if (!fields) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    // Asked, counted and signed in with exactly this spelling, or each service would fold letters its own way
    const identifier = fields.identifier.trim().toLowerCase();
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

    // Email addresses live only in auth.users; find_user_by_identifier is
    // executable by the service role only. An email needs it just to tell
    // whether the account knows this device.
    const isEmail = identifier.includes('@');
    let account: { id: string; email: string } | null = null;
    if (serviceClient && (!isEmail || context.cookies.has(DEVICE_COOKIE))) {
      const { data: match, error: lookupError } = await serviceClient
        .rpc('find_user_by_identifier', { p_identifier: identifier })
        .maybeSingle();
      if (lookupError) {
        console.warn('[Auth Login] Account lookup failed:', errorCode(lookupError));
        // An email signs in without it, only the device stays unknown
        if (!isEmail) return notNow('tryLater');
      }
      account = match;
    } else if (!isEmail) {
      console.warn('[Auth Login] Username login needs SUPABASE_SERVICE_ROLE_KEY on the server.');
    }
    const emailToUse = isEmail ? identifier : account?.email;

    // What was typed counts, a name apart from the address, so this never tells
    // whether there is an account or which address belongs to a name
    const guess = takeGuess('password', identifier, await visitorOf(context, account?.id ?? null));
    if (guess.refused) {
      return new Response(JSON.stringify({ error: guess.refused === 'here' ? 'tooManyPasswords' : 'tooManyPasswordsAccount' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!emailToUse) {
      return refused(startedAt);
    }

    // On a client that keeps nothing: the browser gets a session only with the second factor
    const passwordClient = createSupabaseAnonClient();
    if (!passwordClient) {
      guess.unchecked();
      return new Response(JSON.stringify({ error: 'serverError' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    const { data, error } = await passwordClient.auth.signInWithPassword({
      email: emailToUse,
      password,
    });

    // An unconfirmed address is only reported after a correct password
    if (!error || error.code === 'email_not_confirmed') guess.right();
    else if (error.code !== 'user_banned' && isUnclear(error)) guess.unchecked();

    if (error || !data.user || !data.session) {
      // Only reported after a correct password, so it reveals nothing new
      if (error?.code === 'email_not_confirmed') {
        return new Response(JSON.stringify({ error: 'emailNotConfirmed', email: emailToUse }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (error?.code !== 'user_banned' && isUnclear(error)) {
        console.warn('[Auth Login] The sign-in service gave no answer:', errorCode(error));
        return notNow(error?.status === 429 ? 'rateLimited' : 'tryLater');
      }
      return refused(startedAt);
    }

    // user_metadata is writable by the user and never decides anything here:
    // the flags come from the profile through the service role (WP-01), and the
    // profile row (with its checked username) is made by handle_new_user.
    const flags = await readProfileFlags(serviceClient, data.user.id);
    if (!flags) {
      await passwordClient.auth.signOut({ scope: 'local' });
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
      await passwordClient.auth.signOut();
      return new Response(
        JSON.stringify({
          error: 'userBanned',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if auth is disabled for non-admins
    if (!settings.auth_enabled && !isAdmin) {
      await passwordClient.auth.signOut({ scope: 'local' });
      return new Response(
        JSON.stringify({
          error: 'authDisabled',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (serviceClient) void noteFirst(serviceClient, data.user.id, password);
    const next = afterLoginPath(safeRedirectPath(redirectTarget));
    wishToStay(context, fields.stay);
    const signIn = await continueSignIn(context, data.user, data.session, fields.client === 'assistant' ? fields.device : null);
    if (signIn.step === 'refused') {
      return new Response(JSON.stringify({ error: signIn.problem }), { status: PROBLEM_STATUS[signIn.problem], headers: { 'Content-Type': 'application/json' } });
    }
    if (signIn.step === 'code') {
      return new Response(
        JSON.stringify({
          success: true,
          mfaRequired: true,
          codeFrom: signIn.factor,
          redirect: `${MFA_CHALLENGE_PATH}?redirect=${encodeURIComponent(next)}`,
          // Neither address nor name before the second factor is shown
          user: { id: data.user.id },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    await noteSignIn(context, data.user);
    return new Response(
      JSON.stringify({
        success: true,
        // Next step: unlock the vault for this browser (skippable)
        redirect: next,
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
