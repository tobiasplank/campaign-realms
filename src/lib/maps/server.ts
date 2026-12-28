/** What the map routes share on the server (plan 09, plan 20261224_plan_map_drawing.md). */
import { contentError, type ContentRequest } from '../campaignContent/server';
import { toCampaignRole } from '../campaign/roles';
import { isCampaignDm } from '../rbac';

/** The caller's stored role, or the answer for everyone who is no member */
async function roleOf({ supabase, locale, campaignId, userId }: ContentRequest): Promise<string | Response> {
  const { data: member, error } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  if (!member) return contentError('notFound', 404, locale);
  return member.role;
}

/** The answer for everyone who is no member of the campaign, or null */
export async function refuseStrangers(request: ContentRequest): Promise<Response | null> {
  const role = await roleOf(request);
  return role instanceof Response ? role : null;
}

/** The answer for everyone who is no DM of the campaign, or null */
export async function refuseOthers(request: ContentRequest): Promise<Response | null> {
  const role = await roleOf(request);
  if (role instanceof Response) return role;
  return isCampaignDm(toCampaignRole(role)) ? null : contentError('forbidden', 403, request.locale);
}

/** The answer when this is no map of the campaign, or null */
export async function refuseOtherMaps({ supabase, locale, campaignId }: ContentRequest, mapId: string): Promise<Response | null> {
  const { data, error } = await supabase.from('campaign_content').select('id').eq('campaign_id', campaignId).eq('id', mapId).eq('kind', 'map').maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  return data ? null : contentError('notFound', 404, locale);
}
