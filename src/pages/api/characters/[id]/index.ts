/**
 * /api/characters/<id>: GET tells the owner's open page which revisions,
 * keys and campaign the character has now, without content; PATCH changes the
 * status, DELETE deletes it with its portrait.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { deleteMedia } from '../../../../lib/storage/media';
import { logApiError } from '../../../../lib/api/errors';
import { toCharacterStatus, type CharacterHead } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = 4096;
const PORTRAIT_BUCKET = 'character-avatars';

/** Owners only: others may read some of it, but for them the character is not their own (404) */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);
  const [character, sections] = await Promise.all([
    supabase.from('characters').select('key_version, campaign_id, rekey_required, kind').eq('id', characterId).eq('owner_id', userId).maybeSingle(),
    supabase.from('character_sections').select('section, revision').eq('character_id', characterId).in('section', ['card', 'sheet', 'story']),
  ]);
  if (character.error || sections.error) {
    logApiError('characters', 'Reading the revisions failed', character.error ?? sections.error);
    return errorResponse('loadFailed', 500, locale);
  }
  if (!character.data) return errorResponse('notFound', 404, locale);
  const { key_version: keyVersion, campaign_id: campaignId, rekey_required: rekeyRequired, kind } = character.data;
  const revision = (section: string) => sections.data.find((row) => row.section === section)?.revision ?? 0;
  return json({ success: true, character: { keyVersion, campaignId, rekeyRequired, card: revision('card'), sheet: revision('sheet'), story: revision('story'), npc: kind === 'npc' } satisfies CharacterHead });
};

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
  const body = await readJsonObject(context.request, ['status'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const status = toCharacterStatus(body.value.status);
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
    const body = await readJsonObject(context.request, ['media'], MAX_BODY_BYTES);
    if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
    const list = body.value.media;
    if (Array.isArray(list)) {
      media = list
        .filter((path): path is string => typeof path === 'string' && path.startsWith(`${userId}/`) && path.length <= 200)
        .slice(0, 4);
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
