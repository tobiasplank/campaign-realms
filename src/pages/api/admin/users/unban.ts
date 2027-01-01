/**
 * POST /api/admin/users/unban: lifts a ban, logged in the audit log.
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';
import { errorCode } from '../../../../lib/api/errors';
import { hasOnly, isObject, isUuid } from '../../../../lib/validate';
import { readJsonOrNull } from '../../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await readJsonOrNull(request);
    const rawId = isObject(body) && hasOnly(body, ['userId']) ? body.userId : null;
    const targetUserId = isUuid(rawId) ? rawId : '';

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ success: false, error: 'missingFields', message: locals.t('api.missingFields') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: targetProfile, error: profileErr } = await db
      .from('profiles')
      .select('id, username, is_admin, is_banned, closing_begun_at')
      .eq('id', targetUserId)
      .is('deleted_at', null)
      .maybeSingle();

    if (profileErr || !targetProfile) {
      return new Response(
        JSON.stringify({ success: false, error: 'userNotFound', message: locals.t('api.admin.userNotFound') }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Suspended because it is being deleted: nothing brings it back
    if (targetProfile.closing_begun_at !== null) {
      return new Response(
        JSON.stringify({ success: false, error: 'unbanFailed', message: locals.t('closing.errors.tooLate') }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // First the sign-in service: an account must not look free and still be refused there
    const { error: authError } = await db.auth.admin.updateUserById(targetUserId, { ban_duration: 'none' });
    if (authError) {
      console.error('[Admin Unban] Lifting the ban failed:', errorCode(authError));
      return new Response(
        JSON.stringify({ success: false, error: 'unbanFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { error: updateErr } = await db
      .from('profiles')
      .update({
        is_banned: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetUserId)
      .is('closing_begun_at', null);

    if (updateErr) {
      return new Response(
        JSON.stringify({ success: false, error: 'unbanFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Audit log
    await logAdminAction({
      adminId: userId,
      action: 'user_unbanned',
      targetType: 'user',
      targetId: targetUserId,
      metadata: {
        target_username: targetProfile.username,
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, message: locals.t('api.admin.unbanned') }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
