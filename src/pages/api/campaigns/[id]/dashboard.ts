/**
 * Campaign dashboard (plan documentation/20261211_plan_campaign_dashboard_modules.md, section 2).
 *
 * GET   open items of the "Needs you" zone as plaintext ids (RLS applies;
 *       DM roles get party requests, unapproved characters and answered
 *       proposals, players the proposals sent to their characters); DM roles
 *       also get when every member was seen last for the readiness overview (S7;
 *       whoever has a page of the campaign open is there now),
 *       players their own completed characters still waiting for approval
 * POST  records that the member is online (dashboard and every campaign
 *       page) and returns the start of the "since your last visit" window
 *       (null on the first visit) plus the entries marked read after it
 * PATCH { logIds: uuid[] } marks log entries read, { all: true } everything
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { listUnapprovedCharacters, loadCampaignAttention } from '../../../../lib/campaign/players';
import { sheetRulesMark } from '../../../../lib/campaign/approvalMode';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { isCampaignDm } from '../../../../lib/rbac';
import { isUuid } from '../../../../lib/validate';
import { lastOn } from '../../../../lib/realtime/openStreams';
import { presenceOf } from '../../../../lib/campaign/readiness';
import { errorCode, logApiError } from '../../../../lib/api/errors';
import { limitErrorResponse } from '../../../../lib/storage/media';

/** Entries one request may mark read (a dashboard row bundles a few) */
const MAX_READ_IDS = 200;

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const [{ data: campaign, error: campaignError }, { data: member, error: memberError }] = await Promise.all([
    supabase.from('campaigns').select('owner_id, character_rules, module_settings').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (campaignError || memberError) {
    logApiError('dashboard', 'Loading the campaign failed', campaignError ?? memberError);
    return contentError('loadFailed', 500, locale);
  }
  if (!campaign || (!member && campaign.owner_id !== userId)) return contentError('notFound', 404, locale);
  const role = campaignRoleOf(campaign.owner_id, userId, member?.role);

  const isDm = isCampaignDm(role);
  try {
    const [attention, visits, members, waiting] = await Promise.all([
      loadCampaignAttention(supabase, campaignId, userId, isDm),
      isDm ? supabase.from('campaign_member_visits').select('user_id, seen_at').eq('campaign_id', campaignId) : Promise.resolve({ data: [], error: null }),
      isDm ? supabase.from('campaign_members').select('user_id').eq('campaign_id', campaignId) : Promise.resolve({ data: [], error: null }),
      isDm ? Promise.resolve([]) : listUnapprovedCharacters(supabase, campaignId, userId),
    ]);
    if (visits.error) throw visits.error;
    if (members.error) throw members.error;
    const presence = isDm
      ? presenceOf({
          // A removed member's page may still be open for a moment
          members: [campaign.owner_id, ...(members.data ?? []).map((row) => row.user_id)],
          visits: (visits.data ?? []).map((row) => ({ userId: row.user_id, seenAt: row.seen_at })),
          pages: lastOn(campaignId),
          reader: userId,
          now: Date.now(),
        })
      : [];
    return json({ success: true, attention, presence, waiting, rules: sheetRulesMark(campaign.character_rules, campaign.module_settings) });
  } catch (err) {
    console.error('[dashboard] Loading open items failed:', errorCode(err));
    return contentError('loadFailed', 500, locale);
  }
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const { data, error } = await supabase.rpc('mark_campaign_visit', { p_campaign_id: campaignId });
  if (error) {
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    if (error.code === '42501') return contentError('notFound', 404, locale);
    console.error('[dashboard] Recording the visit failed:', error.code);
    return contentError('saveFailed', 500, locale);
  }
  const row = data?.[0];
  return json({ success: true, since: row?.since ?? null, readIds: row?.read_log_ids ?? [] });
};

export const PATCH: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const body = (await readJsonOrNull(context.request)) as { logIds?: unknown; all?: unknown } | null;
  const all = body?.all === true;
  const logIds = Array.isArray(body?.logIds) ? body.logIds : [];
  if ((!all && logIds.length === 0) || logIds.length > MAX_READ_IDS || !logIds.every(isUuid)) return contentError('invalidRequest', 400, locale);

  const { error } = await supabase.rpc('mark_campaign_logs_read', { p_campaign_id: campaignId, p_log_ids: all ? [] : logIds, p_all: all });
  if (error) {
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    if (error.code === '42501') return contentError('notFound', 404, locale);
    console.error('[dashboard] Marking entries read failed:', error.code);
    return contentError('saveFailed', 500, locale);
  }
  return json({ success: true });
};
