/**
 * GET /api/campaigns/<id>/characters: the campaign's characters (ciphertext
 * and metadata) for its members.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { canBringCharacters } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { characterRequest, errorResponse, loadCampaignCharacterLists, loadCampaignCharacters, loadCampaignPlayers, UUID } from '../../../../lib/characters/server';
import { isCharacterPublicId } from '../../../../lib/characters/paths';

/**
 * GET: the character lists of the campaign workspace, as the page renders
 * them; with `?character=<publicId>` the one character of the review page;
 * with `?players=1` members and every character for player management
 * (open to every member since the party roster). Used to reload after change signals (phase F3). RLS decides what
 * the caller sees; non-members get 404.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);

  const [{ data: campaign }, { data: member }] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (!campaign || (campaign.owner_id !== userId && !member)) return errorResponse('notFound', 404, locale);

  const characterPublicId = context.url.searchParams.get('character');
  if (characterPublicId !== null) {
    if (!isCharacterPublicId(characterPublicId)) return errorResponse('notFound', 404, locale);
    const [record] = await loadCampaignCharacters(supabase, campaignId, { publicId: characterPublicId });
    return record ? json({ success: true, record }) : errorResponse('notFound', 404, locale);
  }

  const role = campaign.owner_id === userId ? 'owner' : toCampaignRole(member?.role);
  if (context.url.searchParams.get('players') === '1') {
    return json({ success: true, ...(await loadCampaignPlayers(supabase, campaignId)) });
  }
  const lists = await loadCampaignCharacterLists(supabase, userId, campaignId, canBringCharacters(role));
  return json({ success: true, ...lists });
};
