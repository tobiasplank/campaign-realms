/**
 * GET /api/campaigns/<id>/characters: the campaign's characters (ciphertext
 * and metadata) for its members.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { logApiError } from '../../../../lib/api/errors';
import { canBringCharacters } from '../../../../lib/rbac';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { answerLoad, characterRequest, errorResponse, loadCampaignCharacterLists, loadCampaignCharacters, loadCampaignPlayers, loadCharacterOutline, UUID } from '../../../../lib/characters/server';
import { isCharacterPublicId } from '../../../../lib/characters/paths';

/**
 * GET: the character lists of the campaign workspace, as the page renders
 * them; with `?character=<publicId>` the one character of the review page
 * (`&state=1`: only its play state);
 * with `?players=1` members and every character for player management
 * (open to every member since the party roster); with `?outline=1` only status
 * and revisions, so open pages see whether anything is new. Used to reload after change signals (phase F3). RLS decides what
 * the caller sees; non-members get 404.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);

  const [{ data: campaign, error: campaignError }, { data: member, error: memberError }] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (campaignError || memberError) {
    logApiError('characters', 'Loading the campaign failed', campaignError ?? memberError);
    return errorResponse('loadFailed', 500, locale);
  }
  if (!campaign || (campaign.owner_id !== userId && !member)) return errorResponse('notFound', 404, locale);

  const characterPublicId = context.url.searchParams.get('character');
  if (characterPublicId !== null) {
    if (!isCharacterPublicId(characterPublicId)) return errorResponse('notFound', 404, locale);
    const sections = context.url.searchParams.get('state') === '1' ? (['state'] as const) : undefined;
    return answerLoad(locale, async () => {
      const [record] = await loadCampaignCharacters(supabase, campaignId, { publicId: characterPublicId, strict: true, sections });
      return record ? json({ success: true, record }) : errorResponse('notFound', 404, locale);
    });
  }

  if (context.url.searchParams.get('outline') === '1') {
    return answerLoad(locale, async () => json({ success: true, characters: await loadCharacterOutline(supabase, campaignId) }));
  }

  const role = campaignRoleOf(campaign.owner_id, userId, member?.role);
  if (context.url.searchParams.get('players') === '1') {
    return answerLoad(locale, async () => json({ success: true, ...(await loadCampaignPlayers(supabase, campaignId, true)) }));
  }
  return answerLoad(locale, async () => json({ success: true, ...(await loadCampaignCharacterLists(supabase, userId, campaignId, canBringCharacters(role), true)) }));
};
