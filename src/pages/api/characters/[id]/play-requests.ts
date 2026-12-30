/**
 * GET/POST/DELETE /api/characters/<id>/play-requests: sealed play requests
 * from DM roles to the owner's browser ([DOM-TRADES-AND-WORN-ITEMS]).
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { OUTCOMES_MAX } from '../../../../lib/play/requests';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = 24_000;
const MAX_CIPHERTEXT_BYTES = 16_384;
const KINDS = ['change', 'roll'] as const;

/**
 * Play requests of a player character (src/lib/play/requests.ts).
 * GET: what waits for the character (the owner) or what the caller sent;
 * with `?outcomes=<id>,<id>` only what became of these changes of the caller.
 * POST `{ id, kind, keyVersion, iv, ciphertext }`: a DM role sends a request.
 * DELETE `{ ids, applied? }`: the owner removes requests (RLS checks who may);
 * `applied: false` when the stored play state does not hold them (unreadable).
 * DELETE `{ take }`: one window takes an asked roll; `taken` says whether it was still there.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, request.locale);
  const asked = context.url.searchParams.get('outcomes');
  if (asked !== null) {
    const ids = asked.split(',');
    if (ids.length > OUTCOMES_MAX || !ids.every((id) => UUID.test(id))) return errorResponse('invalidRequest', 400, request.locale);
    const { data: known, error: unread } = await request.supabase.rpc('play_request_outcomes', { p_character_id: characterId, p_ids: ids });
    if (unread) return characterWriteError(unread, request.locale);
    return json({ success: true, outcomes: { ...Object.fromEntries(ids.map((id) => [id, 'unknown'])), ...Object.fromEntries(known.map((row) => [row.request_id, row.outcome])) } });
  }
  const { data, error } = await request.supabase
    .from('character_play_requests')
    .select('id, kind, key_version, iv, ciphertext, sender_id, created_at')
    .eq('character_id', characterId)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) return characterWriteError(error, request.locale);
  const requests = (data ?? []).flatMap((row) => {
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    if (!iv || !ciphertext || !(KINDS as readonly string[]).includes(row.kind)) return [];
    return [{ id: row.id, kind: row.kind, keyVersion: row.key_version, iv, ciphertext, senderId: row.sender_id, createdAt: row.created_at }];
  });
  return json({ success: true, requests });
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['id', 'kind', 'keyVersion', 'iv', 'ciphertext'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { id, kind, keyVersion, iv, ciphertext } = body.value;
  if (typeof id !== 'string' || !UUID.test(id)) return errorResponse('invalidRequest', 400, locale);
  if (!(KINDS as readonly unknown[]).includes(kind) || !Number.isInteger(keyVersion) || (keyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
  if (base64ByteLength(iv, 12) !== 12) return errorResponse('invalidEnvelope', 400, locale);
  const size = base64ByteLength(ciphertext, MAX_CIPHERTEXT_BYTES);
  if (size === null || size < 17 || size > MAX_CIPHERTEXT_BYTES) return errorResponse('invalidEnvelope', 400, locale);

  const { data: character } = await supabase.from('characters').select('campaign_id').eq('id', characterId).maybeSingle();
  if (!character) return errorResponse('notFound', 404, locale);
  if (!character.campaign_id) return errorResponse('notAssigned', 409, locale);

  const { error } = await supabase.from('character_play_requests').insert({
    id,
    campaign_id: character.campaign_id,
    character_id: characterId,
    sender_id: request.userId,
    kind: kind as string,
    key_version: keyVersion as number,
    iv: base64ToBytea(iv as string),
    ciphertext: base64ToBytea(ciphertext as string),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};

export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, request.locale);
  const body = await readJsonObject(context.request, ['ids', 'applied', 'take'], 8_000);
  if (!body.ok) return errorResponse('invalidRequest', 400, request.locale);
  if ('take' in body.value) {
    const { take } = body.value;
    if (Object.keys(body.value).length !== 1 || typeof take !== 'string' || !UUID.test(take)) return errorResponse('invalidRequest', 400, request.locale);
    const { data, error } = await request.supabase.from('character_play_requests').delete().eq('character_id', characterId).eq('id', take).eq('kind', 'roll').select('id');
    if (error) return characterWriteError(error, request.locale);
    return json({ success: true, taken: data.length === 1 });
  }
  // Pages opened before a release name nothing: they remove what they stored
  const { ids, applied = true } = body.value;
  if (typeof applied !== 'boolean') return errorResponse('invalidRequest', 400, request.locale);
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every((value) => typeof value === 'string' && UUID.test(value))) {
    return errorResponse('invalidRequest', 400, request.locale);
  }
  const { error } = await request.supabase.rpc('finish_play_requests', { p_character_id: characterId, p_ids: ids as string[], p_applied: applied });
  if (error) return characterWriteError(error, request.locale);
  return json({ success: true });
};
