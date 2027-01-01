/**
 * POST /api/admin/users/toggle-admin: grants or removes the platform admin
 * flag (never on oneself), logged in the audit log.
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
    const input = isObject(body) && hasOnly(body, ['userId', 'isAdmin']) && typeof body.isAdmin === 'boolean' ? body : null;
    const rawId = input?.userId;
    const targetUserId = isUuid(rawId) ? rawId : '';
    const newIsAdmin = input?.isAdmin === true;

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ success: false, error: 'missingFields', message: locals.t('api.missingFields') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Edge Case: Self-demotion protection
    if (targetUserId === userId && !newIsAdmin) {
      return new Response(
        JSON.stringify({ success: false, error: 'cannotDemoteSelf', message: locals.t('api.admin.cannotDemoteSelf') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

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

    // Edge Case: Last remaining admin demotion protection
    if (!newIsAdmin && targetProfile.is_admin) {
      const { data: adminProfiles, error: adminsErr } = await db
        .from('profiles')
        .select('id')
        .eq('is_admin', true)
        .eq('is_banned', false)
        .is('closing_since', null);

      if (adminsErr) {
        return new Response(
          JSON.stringify({ success: false, error: 'updateFailed', message: locals.t('api.admin.saveFailed') }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (adminProfiles.length <= 1) {
        return new Response(
          JSON.stringify({ success: false, error: 'cannotDemoteLastAdmin', message: locals.t('api.admin.cannotDemoteLastAdmin') }),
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
        JSON.stringify({ success: false, error: 'updateFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Sync app_metadata in Auth
    const { error: authSyncError } = await db.auth.admin.updateUserById(targetUserId, {
      app_metadata: { is_admin: newIsAdmin },
    });
    if (authSyncError) console.warn('[Admin Toggle] Auth metadata sync failed:', errorCode(authSyncError));

    // Audit log
    await logAdminAction({
      adminId: userId,
      action: newIsAdmin ? 'admin_promoted' : 'admin_demoted',
      targetType: 'user',
      targetId: targetUserId,
      metadata: {
        target_username: targetProfile.username,
        new_is_admin: newIsAdmin,
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, isAdmin: newIsAdmin }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
