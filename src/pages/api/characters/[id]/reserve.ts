/**
 * POST /api/characters/<id>/reserve: parks a character in a campaign's reserve
 * or takes it out.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

/**
 * Parks the caller's character in reserve for a later player, or takes it
 * out of reserve (plan 20261214_plan_character_handover.md).
 * Body: `{ campaignId: <uuid> | null }`. The database function checks that
 * the caller owns the character and holds a DM role in the campaign; taking
 * it out of reserve applies the character limit.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, 1_000);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const value = body.value;
  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 1 || !('campaignId' in value)) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const { campaignId } = value as { campaignId: unknown };
  if (campaignId !== null && (typeof campaignId !== 'string' || !UUID.test(campaignId))) return errorResponse('invalidRequest', 400, locale);

  const { error } = await supabase.rpc('set_character_reserve', { p_character_id: characterId, p_campaign_id: campaignId ?? undefined });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
