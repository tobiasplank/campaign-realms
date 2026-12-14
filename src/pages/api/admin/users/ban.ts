import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await request.json();
    const targetUserId = body.userId?.trim();
    const reason = (body.reason || 'Violation of realm rules').trim();

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Self-lockout prevention
    if (targetUserId === userId) {
      return new Response(
        JSON.stringify({ error: 'cannotBanSelf', message: 'You cannot ban your own administrative account.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Fetch target user profile
    const { data: targetProfile, error: profileErr } = await db
      .from('profiles')
      .select('id, username, is_admin, is_banned')
      .eq('id', targetUserId)
      .maybeSingle();

    if (profileErr || !targetProfile) {
      return new Response(
        JSON.stringify({ error: 'userNotFound' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Protect last remaining admin from being banned
    if (targetProfile.is_admin) {
      const { data: adminProfiles } = await db
        .from('profiles')
        .select('id')
        .eq('is_admin', true)
        .eq('is_banned', false);

      if (adminProfiles && adminProfiles.length <= 1) {
        return new Response(
          JSON.stringify({ error: 'cannotBanLastAdmin', message: 'Cannot ban the last remaining active administrator.' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // Execute Ban
    const { error: updateErr } = await db
      .from('profiles')
      .update({
        is_banned: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ error: 'banFailed', details: updateErr.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Revoke sessions globally
    try {
      await db.auth.admin.signOut(targetUserId, 'global');
    } catch (signOutErr: any) {
      console.warn('[Admin Ban] Session signout notice:', signOutErr?.message);
    }

    // Audit log
    await logAdminAction({
      adminId: userId,
      action: 'user_banned',
      targetType: 'user',
      targetId: targetUserId,
      metadata: {
        target_username: targetProfile.username,
        reason,
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, message: 'User banned successfully' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
