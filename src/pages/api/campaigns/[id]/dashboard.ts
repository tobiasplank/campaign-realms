/**
 * Campaign dashboard (plan documentation/20261211_plan_campaign_dashboard_modules.md, section 2).
 *
 * GET   open items of the "Needs you" zone as plaintext ids (RLS applies;
 *       DM roles get party requests, unapproved characters and answered
 *       proposals, players the proposals sent to their characters)
 * POST  records a dashboard visit and returns the start of the "since your
 *       last visit" window (null on the first visit)
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { loadCampaignAttention } from '../../../../lib/campaign/players';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { isCampaignDm } from '../../../../lib/rbac';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const [{ data: campaign }, { data: member }] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (!campaign || (!member && campaign.owner_id !== userId)) return contentError('notFound', 404, locale);
  const role = campaign.owner_id === userId ? 'owner' : toCampaignRole(member?.role);

  try {
    const attention = await loadCampaignAttention(supabase, campaignId, userId, isCampaignDm(role));
    return json({ success: true, attention });
  } catch (err) {
    console.error('[dashboard] Loading open items failed:', err);
    return contentError('loadFailed', 500, locale);
  }
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const { data, error } = await supabase.rpc('mark_campaign_visit', { p_campaign_id: campaignId });
  if (error) {
    if (error.code === '42501') return contentError('notFound', 404, locale);
    console.error('[dashboard] Recording the visit failed:', error.code, error.message);
    return contentError('saveFailed', 500, locale);
  }
  return json({ success: true, since: data ?? null });
};
