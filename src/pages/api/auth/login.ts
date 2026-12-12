import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { safeRedirectPath } from '../../../lib/http';
import { afterLoginPath } from '../../../lib/auth/vaultOnboarding';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    let identifier = '';
    let password = '';
    let redirectTarget: string | null = null;

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await request.json();
      identifier = (body.identifier || '').trim();
      password = body.password || '';
      redirectTarget = typeof body.redirect === 'string' ? body.redirect : null;
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      identifier = (formData.get('identifier')?.toString() || '').trim();
      password = formData.get('password')?.toString() || '';
      redirectTarget = formData.get('redirect')?.toString() ?? null;
    }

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
        JSON.stringify({ error: 'passwordAuthDisabled', message: 'Password authentication is currently disabled.' }),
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
        if (lookupError) console.warn('[Auth Login] Username lookup failed:', lookupError.message);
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
      return new Response(
        JSON.stringify({ error: 'invalidCredentials' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Sync profile record in profiles table to ensure future username lookups succeed
    const finalUsername =
      data.user.user_metadata?.username ||
      (!isEmail ? identifier : data.user.email?.split('@')[0]);

    let isMfaEnabled = Boolean(data.user.user_metadata?.mfa_enabled);
    let isBanned = false;
    let isAdmin = Boolean(data.user.app_metadata?.is_admin || data.user.user_metadata?.is_admin);

    if (finalUsername && data.user.email) {
      try {
        const dbClient = serviceClient || locals.supabase;
        const { data: prof } = await dbClient
          .from('profiles')
          .select('mfa_enabled, is_banned, is_admin')
          .eq('id', data.user.id)
          .maybeSingle();

        if (prof) {
          if (typeof prof.mfa_enabled === 'boolean') isMfaEnabled = prof.mfa_enabled;
          if (typeof prof.is_banned === 'boolean') isBanned = prof.is_banned;
          if (typeof prof.is_admin === 'boolean') isAdmin = prof.is_admin;
        }

        await dbClient.from('profiles').upsert({
          id: data.user.id,
          username: finalUsername,
        });
      } catch {
        // Non-blocking sync
      }
    }

    // Check if user is banned
    if (isBanned) {
      await locals.supabase.auth.signOut();
      return new Response(
        JSON.stringify({
          error: 'userBanned',
          message: 'Your account has been suspended by a realm administrator.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if auth is disabled for non-admins
    if (!settings.auth_enabled && !isAdmin) {
      await locals.supabase.auth.signOut();
      return new Response(
        JSON.stringify({
          error: 'authDisabled',
          message: 'Authentication is temporarily disabled by realm administrators.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check Authenticator Assurance Level (AAL) or enrolled factors
    try {
      const { data: aalData } = await locals.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalData && (aalData.nextLevel === 'aal2' || isMfaEnabled)) {
        isMfaEnabled = true;
      }
    } catch {
      // Fallback to metadata / profile
    }

    if (isMfaEnabled) {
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
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
