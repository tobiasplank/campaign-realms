/**
 * GET/POST/PATCH/DELETE /api/campaigns/<id>/repair-offers: repair spells cast
 * by members on another player character's items, sealed with the campaign
 * key (src/lib/items/repairOffers.ts, plan
 * 20261215_plan_play_streams_and_casting.md, phase R). RLS and the guard
 * trigger decide who reads, answers, releases and removes.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isObject, hasOnly } from '../../../../lib/validate';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { REPAIR_RELEASES } from '../../../../lib/items/repairOffers';

const MAX_BODY_BYTES = 4_000;
const MAX_CIPHERTEXT_BYTES = 2_048;

/** A sealed envelope `{ iv, ciphertext }` of the allowed sizes */
const sealed = (value: unknown): { iv: string; ciphertext: string } | null => {
  if (!isObject(value) || !hasOnly(value, ['iv', 'ciphertext'])) return null;
  const { iv, ciphertext } = value;
  if (typeof iv !== 'string' || typeof ciphertext !== 'string' || base64ByteLength(iv, 12) !== 12) return null;
  const size = base64ByteLength(ciphertext, MAX_CIPHERTEXT_BYTES);
  if (size === null || size < 17 || size > MAX_CIPHERTEXT_BYTES) return null;
  return { iv, ciphertext };
};

/** GET: offers for the caller's characters and offers the caller sent in this campaign */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, request.locale);
  const { data, error } = await request.supabase
    .from('character_repair_offers')
    .select('id, character_id, sender_id, key_version, iv, ciphertext, answer_iv, answer_ciphertext, release, created_at')
    .eq('campaign_id', campaignId)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) return characterWriteError(error, request.locale);
  const offers = (data ?? []).flatMap((row) => {
    const iv = byteaToBase64(row.iv);
    const ciphertext = byteaToBase64(row.ciphertext);
    if (!iv || !ciphertext) return [];
    const answerIv = row.answer_iv ? byteaToBase64(row.answer_iv) : null;
    const answerCiphertext = row.answer_ciphertext ? byteaToBase64(row.answer_ciphertext) : null;
    const release = REPAIR_RELEASES.find((value) => value === row.release) ?? null;
    return [
      {
        id: row.id,
        characterId: row.character_id,
        senderId: row.sender_id,
        keyVersion: row.key_version,
        iv,
        ciphertext,
        answer: answerIv && answerCiphertext ? { iv: answerIv, ciphertext: answerCiphertext } : null,
        release,
        createdAt: row.created_at,
      },
    ];
  });
  return json({ success: true, offers });
};

/** POST `{ id, characterId, keyVersion, iv, ciphertext }`: a member offers a repair */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, locale);
  const body = await readJsonObject(context.request, ['id', 'characterId', 'keyVersion', 'iv', 'ciphertext'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { id, characterId, keyVersion, iv, ciphertext } = body.value;
  if (typeof id !== 'string' || !UUID.test(id) || typeof characterId !== 'string' || !UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);
  if (!Number.isInteger(keyVersion) || (keyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
  const envelope = sealed({ iv, ciphertext });
  if (!envelope) return errorResponse('invalidEnvelope', 400, locale);

  const { error } = await supabase.from('character_repair_offers').insert({
    id,
    campaign_id: campaignId,
    character_id: characterId,
    sender_id: request.userId,
    key_version: keyVersion as number,
    iv: base64ToBytea(envelope.iv),
    ciphertext: base64ToBytea(envelope.ciphertext),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};

/**
 * PATCH `{ id, answer: { iv, ciphertext } }`: the owner answers once;
 * `{ id, release }`: the caster releases an answered offer once.
 */
export const PATCH: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, locale);
  const body = await readJsonObject(context.request, ['id', 'answer', 'release'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { id, answer, release } = body.value;
  if (typeof id !== 'string' || !UUID.test(id) || (answer === undefined) === (release === undefined)) return errorResponse('invalidRequest', 400, locale);

  const base = supabase.from('character_repair_offers');
  let result;
  if (answer !== undefined) {
    const envelope = sealed(answer);
    if (!envelope) return errorResponse('invalidEnvelope', 400, locale);
    result = await base
      .update({ answer_iv: base64ToBytea(envelope.iv), answer_ciphertext: base64ToBytea(envelope.ciphertext) })
      .eq('id', id)
      .eq('campaign_id', campaignId)
      .is('answer_iv', null)
      .select('id');
  } else {
    const value = REPAIR_RELEASES.find((entry) => entry === release);
    if (!value) return errorResponse('invalidRequest', 400, locale);
    result = await base
      .update({ release: value })
      .eq('id', id)
      .eq('campaign_id', campaignId)
      .is('release', null)
      .select('id');
  }
  if (result.error) return characterWriteError(result.error, locale);
  // Nothing changed: gone, already answered or released, or not the caller's to change
  if (!result.data?.length) return errorResponse('notFound', 404, locale);
  return json({ success: true });
};

/** DELETE `{ ids }`: the owner removes answered or stale offers, the sender withdraws */
export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('invalidRequest', 400, request.locale);
  const body = await readJsonObject(context.request, ['ids'], 4_000);
  if (!body.ok) return errorResponse('invalidRequest', 400, request.locale);
  const { ids } = body.value;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every((value) => typeof value === 'string' && UUID.test(value))) {
    return errorResponse('invalidRequest', 400, request.locale);
  }
  const { error } = await request.supabase.from('character_repair_offers').delete().eq('campaign_id', campaignId).in('id', ids as string[]);
  if (error) return characterWriteError(error, request.locale);
  return json({ success: true });
};
