import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';
import { errorCode } from '../../../../lib/api/errors';

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await request.json();
    const targetUserId = body.userId?.trim();
    const reason = (body.reason || locals.t('admin.messages.banReasonDefault')).trim();

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ success: false, error: 'missingFields', message: locals.t('api.missingFields') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Self-lockout prevention
    if (targetUserId === userId) {
      return new Response(
        JSON.stringify({ success: false, error: 'cannotBanSelf', message: locals.t('api.admin.cannotBanSelf') }),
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
        JSON.stringify({ success: false, error: 'userNotFound', message: locals.t('api.admin.userNotFound') }),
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
          JSON.stringify({ success: false, error: 'cannotBanLastAdmin', message: locals.t('api.admin.cannotBanLastAdmin') }),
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
        JSON.stringify({ success: false, error: 'banFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Revoke sessions globally
    try {
      await db.auth.admin.signOut(targetUserId, 'global');
    } catch (signOutErr: any) {
      console.warn('[Admin Ban] Session signout notice:', errorCode(signOutErr));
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
      JSON.stringify({ success: true, message: locals.t('api.admin.banned') }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
