/**
 * POST /api/admin/campaigns/unsuspend: lifts a campaign suspension, logged in
 * the audit log.
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';
import { hasOnly, isObject, isUuid } from '../../../../lib/validate';
import { readJsonOrNull } from '../../../../lib/http';

export const POST: APIRoute = async ({ request, locals }) => {
  const gate = await adminRequest(locals);
  if (!gate.ok) return gate.response;
  const { db, userId } = gate;

  try {
    const body = await readJsonOrNull(request);
    const rawId = isObject(body) && hasOnly(body, ['campaignId']) ? body.campaignId : null;
    const campaignId = isUuid(rawId) ? rawId : '';

    if (!campaignId) {
      return new Response(
        JSON.stringify({ success: false, error: 'missingFields', message: locals.t('api.missingFields') }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: campaign, error: fetchErr } = await db
      .from('campaigns')
      .select('id, title, owner_id')
      .eq('id', campaignId)
      .maybeSingle();

    if (fetchErr || !campaign) {
      return new Response(
        JSON.stringify({ success: false, error: 'campaignNotFound', message: locals.t('api.admin.campaignNotFound') }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { error: updateErr } = await db
      .from('campaigns')
      .update({
        is_suspended: false,
        suspension_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', campaignId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ success: false, error: 'unsuspendFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Audit log
    await logAdminAction({
      adminId: userId,
      action: 'campaign_unsuspended',
      targetType: 'campaign',
      targetId: campaignId,
      metadata: {
        campaign_title: campaign.title,
        owner_id: campaign.owner_id,
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, message: locals.t('api.admin.unsuspended') }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
