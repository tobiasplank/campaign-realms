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
import { loadPeople, orUnread } from '../../../../lib/characters/server';
import { json } from '../../../../lib/http';
import { WindowLimiter } from '../../../../lib/realtime/live';
import { TableViewers } from '../../../../lib/presentation/viewers';
import { isCampaignDm } from '../../../../lib/rbac';

/** A beat every twenty seconds, for a few open tabs */
const viewers = new TableViewers(new WindowLimiter(15, 30_000));

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  if (!viewers.allow(userId)) return contentError('liveRateLimited', 429, locale);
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
  // Without the names the page would say that nobody looks
  const people = await orUnread(loadPeople(supabase, viewers.present(campaignId)));
  if (!people) return contentError('loadFailed', 500, locale);
  return json({ success: true, names: [...people.values()].map(({ name }) => name) });
};
