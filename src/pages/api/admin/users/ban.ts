/**
 * POST /api/admin/users/ban: bans an account and ends its sessions, logged in
 * the audit log.
 */
import type { APIRoute } from 'astro';
import { forgetTrust } from '../../../../lib/auth/trustedDevices';
import { adminRequest, BAN_FOREVER } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';
import { errorCode } from '../../../../lib/api/errors';
import { closeStreamsOf } from '../../../../lib/realtime/openStreams';
import { hasOnly, isObject, isText, isUuid } from '../../../../lib/validate';
import { readJsonOrNull } from '../../../../lib/http';

/** Longest reason stored in the audit log */
const REASON_MAX = 500;

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await readJsonOrNull(request);
    const input = isObject(body) && hasOnly(body, ['userId', 'reason']) ? body : null;
    const rawId = input?.userId;
    const rawReason = input?.reason;
    const validReason = rawReason === undefined || rawReason === '' || isText(rawReason, REASON_MAX);
    const targetUserId = isUuid(rawId) && validReason ? rawId : '';
    const reason = isText(rawReason, REASON_MAX) ? rawReason.trim() : locals.t('admin.messages.banReasonDefault');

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
      .is('deleted_at', null)
      .maybeSingle();

    if (profileErr || !targetProfile) {
      return new Response(
        JSON.stringify({ success: false, error: 'userNotFound', message: locals.t('api.admin.userNotFound') }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Protect last remaining admin from being banned
    if (targetProfile.is_admin) {
      const { data: adminProfiles, error: adminsErr } = await db
        .from('profiles')
        .select('id')
        .eq('is_admin', true)
        .eq('is_banned', false);

      if (adminsErr) {
        return new Response(
          JSON.stringify({ success: false, error: 'banFailed', message: locals.t('api.admin.saveFailed') }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (adminProfiles.length <= 1) {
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
        // An account that is closing stays suspended when its deletion is taken back
        banned_before_closing: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ success: false, error: 'banFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // The profile flag stops every request from here on; the sign-in service
    // also stops renewing the account's sessions, and open live streams end now
    const { error: authError } = await db.auth.admin.updateUserById(targetUserId, { ban_duration: BAN_FOREVER });
    if (authError) console.error('[Admin Ban] Ending the sessions failed:', errorCode(authError));
    await forgetTrust(targetUserId);
    closeStreamsOf(targetUserId);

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
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
