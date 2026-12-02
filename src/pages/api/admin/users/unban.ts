import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { logAdminAction, getClientIp } from '../../../../lib/audit';

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await request.json();
    const targetUserId = body.userId?.trim();

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || locals.supabase;

    const { data: targetProfile, error: profileErr } = await db
      .from('profiles')
      .select('id, username, email, is_admin, is_banned')
      .eq('id', targetUserId)
      .maybeSingle();

    if (profileErr || !targetProfile) {
      return new Response(
        JSON.stringify({ error: 'userNotFound' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { error: updateErr } = await db
      .from('profiles')
      .update({
        is_banned: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ error: 'unbanFailed', details: updateErr.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Audit log
    await logAdminAction({
      adminId: locals.user.id,
      action: 'user_unbanned',
      targetType: 'user',
      targetId: targetUserId,
      metadata: {
        target_username: targetProfile.username,
        target_email: targetProfile.email,
      },
      ipAddress: getClientIp(request),
      client: serviceClient,
    });

    return new Response(
      JSON.stringify({ success: true, message: 'User unbanned successfully' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
