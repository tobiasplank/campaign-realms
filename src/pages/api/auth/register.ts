import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { safeRedirectPath } from '../../../lib/http';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import { isInviteCode, normalizeInviteCode } from '../../../lib/campaign/invites';

export const POST: APIRoute = async ({ request, locals, url }) => {
  try {
    let email = '';
    let username = '';
    let password = '';
    let redirectTarget: string | null = null;
    let inviteInput = '';

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await request.json();
      email = (body.email || '').trim().toLowerCase();
      username = (body.username || '').trim();
      password = body.password || '';
      redirectTarget = typeof body.redirect === 'string' ? body.redirect : null;
      inviteInput = typeof body.invite === 'string' ? body.invite : '';
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      email = (formData.get('email')?.toString() || '').trim().toLowerCase();
      username = (formData.get('username')?.toString() || '').trim();
      password = formData.get('password')?.toString() || '';
      redirectTarget = formData.get('redirect')?.toString() ?? null;
      inviteInput = formData.get('invite')?.toString() ?? '';
    }

    if (!email || !username || !password) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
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
        JSON.stringify({ error: 'authDisabled', message: 'Authentication is temporarily disabled by realm administrators.' }),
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

    // Check if username is already claimed in profiles table or user metadata
    let usernameExists = false;
    try {
      const { data: existingUser } = await dbClient
        .from('profiles')
        .select('id')
        .ilike('username', username)
        .maybeSingle();

      if (existingUser) {
        usernameExists = true;
      }
    } catch {
      // Ignore if profiles table is protected or not accessible
    }

    if (!usernameExists && serviceClient) {
      try {
        const { data: usersData } = await serviceClient.auth.admin.listUsers({ perPage: 1000 });
        const match = usersData?.users?.find((u) => {
          const metaUsername = u.user_metadata?.username || u.user_metadata?.user_name;
          return typeof metaUsername === 'string' && metaUsername.toLowerCase() === username.toLowerCase();
        });
        if (match) {
          usernameExists = true;
        }
      } catch {
        // Ignore
      }
    }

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
    const { data, error } = await locals.supabase.auth.signUp({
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
    });

    if (error || !data.user) {
      // Status, code and message only; never the address or the password
      console.error('[Auth Register] Sign-up failed:', error?.status ?? 'no status', error?.code ?? 'no code', error?.message ?? 'no user returned');
      let errorCode = 'unknownError';
      const msg = error?.message?.toLowerCase() || '';
      if (msg.includes('registration_invite_required') || (inviteCode && msg.includes('database error saving new user'))) {
        // Hook rejection, or the last use was taken by a parallel sign-up
        errorCode = 'registrationInviteInvalid';
      } else if (msg.includes('already registered') || msg.includes('unique')) {
        errorCode = 'emailAlreadyInUse';
      } else if (error?.status === 429) {
        errorCode = 'rateLimited';
      }

      const status = error?.status === 429 ? 429 : errorCode === 'registrationInviteInvalid' ? 403 : 400;
      return new Response(
        JSON.stringify({ error: errorCode }),
        { status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // The profile is created by the handle_new_user trigger. No upsert here:
    // for an address that already has an account, Supabase answers with that
    // account (without identities) instead of an error, so writing would
    // rename someone else's profile.
    if (!data.session) {
      // Same answer for new and existing addresses, so it reveals nothing
      return new Response(JSON.stringify({ success: true, confirmationRequired: true, redirect: next }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ success: true, redirect: next }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    console.error('[Auth Register] Unexpected error:', err instanceof Error ? err.message : err);
    return new Response(
      JSON.stringify({ error: 'serverError' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
