import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

/**
 * "Delete older versions" (plan section 8.6): removes the stored history of
 * a character's sections and frees its storage. The current version stays.
 */
export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const { data, error } = await supabase
    .from('character_section_revisions')
    .delete()
    .eq('character_id', characterId)
    .select('revision');
  if (error) return characterWriteError(error, locale);
  return json({ success: true, deleted: data?.length ?? 0 });
};
