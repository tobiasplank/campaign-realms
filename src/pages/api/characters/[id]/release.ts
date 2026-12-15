/**
 * POST /api/characters/<id>/release: takes a character out of its campaign.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

/**
 * A DM role removes a character from their campaign (plan section 6.10).
 * Grants and approvals are dropped at once; the owner's next client
 * re-encrypts the character (rekey_required).
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const { error } = await supabase.rpc('release_character', { p_character_id: characterId });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
