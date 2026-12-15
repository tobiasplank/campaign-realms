/**
 * GET/POST /api/characters: the user's own characters, and creating a
 * character or a reserve character for a campaign.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, loadOwnCharacters, UUID } from '../../../lib/characters/server';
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

  const body = await readJsonBody(context.request, 1_000);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const value = body.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return errorResponse('invalidRequest', 400, locale);
  const keys = Object.keys(value);
  if (keys.length > 0) {
    const reserveCampaignId = keys.length === 1 && keys[0] === 'reserveCampaignId' ? (value as Record<string, unknown>).reserveCampaignId : null;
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
 * updates after change signals (phase F3).
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const records = await loadOwnCharacters(request.supabase, request.userId, { sections: CHARACTER_SECTIONS });
  return json({ success: true, records });
};
