import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings } from '../../../lib/settings';
import { safeRedirectPath } from '../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    let email = '';
    let username = '';
    let password = '';
    let redirectTarget: string | null = null;

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await request.json();
      email = (body.email || '').trim().toLowerCase();
      username = (body.username || '').trim();
      password = body.password || '';
      redirectTarget = typeof body.redirect === 'string' ? body.redirect : null;
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      email = (formData.get('email')?.toString() || '').trim().toLowerCase();
      username = (formData.get('username')?.toString() || '').trim();
      password = formData.get('password')?.toString() || '';
      redirectTarget = formData.get('redirect')?.toString() ?? null;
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

    if (!settings.registration_open) {
      return new Response(
        JSON.stringify({ error: 'registrationClosed', message: 'Registration of new adventurer accounts is currently closed.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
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

    // Register user via Supabase Auth
    const { data, error } = await locals.supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          username,
        },
      },
    });

    if (error || !data.user) {
      let errorCode = 'unknownError';
      const msg = error?.message?.toLowerCase() || '';
      if (msg.includes('already registered') || msg.includes('unique')) {
        errorCode = 'emailAlreadyInUse';
      }

      return new Response(
        JSON.stringify({ error: errorCode, details: error?.message }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Create profile record in profiles table
    try {
      await dbClient.from('profiles').upsert({
        id: data.user.id,
        username,
      });
    } catch (profileErr) {
      // Fallback: try via locals.supabase if serviceClient wasn't used
      if (serviceClient) {
        try {
          await locals.supabase.from('profiles').upsert({
            id: data.user.id,
            username,
          });
        } catch {
          // Profile creation handled by triggers or non-blocking
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        redirect: safeRedirectPath(redirectTarget),
        user: {
          id: data.user.id,
          email: data.user.email,
          username,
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
