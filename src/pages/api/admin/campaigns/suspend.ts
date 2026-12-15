/**
 * POST /api/admin/campaigns/suspend: suspends a campaign with a reason, logged
 * in the audit log.
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../../lib/auth/admin';
import { logAdminAction, getClientIp } from '../../../../lib/audit';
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
    const input = isObject(body) && hasOnly(body, ['campaignId', 'reason']) ? body : null;
    const rawId = input?.campaignId;
    const rawReason = input?.reason;
    const validReason = rawReason === undefined || rawReason === '' || isText(rawReason, REASON_MAX);
    const campaignId = isUuid(rawId) && validReason ? rawId : '';
    const reason = isText(rawReason, REASON_MAX) ? rawReason.trim() : locals.t('admin.messages.suspendReasonDefault');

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
        is_suspended: true,
        suspension_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', campaignId);

    if (updateErr) {
      return new Response(
        JSON.stringify({ success: false, error: 'suspendFailed', message: locals.t('api.admin.saveFailed') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Audit log
    await logAdminAction({
      adminId: userId,
      action: 'campaign_suspended',
      targetType: 'campaign',
      targetId: campaignId,
      metadata: {
        campaign_title: campaign.title,
        owner_id: campaign.owner_id,
        reason,
      },
      ipAddress: getClientIp(request),
      client: db,
    });

    return new Response(
      JSON.stringify({ success: true, message: locals.t('api.admin.suspended') }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'serverError', message: locals.t('api.serverError') }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
