/**
 * POST /api/user/profile: changes the user's public name and avatar (the only
 * profile columns users may write, [DB-1]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseAnonClient, createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { json, readJsonOrNull } from '../../../lib/http';
import { escapeLike, hasOnly, isObject } from '../../../lib/validate';
import { IN_SETTINGS, takeGuess } from '../../../lib/auth/guessLimit';
import { readSessionAssurance } from '../../../lib/auth/mfaGate';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { confirmRedirectUrl } from '../../../lib/auth/confirm';
import type { TablesUpdate } from '../../../types/database.types';
import { logApiError, errorCode } from '../../../lib/api/errors';

/** Error codes map to settings.account.profileErrors in the i18n dictionaries */
const fail = (error: string, status: number) => json({ success: false, error }, status);

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  // Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return fail('unauthenticated', 401);
  }

  try {
    const body = await readJsonOrNull(context.request);
    if (!isObject(body) || !hasOnly(body, ['username', 'displayName', 'email', 'currentPassword'])) {
      return fail('failed', 400);
    }
    const textOf = (value: unknown): string | undefined =>
      typeof value === 'string' && value.length <= 1024 ? value : undefined;
    const trimmedUsername = textOf(body.username)?.trim();
    const trimmedDisplayName = textOf(body.displayName)?.trim();
    const trimmedEmail = textOf(body.email)?.trim().toLowerCase();
    const currentPassword = textOf(body.currentPassword) ?? '';

    // 1. Validate Username if provided
    if (trimmedUsername !== undefined) {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 24) {
        return fail('usernameLength', 400);
      }

      if (!/^[a-zA-Z0-9_-]+$/.test(trimmedUsername)) {
        return fail('usernameCharacters', 400);
      }

      // Check username uniqueness
      const serviceClient = createSupabaseServiceClient();
      const clientToCheck = serviceClient || supabase;

      const { data: existingUser, error: checkError } = await clientToCheck
        .from('profiles')
        .select('id')
        .ilike('username', escapeLike(trimmedUsername))
        .neq('id', currentUser.id)
        .maybeSingle();

      if (!checkError && existingUser) {
        return fail('usernameTaken', 409);
      }
    }

    // 2. Validate Display Name if provided
    if (trimmedDisplayName !== undefined) {
      if (trimmedDisplayName.length < 1 || trimmedDisplayName.length > 32) {
        return fail('displayNameLength', 400);
      }
    }

    // 3. Handle Email Change if provided and different
    const isEmailChanging = trimmedEmail && trimmedEmail !== currentUser.email?.toLowerCase();
    if (isEmailChanging) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        return fail('emailInvalid', 400);
      }

      if (!currentPassword) {
        return fail('passwordRequired', 400);
      }

      // On a remembered device the sign-in service refuses a new address until the session has shown the app
      const assurance = await readSessionAssurance(supabase, currentUser);
      if (!assurance) return fail('failed', 503);
      if (assurance.next === 'aal2' && assurance.current !== 'aal2') return fail('mfaRequired', 401);

      // Verify the current password on a client that persists nothing, so the
      // check never replaces this session (and its second factor) in the cookies.
      if (currentUser.email) {
        const verifyClient = createSupabaseAnonClient();
        if (!verifyClient) return fail('failed', 500);
        const guess = takeGuess('password', currentUser.id, IN_SETTINGS);
        if (guess.refused) return fail('tooManyPasswords', 429);
        const { error: verifyPassError } = await verifyClient.auth.signInWithPassword({
          email: currentUser.email,
          password: currentPassword,
        });

        if (!verifyPassError) guess.right();
        else if (isUnclear(verifyPassError)) guess.unchecked();
        if (verifyPassError) {
          return fail('passwordInvalid', 403);
        }
      }

      // Update email in Auth (phase 13): Supabase sends confirmation links to
      // the old and the new address; the change takes effect once both are
      // confirmed. auth.users enforces uniqueness itself.
      const next = '/dashboard';
      const { error: emailError } = await supabase.auth.updateUser(
        { email: trimmedEmail },
        { emailRedirectTo: confirmRedirectUrl(context.url.origin, next) }
      );

      if (emailError) {
        const taken = emailError.code === 'email_exists' || /already (been )?registered/i.test(emailError.message);
        logApiError('profile', 'Changing the email failed', emailError);
        if (emailError.status === 429) return fail('rateLimited', 429);
        return fail(taken ? 'emailTaken' : 'emailFailed', taken ? 409 : 500);
      }
    }

    // 4. Update profiles table
    const profileUpdates: TablesUpdate<'profiles'> = {
      updated_at: new Date().toISOString(),
    };

    if (trimmedUsername !== undefined) profileUpdates.username = trimmedUsername;
    if (trimmedDisplayName !== undefined) profileUpdates.display_name = trimmedDisplayName;

    const serviceClient = createSupabaseServiceClient();
    const updateClient = serviceClient || supabase;

    const { error: profileError } = await updateClient
      .from('profiles')
      .update(profileUpdates)
      .eq('id', currentUser.id);

    if (profileError) {
      logApiError('profile', 'Saving the profile failed', profileError);
      // Unique index on the username: someone took it between the check and the update
      return profileError.code === '23505' ? fail('usernameTaken', 409) : fail('failed', 500);
    }

    // 5. Update user_metadata in Auth
    const metadataUpdates: Record<string, string> = {};
    if (trimmedUsername !== undefined) {
      metadataUpdates.username = trimmedUsername;
      metadataUpdates.user_name = trimmedUsername;
    }
    if (trimmedDisplayName !== undefined) {
      metadataUpdates.display_name = trimmedDisplayName;
      metadataUpdates.displayName = trimmedDisplayName;
      metadataUpdates.full_name = trimmedDisplayName;
    }

    if (Object.keys(metadataUpdates).length > 0) {
      const { error: metadataError } = await supabase.auth.updateUser({ data: metadataUpdates });
      if (metadataError) {
        logApiError('profile', 'Saving the account metadata failed', metadataError);
        return fail('failed', 500);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        emailPending: Boolean(isEmailChanging),
        user: {
          id: currentUser.id,
          username: trimmedUsername || currentUser.user_metadata?.username,
          displayName: trimmedDisplayName || currentUser.user_metadata?.display_name,
          // A changed address only counts once it is confirmed
          email: currentUser.email,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Profile API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({
        success: false,
        error: 'failed',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
