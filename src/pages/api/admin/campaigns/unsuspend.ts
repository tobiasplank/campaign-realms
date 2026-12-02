import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { logAdminAction, getClientIp } from '../../../../lib/audit';

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user?.isAdmin) {
    return new Response(
      JSON.stringify({ error: 'forbidden' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await request.json();
    const campaignId = body.campaignId?.trim();

    if (!campaignId) {
      return new Response(
        JSON.stringify({ error: 'missingFields' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const serviceClient = createSupabaseServiceClient();
    const db = serviceClient || locals.supabase;

    const { data: campaign, error: fetchErr } = await db
      .from('campaigns')
      .select('id, title, owner_id')
      .eq('id', campaignId)
      .maybeSingle();

    if (fetchErr || !campaign) {
      return new Response(
        JSON.stringify({ error: 'campaignNotFound' }),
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
        JSON.stringify({ error: 'unsuspendFailed', details: updateErr.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Audit log
    await logAdminAction({
      adminId: locals.user.id,
      action: 'campaign_unsuspended',
      targetType: 'campaign',
      targetId: campaignId,
      metadata: {
        campaign_title: campaign.title,
        owner_id: campaign.owner_id,
      },
      ipAddress: getClientIp(request),
      client: serviceClient,
    });

    return new Response(
      JSON.stringify({ success: true, message: 'Campaign unsuspended successfully' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'serverError', details: err?.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
