/**
 * GET/POST /api/characters: the user's own characters, and creating a
 * character or a reserve character for a campaign.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../lib/http';
import { answerLoad, characterRequest, characterWriteError, errorResponse, loadOwnCharacters, UUID } from '../../../lib/characters/server';
import { CHARACTER_SECTIONS } from '../../../lib/crypto/characterSections';

/**
 * Creates an empty draft (plan section 6.9). The browser needs the id
 * before it can seal sections, because the AAD binds every ciphertext to
 * it; the sections follow with PUT /api/characters/[id]/sections/[section].
 * Duplicates are created the same way, so the server never learns which
 * character a copy came from.
 * Body (optional): `{ reserveCampaignId }`: a DM role parks the new draft in
 * reserve for a later player (plan 20261214_plan_character_handover.md); it
 * doesn't count toward their character limit.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const body = await readJsonObject(context.request, ['reserveCampaignId'], 1_000);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  if ('reserveCampaignId' in body.value) {
    const { reserveCampaignId } = body.value;
    if (typeof reserveCampaignId !== 'string' || !UUID.test(reserveCampaignId)) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('create_reserve_character', { p_campaign_id: reserveCampaignId }).single();
    if (error || !data) return characterWriteError(error ?? {}, locale);
    return json({ success: true, id: data.id, publicId: data.public_id, keyVersion: data.key_version }, 201);
  }

  const { data, error } = await supabase
    .from('characters')
    .insert({ owner_id: userId })
    .select('id, public_id, key_version')
    .single();
  if (error || !data) return characterWriteError(error ?? {}, locale);

  return json({ success: true, id: data.id, publicId: data.public_id, keyVersion: data.key_version }, 201);
};

/**
 * GET: the caller's characters as the dashboard renders them, for live
 * updates after change signals (phase F3). `?only=card`: their cards alone.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const only = context.url.searchParams.get('only');
  return answerLoad(request.locale, async () => {
    const records = await loadOwnCharacters(request.supabase, request.userId, { sections: only === 'card' ? ['card'] : CHARACTER_SECTIONS });
    return json({ success: true, records });
  });
};
