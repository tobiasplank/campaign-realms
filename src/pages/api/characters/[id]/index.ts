/**
 * PATCH/DELETE /api/characters/<id>: changes a character's status or deletes
 * it with its portrait.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { deleteMedia } from '../../../../lib/storage/media';
import { toCharacterStatus } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = 4096;
const PORTRAIT_BUCKET = 'character-avatars';

/**
 * Changes the status (`draft` / `complete`). Completing needs the `card`
 * and `sheet` sections; the rules themselves are checked by the client and
 * later by the DM approval (plan section 6.5), never by the server.
 */
export const PATCH: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);
  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const status = toCharacterStatus((body.value as Record<string, unknown> | null)?.status);
  if (!status) return errorResponse('invalidRequest', 400, locale);

  if (status === 'complete') {
    const { data: sections } = await supabase.from('character_sections').select('section').eq('character_id', characterId);
    const present = new Set((sections ?? []).map((row) => row.section));
    if (!present.has('card') || !present.has('sheet')) return errorResponse('sectionsMissing', 400, locale);
  }

  const { data, error } = await supabase.from('characters').update({ status }).eq('id', characterId).select('id');
  if (error) return characterWriteError(error, locale);
  if (!data?.length) return errorResponse('notFound', 404, locale);
  return json({ success: true, status });
};

/**
 * Deletes a character with its sections, history and grants. The server
 * can't know which portrait belongs to the character (the card is
 * encrypted), so the browser names it in `{ media: [path] }`; only files
 * the user uploaded are removed.
 */
export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  let media: string[] = [];
  if (context.request.headers.get('content-length') !== '0' && context.request.body) {
    const body = await readJsonBody(context.request, MAX_BODY_BYTES);
    if (body.ok) {
      const list = (body.value as Record<string, unknown> | null)?.media;
      if (Array.isArray(list)) {
        media = list
          .filter((path): path is string => typeof path === 'string' && path.startsWith(`${userId}/`) && path.length <= 200)
          .slice(0, 4);
      }
    }
  }

  const { data, error } = await supabase.from('characters').delete().eq('id', characterId).select('id');
  if (error) return characterWriteError(error, locale);
  if (!data?.length) return errorResponse('notFound', 404, locale);

  const service = createSupabaseServiceClient();
  if (service && media.length > 0) {
    const allowed: string[] = [];
    for (const path of media) {
      const { data: mayDelete } = await service.rpc('can_delete_media', {
        p_user_id: userId,
        p_bucket_id: PORTRAIT_BUCKET,
        p_object_path: path,
      });
      if (mayDelete) allowed.push(path);
    }
    await deleteMedia(service, PORTRAIT_BUCKET, allowed);
  }

  return json({ success: true });
};
