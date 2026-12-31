/**
 * GET /api/admin/users?q=: accounts with flags whose name or address contains
 * the words (at most 100), for platform admins.
 */
import type { APIRoute } from 'astro';
import { loadAdminUsers } from '../../../../lib/admin/lists';
import { apiError } from '../../../../lib/api/errors';
import { adminRequest } from '../../../../lib/auth/admin';
import { json } from '../../../../lib/http';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const users = await loadAdminUsers(gate.db, url.searchParams.get('q')?.trim() ?? '');
  return users ? json({ success: true, users }) : apiError(gate.locale, 'api.admin.loadFailed', 500);
};
