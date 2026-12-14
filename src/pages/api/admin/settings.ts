import type { APIRoute } from 'astro';
import { adminRequest } from '../../../lib/auth/admin';
import { getSystemSettings, invalidateSettingsCache } from '../../../lib/settings';
import { logAdminAction, getClientIp } from '../../../lib/audit';

export const GET: APIRoute = async ({ locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db } = gate;
  const settings = await getSystemSettings(db, true);

  return new Response(JSON.stringify({ settings }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await request.json();

    // Get current settings first for diff in audit log
    const currentSettings = await getSystemSettings(db, true);

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
      updated_by: userId,
    };

    if (typeof body.maintenance_mode === 'boolean') {
      updatePayload.maintenance_mode = body.maintenance_mode;
    }
    if (typeof body.auth_enabled === 'boolean') {
      updatePayload.auth_enabled = body.auth_enabled;
    }
    if (typeof body.password_auth_allowed === 'boolean') {
      updatePayload.password_auth_allowed = body.password_auth_allowed;
    }
    if (typeof body.mfa_enforced_globally === 'boolean') {
      updatePayload.mfa_enforced_globally = body.mfa_enforced_globally;
    }
    if (typeof body.registration_open === 'boolean') {
      updatePayload.registration_open = body.registration_open;
    }
    if (typeof body.maintenance_message === 'string' || body.maintenance_message === null) {
      updatePayload.maintenance_message = body.maintenance_message ? body.maintenance_message.trim() : null;
    }

    const { data: updated, error } = await db
      .from('system_settings')
      .upsert({
        id: 1,
        ...updatePayload,
      })
      .select('*')
      .single();

    if (error) {
      return new Response(
        JSON.stringify({ success: false, error: 'updateFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    invalidateSettingsCache();

    // Log admin audit entry
    await logAdminAction({
      adminId: userId,
      action: 'update_system_settings',
      targetType: 'system',
      targetId: '1',
      metadata: {
        changes: updatePayload,
        previous: {
          maintenance_mode: currentSettings.maintenance_mode,
          auth_enabled: currentSettings.auth_enabled,
          password_auth_allowed: currentSettings.password_auth_allowed,
          mfa_enforced_globally: currentSettings.mfa_enforced_globally,
          registration_open: currentSettings.registration_open,
          maintenance_message: currentSettings.maintenance_message,
        },
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, settings: updated }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
