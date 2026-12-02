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
    const newIsAdmin = Boolean(body.isAdmin);

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Self-demotion protection
    if (targetUserId === locals.user.id && !newIsAdmin) {
      return new Response(
        JSON.stringify({ error: 'cannotDemoteSelf', message: 'You cannot revoke your own administrative status.' }),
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

    // Edge Case: Last remaining admin demotion protection
    if (!newIsAdmin && targetProfile.is_admin) {
      const { data: adminProfiles } = await db
        .from('profiles')
        .select('id')
        .eq('is_admin', true)
        .eq('is_banned', false);

      if (adminProfiles && adminProfiles.length <= 1) {
        return new Response(
          JSON.stringify({ error: 'cannotDemoteLastAdmin', message: 'Cannot demote the last remaining active administrator.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // Update in profiles table
    const { error: updateErr } = await db
      .from('profiles')
      .update({
        is_admin: newIsAdmin,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ error: 'updateFailed', details: updateErr.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Sync app_metadata in Auth if service role is available
    if (serviceClient) {
      try {
        await serviceClient.auth.admin.updateUserById(targetUserId, {
          app_metadata: { is_admin: newIsAdmin },
        });
      } catch (authSyncErr: any) {
        console.warn('[Admin Toggle] Auth metadata sync notice:', authSyncErr?.message);
      }
    }

    // Audit log
    await logAdminAction({
      adminId: locals.user.id,
      action: newIsAdmin ? 'admin_promoted' : 'admin_demoted',
      targetType: 'user',
      targetId: targetUserId,
      metadata: {
        target_username: targetProfile.username,
        target_email: targetProfile.email,
        new_is_admin: newIsAdmin,
      },
      ipAddress: getClientIp(request),
      client: serviceClient,
    });

    return new Response(
      JSON.stringify({ success: true, isAdmin: newIsAdmin }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
