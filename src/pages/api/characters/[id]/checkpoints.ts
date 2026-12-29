/**
 * POST/DELETE /api/characters/<id>/checkpoints: stores or drops a checkpoint
 * of the sealed sections.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { isOwnerCheckpointReason } from '../../../../lib/characters/checkpoints';

const MAX_BODY_BYTES = 1024;

/** The single field of a small JSON body that holds only that key, or the error status */
async function field(request: Request, name: string): Promise<{ value: unknown } | { status: 400 | 413 }> {
  const body = await readJsonObject(request, [name], MAX_BODY_BYTES);
  return body.ok ? { value: body.value[name] } : { status: body.status };
}

/**
 * Creates a checkpoint of an own character: `{ reason }` with `level_up`,
 * `before_change`, `before_restore` or `manual`. The database copies the live ciphertexts and
 * answers `id: null` when nothing changed since the newest checkpoint.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const reason = await field(context.request, 'reason');
  if ('status' in reason || !isOwnerCheckpointReason(reason.value)) return errorResponse('invalidRequest', 'status' in reason ? reason.status : 400, locale);

  const { data, error } = await supabase.rpc('create_character_checkpoint', { p_character_id: characterId, p_reason: reason.value });
  // Nothing was changed yet, and the character's older checkpoints are the first thing to clear
  if (error?.message === 'quota_exceeded') return errorResponse('checkpointStorageFull', 413, locale);
  if (error) return characterWriteError(error, locale);
  return json({ success: true, id: typeof data === 'string' ? data : null });
};

/** Deletes one checkpoint (`{ id }`) and frees its storage; RLS limits it to the owner */
export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const id = await field(context.request, 'id');
  if ('status' in id || typeof id.value !== 'string' || !UUID.test(id.value)) return errorResponse('invalidRequest', 'status' in id ? id.status : 400, locale);

  const { error } = await supabase.from('character_checkpoints').delete().eq('id', id.value).eq('character_id', characterId);
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
