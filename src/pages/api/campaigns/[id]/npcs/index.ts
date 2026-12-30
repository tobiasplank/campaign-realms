/**
 * GET/POST /api/campaigns/<id>/npcs: the campaign's NPCs (ciphertext and
 * metadata) and creating one (DM roles).
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../../lib/http';
import { answerLoad, characterRequest, characterWriteError, errorResponse, UUID } from '../../../../../lib/characters/server';
import { loadCampaignNpcs } from '../../../../../lib/npcs/server';

/**
 * NPC characters of a campaign (plan 20261211_plan_phaseP2e_npcs).
 * GET  the NPCs the caller may see, with sections, grants and signer keys;
 *      `?story=unchecked` only those whose story a DM role has yet to look at.
 * POST a DM role creates an NPC (public.create_npc); the client then saves
 *      card and story through /npcs/<npcId>.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, request.locale);
  const story = context.url.searchParams.get('story');
  if (story !== null && story !== 'unchecked') return errorResponse('invalidRequest', 400, request.locale);
  return answerLoad(request.locale, async () => json({ success: true, ...(await loadCampaignNpcs(request.supabase, campaignId, request.userId, { uncheckedOnly: story === 'unchecked' })) }));
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, locale);
  const { data, error } = await supabase.rpc('create_npc', { p_campaign_id: campaignId });
  const row = data?.[0];
  if (error || !row) return characterWriteError(error ?? {}, locale);
  return json({ success: true, id: row.id, publicId: row.public_id, keyVersion: row.key_version }, 201);
};
