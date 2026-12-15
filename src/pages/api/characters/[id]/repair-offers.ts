/**
 * GET/POST/DELETE /api/characters/<id>/repair-offers: repair spells cast by
 * members on another player character's items, sealed with the campaign
 * key (src/lib/items/repairOffers.ts, plan
 * 20261215_plan_play_streams_and_casting.md, phase R).
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = 4_000;
const MAX_CIPHERTEXT_BYTES = 2_048;

/**
 * GET: offers waiting for the character (its owner) or sent by the caller.
 * POST `{ id, keyVersion, iv, ciphertext }`: a member offers a repair; RLS
 * checks membership, the character and the campaign key version.
 * DELETE `{ ids }`: the owner removes answered offers, the sender withdraws.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, request.locale);
  const { data, error } = await request.supabase
    .from('character_repair_offers')
    .select('id, key_version, iv, ciphertext, sender_id, created_at')
    .eq('character_id', characterId)
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) return characterWriteError(error, request.locale);
  const offers = (data ?? []).flatMap((row) => {
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    if (!iv || !ciphertext) return [];
    return [{ id: row.id, keyVersion: row.key_version, iv, ciphertext, senderId: row.sender_id, createdAt: row.created_at }];
  });
  return json({ success: true, offers });
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['id', 'keyVersion', 'iv', 'ciphertext'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { id, keyVersion, iv, ciphertext } = body.value;
  if (typeof id !== 'string' || !UUID.test(id)) return errorResponse('invalidRequest', 400, locale);
  if (!Number.isInteger(keyVersion) || (keyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
  if (base64ByteLength(iv, 12) !== 12) return errorResponse('invalidEnvelope', 400, locale);
  const size = base64ByteLength(ciphertext, MAX_CIPHERTEXT_BYTES);
  if (size === null || size < 17 || size > MAX_CIPHERTEXT_BYTES) return errorResponse('invalidEnvelope', 400, locale);

  const { data: character } = await supabase.from('characters').select('campaign_id').eq('id', characterId).maybeSingle();
  if (!character) return errorResponse('notFound', 404, locale);
  if (!character.campaign_id) return errorResponse('notAssigned', 409, locale);

  const { error } = await supabase.from('character_repair_offers').insert({
    id,
    campaign_id: character.campaign_id,
    character_id: characterId,
    sender_id: request.userId,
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
  const body = await readJsonObject(context.request, ['ids'], 4_000);
  if (!body.ok) return errorResponse('invalidRequest', 400, request.locale);
  const { ids } = body.value;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 20 || !ids.every((value) => typeof value === 'string' && UUID.test(value))) {
    return errorResponse('invalidRequest', 400, request.locale);
  }
  const { error } = await request.supabase.from('character_repair_offers').delete().eq('character_id', characterId).in('id', ids as string[]);
  if (error) return characterWriteError(error, request.locale);
  return json({ success: true });
};
