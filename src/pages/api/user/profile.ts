import type { APIRoute } from 'astro';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import type { TablesUpdate } from '../../../types/database.types';

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  // Authenticate user
  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !currentUser) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Unauthenticated. Please sign in to update your profile.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await context.request.json();
    const { username, displayName, email, currentPassword } = body;

    const trimmedUsername = typeof username === 'string' ? username.trim() : undefined;
    const trimmedDisplayName = typeof displayName === 'string' ? displayName.trim() : undefined;
    const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : undefined;

    // 1. Validate Username if provided
    if (trimmedUsername !== undefined) {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 24) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Username must be between 3 and 24 characters.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (!/^[a-zA-Z0-9_-]+$/.test(trimmedUsername)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Username may only contain letters, numbers, hyphens, and underscores.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Check username uniqueness
      const serviceClient = createSupabaseServiceClient();
      const clientToCheck = serviceClient || supabase;

      const { data: existingUser, error: checkError } = await clientToCheck
        .from('profiles')
        .select('id')
        .ilike('username', trimmedUsername)
        .neq('id', currentUser.id)
        .maybeSingle();

      if (!checkError && existingUser) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'This adventurer username is already taken.',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // 2. Validate Display Name if provided
    if (trimmedDisplayName !== undefined) {
      if (trimmedDisplayName.length < 1 || trimmedDisplayName.length > 32) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Display name must be between 1 and 32 characters.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // 3. Handle Email Change if provided and different
    const isEmailChanging = trimmedEmail && trimmedEmail !== currentUser.email?.toLowerCase();
    if (isEmailChanging) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Please enter a valid email address.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (!currentPassword) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Current password is required to change your email address.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Verify current password by attempting a credential check
      if (currentUser.email) {
        const { error: verifyPassError } = await supabase.auth.signInWithPassword({
          email: currentUser.email,
          password: currentPassword,
        });

        if (verifyPassError) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Invalid current password. Email change aborted.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      // Check if email already used
      const serviceClient = createSupabaseServiceClient();
      const clientToCheck = serviceClient || supabase;

      const { data: existingEmailUser } = await clientToCheck
        .from('profiles')
        .select('id')
        .eq('email', trimmedEmail)
        .neq('id', currentUser.id)
        .maybeSingle();

      if (existingEmailUser) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'This email address is already registered to another account.',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Update email in Auth
      if (serviceClient) {
        // Direct update in dev/SSR mode without confirmation link delays
        const { error: adminUpdateError } = await serviceClient.auth.admin.updateUserById(
          currentUser.id,
          {
            email: trimmedEmail,
            email_confirm: true,
          }
        );

        if (adminUpdateError) {
          console.error('[Profile API] Admin email update error:', adminUpdateError);
        }
      } else {
        const { error: userUpdateError } = await supabase.auth.updateUser({
          email: trimmedEmail,
        });

        if (userUpdateError) {
          console.error('[Profile API] User email update error:', userUpdateError);
        }
      }
    }

    // 4. Update profiles table
    const profileUpdates: TablesUpdate<'profiles'> = {
      updated_at: new Date().toISOString(),
    };

    if (trimmedUsername !== undefined) profileUpdates.username = trimmedUsername;
    if (trimmedDisplayName !== undefined) profileUpdates.display_name = trimmedDisplayName;
    if (isEmailChanging && trimmedEmail) profileUpdates.email = trimmedEmail;

    const serviceClient = createSupabaseServiceClient();
    const updateClient = serviceClient || supabase;

    const { error: profileError } = await updateClient
      .from('profiles')
      .update(profileUpdates)
      .eq('id', currentUser.id);

    if (profileError) {
      console.error('[Profile API] Profiles update error:', profileError);
    }

    // 5. Update user_metadata in Auth
    const metadataUpdates: Record<string, any> = {};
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
      await supabase.auth.updateUser({
        data: metadataUpdates,
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Profile updated successfully.',
        user: {
          id: currentUser.id,
          username: trimmedUsername || currentUser.user_metadata?.username,
          displayName: trimmedDisplayName || currentUser.user_metadata?.display_name,
          email: isEmailChanging && trimmedEmail ? trimmedEmail : currentUser.email,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[Profile API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'An unexpected error occurred while updating your profile.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
