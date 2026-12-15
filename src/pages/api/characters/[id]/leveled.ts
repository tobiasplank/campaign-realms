/**
 * POST /api/characters/<id>/leveled: tells the campaign that a character
 * gained a level (log entry).
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

/**
 * The owner saved a level up (plan 20261206_plan_level_up.md, step L8): the
 * DM roles of the character's campaign hear that it waits for approval. The
 * function checks ownership; outside a campaign nothing happens.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const { error } = await supabase.rpc('notify_character_leveled', { p_character_id: characterId });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
