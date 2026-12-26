/** What the map routes share on the server (plan 09, plan 20261224_plan_map_drawing.md). */
import { contentError, type ContentRequest } from '../campaignContent/server';
import { toCampaignRole } from '../campaign/roles';
import { isCampaignDm } from '../rbac';

/** The answer for everyone who is no DM of the campaign, or null */
export async function refuseOthers({ supabase, locale, campaignId, userId }: ContentRequest): Promise<Response | null> {
  const { data: member, error } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  if (!member) return contentError('notFound', 404, locale);
  return isCampaignDm(toCampaignRole(member.role)) ? null : contentError('forbidden', 403, locale);
}
