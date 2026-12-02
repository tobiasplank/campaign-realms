import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    let identifier = '';
    let password = '';

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await request.json();
      identifier = (body.identifier || '').trim();
      password = body.password || '';
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      identifier = (formData.get('identifier')?.toString() || '').trim();
      password = formData.get('password')?.toString() || '';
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

    // If identifier is a username, resolve to email
    if (!isEmail) {
      let resolvedEmail: string | null = null;

      // 1. Try resolving via service role client (bypasses RLS on profiles)
      if (serviceClient) {
        try {
          const { data: profile, error: serviceProfileErr } = await serviceClient
            .from('profiles')
            .select('email')
            .ilike('username', identifier)
            .maybeSingle();

          if (profile?.email) {
            resolvedEmail = profile.email;
          } else if (serviceProfileErr) {
            console.warn('[Auth Login] Service client profiles lookup error:', serviceProfileErr.message);
          }
        } catch (e: any) {
          console.warn('[Auth Login] Service client lookup exception:', e?.message);
        }

        // 2. If not found in profiles, search in Supabase Auth user metadata
        if (!resolvedEmail) {
          try {
            const { data: usersData, error: adminListErr } = await serviceClient.auth.admin.listUsers({
              perPage: 1000,
            });

            if (adminListErr) {
              console.warn('[Auth Login] Admin listUsers error:', adminListErr.message);
            }

            const matchedUser = usersData?.users?.find((u) => {
              const metaUsername = u.user_metadata?.username || u.user_metadata?.user_name;
              return typeof metaUsername === 'string' && metaUsername.toLowerCase() === identifier.toLowerCase();
            });

            if (matchedUser?.email) {
              resolvedEmail = matchedUser.email;
            }
          } catch (e: any) {
            console.warn('[Auth Login] Admin listUsers exception:', e?.message);
          }
        }
      }

      // 3. Fallback: try RPC get_email_by_username if defined in Supabase
      if (!resolvedEmail) {
        try {
          const { data: rpcEmail, error: rpcErr } = await (locals.supabase as any).rpc('get_email_by_username', {
            p_username: identifier,
          });
          if (rpcEmail && typeof rpcEmail === 'string') {
            resolvedEmail = rpcEmail;
          } else if (rpcErr) {
            console.warn('[Auth Login] get_email_by_username RPC lookup notice:', rpcErr.message);
          }
        } catch (e: any) {
          console.warn('[Auth Login] RPC call exception:', e?.message);
        }
      }

      // 4. Fallback: try anon locals.supabase client
      if (!resolvedEmail) {
        try {
          const { data: profile, error: anonProfileErr } = await locals.supabase
            .from('profiles')
            .select('email')
            .ilike('username', identifier)
            .maybeSingle();

          if (profile?.email) {
            resolvedEmail = profile.email;
          } else if (anonProfileErr) {
            console.warn('[Auth Login] Anon client profiles lookup notice:', anonProfileErr.message);
          }
        } catch (e: any) {
          console.warn('[Auth Login] Anon client lookup exception:', e?.message);
        }
      }

      if (!resolvedEmail) {
        console.warn(`[Auth Login] Could not resolve username "${identifier}" to an email address. Ensure SUPABASE_SERVICE_ROLE_KEY is in .env or get_email_by_username is granted to anon.`);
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
      return new Response(
        JSON.stringify({
          error: 'invalidCredentials',
          details: error?.message,
        }),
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
          email: data.user.email,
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
          redirect: '/login/mfa',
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
        redirect: '/dashboard',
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
