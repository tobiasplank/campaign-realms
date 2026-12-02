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
    let query = db
      .from('profiles')
      .select('id, username, display_name, email, avatar_url, is_admin, is_banned, mfa_enabled, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (searchQuery) {
      query = query.or(`username.ilike.%${searchQuery}%,email.ilike.%${searchQuery}%,display_name.ilike.%${searchQuery}%`);
    }

    const { data: users, error } = await query;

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
