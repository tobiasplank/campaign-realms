/**
 * GET /api/admin/users: searchable user list (at most 100) with flags, for
 * platform admins.
 */
import type { APIRoute } from 'astro';
import { errorCode } from '../../../../lib/api/errors';
import { adminRequest } from '../../../../lib/auth/admin';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;

  const searchQuery = url.searchParams.get('q')?.trim() || '';

  try {
    // Email addresses live only in auth.users; admin_list_users joins them for the service role.
    const { data: users, error } = await db.rpc('admin_list_users', { p_query: searchQuery || undefined, p_limit: 100 });

    if (error) {
      return new Response(
        JSON.stringify({ success: false, error: 'fetchFailed', message: locals.t('api.admin.loadFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ users: users || [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Admin users] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
