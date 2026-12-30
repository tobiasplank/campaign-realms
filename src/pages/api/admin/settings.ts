/**
 * GET/POST /api/admin/settings: platform settings (maintenance, registration,
 * kill switches) for platform admins, logged in the audit log.
 */
import type { APIRoute } from 'astro';
import { changedSettings, SETTING_SWITCHES } from '../../../lib/admin/settings';
import { adminRequest } from '../../../lib/auth/admin';
import { getSystemSettings, invalidateSettingsCache } from '../../../lib/settings';
import { logAdminAction, getClientIp } from '../../../lib/audit';
import { hasOnly, isObject } from '../../../lib/validate';
import { readJsonOrNull } from '../../../lib/http';
import type { TablesUpdate } from '../../../types/database.types';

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

/** Longest maintenance notice shown on the maintenance page */
const MAINTENANCE_MESSAGE_MAX = 500;

/** The changed settings, or null when there are none, a key is unknown or a value has the wrong type or size */
function parseSettingsInput(body: unknown): TablesUpdate<'system_settings'> | null {
  if (!isObject(body) || !hasOnly(body, [...SETTING_SWITCHES, 'maintenance_message'])) return null;
  const update: TablesUpdate<'system_settings'> = {};
  for (const flag of SETTING_SWITCHES) {
    const value = body[flag];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') return null;
    update[flag] = value;
  }
  const message = body.maintenance_message;
  if (message !== undefined) {
    if (message !== null && (typeof message !== 'string' || message.length > MAINTENANCE_MESSAGE_MAX)) return null;
    update.maintenance_message = message?.trim() || null;
  }
  return Object.keys(update).length > 0 ? update : null;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const updatePayload = parseSettingsInput(await readJsonOrNull(request));
    if (!updatePayload) {
      return new Response(
        JSON.stringify({ success: false, error: 'invalidRequest', message: locals.t('api.invalidRequest') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Read here and not through getSystemSettings, whose defaults would stand in for a failed read
    const { data: previous } = await db.from('system_settings').select('*').eq('id', 1).maybeSingle();

    const { data: updated, error } = await db
      .from('system_settings')
      .upsert({
        id: 1,
        ...updatePayload,
        updated_at: new Date().toISOString(),
        updated_by: userId,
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

    const changes = changedSettings(previous, updated);
    if (changes) {
      await logAdminAction({
        adminId: userId,
        action: 'update_system_settings',
        targetType: 'system',
        targetId: '1',
        metadata: changes,
        ipAddress: getClientIp(request),
        client: db,
      });
    }

    return new Response(
      JSON.stringify({ success: true, settings: updated }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
