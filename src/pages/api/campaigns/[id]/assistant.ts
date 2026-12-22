/**
 * Assistant consent (plan 20261215_plan_claude_mcp_server.md, phase M0).
 *
 * GET               status: switched on, members, agreements, ready
 * POST { action }   'consent' / 'withdraw' for the reader themselves,
 *                   'enable' / 'disable' for owners and co-owners
 *                   (RPC set_campaign_assistant, which logs and clears the
 *                   agreements when switched off)
 *
 * Plaintext only: user ids, text versions and times.
 */
import type { APIRoute, APIContext } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { apiError, dbErrorResponse } from '../../../../lib/api/errors';
import { ASSISTANT_ACTIONS, ASSISTANT_CONSENT_VERSION, assistantEnabled, assistantStatus, type AssistantStatus } from '../../../../lib/campaign/assistant';
import { canManageCampaign } from '../../../../lib/rbac';
import { campaignRoleOf } from '../../../../lib/campaign/roles';

type Loaded = { status: AssistantStatus } | { error: Response };

async function loadStatus(request: ContentRequest): Promise<Loaded> {
  const { supabase, locale, campaignId, userId } = request;
  const [campaign, members, consents] = await Promise.all([
    supabase.from('campaigns').select('owner_id, module_settings').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    supabase.from('campaign_assistant_consents').select('user_id, version, created_at').eq('campaign_id', campaignId),
  ]);
  if (campaign.error || members.error || consents.error) return { error: dbErrorResponse(campaign.error ?? members.error ?? consents.error!, locale, 'assistant') };
  if (!campaign.data) return { error: apiError(locale, 'api.campaign.notFound', 404) };
  const own = members.data.find((member) => member.user_id === userId);
  const isOwner = campaign.data.owner_id === userId;
  if (!isOwner && !own) return { error: apiError(locale, 'api.campaign.notMember', 403) };
  const role = campaignRoleOf(campaign.data.owner_id, userId, own?.role);
  const ids = [campaign.data.owner_id, ...members.data.map((member) => member.user_id)];
  const list = consents.data.map((row) => ({ userId: row.user_id, version: row.version, createdAt: row.created_at }));
  return { status: assistantStatus(assistantEnabled(campaign.data.module_settings), ids, list, canManageCampaign(role)) };
}

export const GET: APIRoute = async (context: APIContext) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const loaded = await loadStatus(request);
  return 'error' in loaded ? loaded.error : json({ success: true, status: loaded.status });
};

export const POST: APIRoute = async (context: APIContext) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const body = await readJsonObject(context.request, ['action']);
  if (!body.ok) return apiError(locale, 'api.invalidRequest', body.status);
  const action = ASSISTANT_ACTIONS.find((item) => item === body.value.action);
  if (!action) return apiError(locale, 'api.invalidRequest', 400);

  const before = await loadStatus(request);
  if ('error' in before) return before.error;

  if (action === 'enable' || action === 'disable') {
    if (!before.status.canManage) return apiError(locale, 'api.campaign.ownersOnly', 403);
    const { error } = await supabase.rpc('set_campaign_assistant', { p_campaign_id: campaignId, p_enabled: action === 'enable' });
    if (error) return dbErrorResponse(error, locale, 'assistant');
  } else if (action === 'consent') {
    if (!before.status.enabled) return apiError(locale, 'api.campaign.assistantOff', 409);
    // Members update only the version of their own row (column grant), so no upsert
    const agreed = before.status.consents.some((consent) => consent.userId === userId);
    const { error } = agreed
      ? await supabase.from('campaign_assistant_consents').update({ version: ASSISTANT_CONSENT_VERSION }).eq('campaign_id', campaignId).eq('user_id', userId)
      : await supabase.from('campaign_assistant_consents').insert({ campaign_id: campaignId, user_id: userId, version: ASSISTANT_CONSENT_VERSION });
    if (error) return dbErrorResponse(error, locale, 'assistant');
  } else {
    const { error } = await supabase.from('campaign_assistant_consents').delete().eq('campaign_id', campaignId).eq('user_id', userId);
    if (error) return dbErrorResponse(error, locale, 'assistant');
  }

  const after = await loadStatus(request);
  return 'error' in after ? after.error : json({ success: true, status: after.status });
};
