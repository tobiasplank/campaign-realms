/**
 * GET /api/admin/audit-logs: the admin audit log with actor names, for
 * platform admins.
 */
import type { APIRoute } from 'astro';
import { errorCode } from '../../../lib/api/errors';
import { adminRequest } from '../../../lib/auth/admin';

export const GET: APIRoute = async ({ locals, url }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;

  const limit = Math.min(Number(url.searchParams.get('limit')) || 50, 100);
  const targetType = url.searchParams.get('targetType')?.trim();

  try {
    let query = db
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (targetType) {
      query = query.eq('target_type', targetType);
    }

    const { data: logs, error } = await query;

    if (error) {
      return new Response(
        JSON.stringify({ success: false, error: 'fetchFailed', message: locals.t('api.admin.loadFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Enrich logs with admin usernames
    const adminIds = Array.from(new Set((logs || []).map((l) => l.admin_id)));
    const adminsMap = new Map<string, string>();

    if (adminIds.length > 0) {
      const { data: admins } = await db
        .from('profiles')
        .select('id, username, display_name')
        .in('id', adminIds);

      if (admins) {
        admins.forEach((a) => {
          adminsMap.set(a.id, a.display_name || a.username || locals.t('api.admin.systemAdmin'));
        });
      }
    }

    const enrichedLogs = (logs || []).map((l) => ({
      ...l,
      admin_name: adminsMap.get(l.admin_id) || locals.t('api.admin.systemAdmin'),
    }));

    return new Response(
      JSON.stringify({ logs: enrichedLogs }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[Admin audit logs] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
