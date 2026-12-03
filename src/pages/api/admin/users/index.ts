import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../../lib/supabase';

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || locals.supabase;

  const searchQuery = url.searchParams.get('q')?.trim() || '';

  try {
    // Email addresses live only in auth.users; admin_list_users joins them for the service role.
    const { data: users, error } = serviceClient
      ? await serviceClient.rpc('admin_list_users', { p_query: searchQuery || undefined, p_limit: 100 })
      : await db
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_admin, is_banned, mfa_enabled, created_at, updated_at')
          .order('created_at', { ascending: false })
          .limit(100);

    if (error) {
      return new Response(
        JSON.stringify({ error: 'fetchFailed', details: error.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ users: users || [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
