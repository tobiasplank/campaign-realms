import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || locals.supabase;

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
        JSON.stringify({ error: 'fetchFailed', details: error.message }),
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
          adminsMap.set(a.id, a.display_name || a.username || 'Admin');
        });
      }
    }

    const enrichedLogs = (logs || []).map((l) => ({
      ...l,
      admin_name: adminsMap.get(l.admin_id) || 'System Admin',
    }));

    return new Response(
      JSON.stringify({ logs: enrichedLogs }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
