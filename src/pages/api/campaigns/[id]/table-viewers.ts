/**
 * POST /api/campaigns/<id>/table-viewers: a member has the table open (plan
 * 20261221_plan_next_stage/07b). DM roles get the names of the players and
 * guests who look at it right now, everyone else only `null`. Nothing is
 * stored (src/lib/presentation/viewers.ts).
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../../lib/api/errors';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { loadPeople } from '../../../../lib/characters/server';
import { json } from '../../../../lib/http';
import { WindowLimiter } from '../../../../lib/planning/live';
import { TableViewers } from '../../../../lib/presentation/viewers';
import { isCampaignDm } from '../../../../lib/rbac';

const viewers = new TableViewers();
/** A beat every twenty seconds, for a few open tabs */
const limiter = new WindowLimiter(30, 60_000);

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  if (!limiter.allow(userId)) return contentError('liveRateLimited', 429, locale);
  const { data, error } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (error) {
    logApiError('table-viewers', 'Reading the role failed', error);
    return contentError('loadFailed', 500, locale);
  }
  const role = toCampaignRole(data?.role);
  if (!role) return contentError('notFound', 404, locale);
  if (!isCampaignDm(role)) {
    viewers.note(campaignId, userId);
    return json({ success: true, names: null });
  }
  const people = await loadPeople(supabase, viewers.present(campaignId));
  return json({ success: true, names: [...people.values()].map(({ name }) => name) });
};
