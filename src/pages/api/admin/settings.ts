import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getSystemSettings, invalidateSettingsCache } from '../../../lib/settings';
import { logAdminAction, getClientIp } from '../../../lib/audit';

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const serviceClient = createSupabaseServiceClient();
  const db = serviceClient || locals.supabase;
  const settings = await getSystemSettings(db, true);

  return new Response(JSON.stringify({ settings }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await request.json();
    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || locals.supabase;

    // Get current settings first for diff in audit log
    const currentSettings = await getSystemSettings(db, true);

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
      updated_by: locals.user.id,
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
        JSON.stringify({ error: 'updateFailed', details: error.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    invalidateSettingsCache();

    // Log admin audit entry
    await logAdminAction({
      adminId: locals.user.id,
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
      client: serviceClient,
    });

    return new Response(
      JSON.stringify({ success: true, settings: updated }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
