/**
 * POST /api/admin/plan-limits: storage and ownership limits per user and
 * campaign, for platform admins.
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../lib/audit';
import { json, readJsonOrNull } from '../../../lib/http';
import { parsePlanLimitsInput, PLAN_LIMIT_FIELDS } from '../../../lib/storage/planLimits';

/**
 * Platform limits (plan_limits row 'free'). Admins only; writes need the
 * service role, because plan_limits has no write policy for users.
 * Lowering a limit never deletes data: existing content stays, only further
 * growth is rejected.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  const parsed = parsePlanLimitsInput(await readJsonOrNull(request));
  if (!parsed.ok) return json({ error: 'invalidLimits', field: parsed.field }, 400);
  if (Object.keys(parsed.values).length === 0) return json({ error: 'invalidLimits', field: null }, 400);

  const { data: previous } = await db.from('plan_limits').select('*').eq('plan', 'free').single();
  const { data: updated, error } = await db
    .from('plan_limits')
    .update(parsed.values)
    .eq('plan', 'free')
    .select('*')
    .single();
  if (error || !updated) return json({ error: 'updateFailed' }, 500);

  const changedKeys = PLAN_LIMIT_FIELDS.map((f) => f.key).filter((key) => previous?.[key] !== updated[key]);
  if (changedKeys.length > 0) {
    await logAdminAction({
      adminId: userId,
      action: 'update_plan_limits',
      targetType: 'system',
      targetId: 'plan_limits:free',
      metadata: {
        changes: Object.fromEntries(changedKeys.map((key) => [key, updated[key]])),
        previous: Object.fromEntries(changedKeys.map((key) => [key, previous?.[key] ?? null])),
      },
      ipAddress: getClientIp(request),
      client: db,
    });
  }

  return json({ success: true, limits: updated });
};
