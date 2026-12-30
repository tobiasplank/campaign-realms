/**
 * POST /api/auth/register: creates an account when registration is open or a
 * registration invite is valid; answers dictionary codes. Every address gets
 * the same answer after the same time (sameAnswer.ts).
 */
import type { APIRoute } from 'astro';
import { escapeLike } from '../../../lib/validate';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { json, readTextFields, safeRedirectPath } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { isInviteCode, normalizeInviteCode } from '../../../lib/campaign/invites';
import { errorCode } from '../../../lib/api/errors';
import { answerAfter, dependsOnAddress } from '../../../lib/auth/sameAnswer';

export const POST: APIRoute = async ({ request, locals, url }) => {
  try {
    const fields = await readTextFields(request, ['email', 'username', 'password', 'confirmPassword', 'redirect', 'invite']);
    if (!fields) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const email = fields.email.trim().toLowerCase();
    const username = fields.username.trim();
    const password = fields.password;
    const redirectTarget = fields.redirect || null;
    const inviteInput = fields.invite;

    if (!email || !username || !password) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Same rule as the profile settings (user/profile.ts)
    if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
      return new Response(
        JSON.stringify({ error: 'usernameInvalid' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (password.length < 8) {
      return new Response(
        JSON.stringify({ error: 'passwordMinLengthError' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const serviceClient = createSupabaseServiceClient();
    const dbClient = serviceClient || locals.supabase;

    // Check Global Killswitches: auth_enabled & registration_open
    const settings = await getSystemSettings(dbClient);
    if (!settings.auth_enabled) {
      return new Response(
        JSON.stringify({ error: 'authDisabled' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Closed alpha: a valid registration code is required. The auth hook
    // (public.hook_before_user_created) enforces the same rule for every
    // sign-up path; this check only gives a clear answer early.
    const normalizedInvite = normalizeInviteCode(inviteInput);
    const inviteCode = isInviteCode(normalizedInvite) ? normalizedInvite : null;
    if (!settings.registration_open) {
      if (!inviteCode) {
        return new Response(
          JSON.stringify({ error: 'registrationClosed' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const { data: inviteValid } = await dbClient.rpc('check_registration_invite', { p_code: inviteCode });
      if (inviteValid !== true) {
        return new Response(
          JSON.stringify({ error: 'registrationInviteInvalid' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // Usernames are unique case-insensitively (profiles_username_lower_idx);
    // LIKE wildcards are escaped so the check matches the name exactly.
    const { data: existingUser, error: usernameError } = await dbClient
      .from('profiles')
      .select('id')
      .ilike('username', escapeLike(username))
      .maybeSingle();
    if (usernameError) console.warn('[Auth Register] Username check failed:', errorCode(usernameError));
    const usernameExists = existingUser !== null;

    if (usernameExists) {
      return new Response(
        JSON.stringify({ error: 'usernameAlreadyTaken' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Register user via Supabase Auth. With email confirmations on there is
    // no session yet; the link in the mail leads to /api/auth/confirm. The
    // locale picks the language of the mail template.
    const next = safeRedirectPath(redirectTarget);
    const logFailure = (failed: unknown) => console.error('[Auth Register] Sign-up failed:', failed ? errorCode(failed) : 'no user returned');
    const answer = await answerAfter(
      locals.supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: confirmRedirectUrl(url.origin, next),
          data: {
            username,
            locale: locals.locale === 'de' ? 'de' : 'en',
            // Checked by the auth hook and consumed by handle_new_user
            ...(inviteCode ? { registration_code: inviteCode } : {}),
          },
        },
      }),
      logFailure,
    );
    const lookInInbox = () => json({ success: true, confirmationRequired: true, redirect: next });
    if (!answer) return lookInInbox();
    if (!('data' in answer)) throw answer.error;
    const { data, error } = answer;

    if (error || !data.user) {
      // Status and code only; the message can quote the address
      logFailure(error);
      if (error && dependsOnAddress(error)) return lookInInbox();
      let failureKey = 'unknownError';
      const msg = error?.message?.toLowerCase() || '';
      if (msg.includes('registration_invite_required') || (inviteCode && msg.includes('database error saving new user'))) {
        // Hook rejection, or the last use was taken by a parallel sign-up
        failureKey = 'registrationInviteInvalid';
      } else if (error?.status === 429) {
        failureKey = 'rateLimited';
      }

      const status = error?.status === 429 ? 429 : failureKey === 'registrationInviteInvalid' ? 403 : 400;
      return new Response(
        JSON.stringify({ error: failureKey }),
        { status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // The profile is created by the handle_new_user trigger. No upsert here:
    // for an address that already has an account, Supabase answers with that
    // account (without identities) instead of an error, so writing would
    // rename someone else's profile.
    if (!data.session) return lookInInbox();

    return new Response(
      JSON.stringify({ success: true, redirect: next }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    console.error('[Auth Register] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({ error: 'serverError' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
