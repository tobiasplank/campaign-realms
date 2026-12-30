/**
 * GET/POST /api/campaigns/<id>/rests: the group rests together (plan
 * 20261229_plan_shared_rest.md; src/lib/rests/). Length and gains are sealed
 * with the campaign key; who may do what the functions of the migration
 * `shared_rests` decide.
 *
 * GET  the open rest and the one started last, with their characters
 * GET  ?character=<id>  started rests the character has not taken over: its
 *      owner's browser does it, DM roles see that its values are older
 * POST { action: 'open', id, plan }                                   DM roles
 *      { action: 'revise', id, revision, newTerms, plan }             DM roles
 *      { action: 'start', id, revision }                              DM roles
 *      { action: 'cancel', id }                                       DM roles
 *      { action: 'place', id, characterId, place, terms, gains }
 *      { action: 'take', ids, characterId }                           the owner
 */
import type { APIRoute } from 'astro';
import { dbErrorResponse } from '../../../../lib/api/errors';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { json, readJsonObject } from '../../../../lib/http';
import { REST_PLACES, type RestsAnswer, type SealedPart, type StoredRest, type StoredRestCharacter } from '../../../../lib/rests/wire';
import { hasOnly, isInt, isOneOf, isUuid, objectWith } from '../../../../lib/validate';

const MAX_BODY_BYTES = 8_000;
const COUNTER_MAX = 2 ** 31 - 2;
const PLAN_BYTES = [1024];
const GAINS_BYTES = [1024, 4096];
/** As many as the database keeps (start_campaign_rest) */
const WAITING_MAX = 30;
const REST = 'id, created_by, revision, terms, key_version, iv, ciphertext, started_at';

interface RestRow {
  id: string;
  created_by: string | null;
  revision: number;
  terms: number;
  key_version: number;
  iv: string;
  ciphertext: string;
  started_at: string | null;
}

function sealedOf(row: { key_version: number | null; iv: string | null; ciphertext: string | null }): SealedPart | null {
  const [iv, ciphertext] = [byteaToBase64(row.iv), byteaToBase64(row.ciphertext)];
  return row.key_version !== null && iv && ciphertext ? { keyVersion: row.key_version, iv, ciphertext } : null;
}

function restOf(row: RestRow): StoredRest | null {
  const plan = sealedOf(row);
  return plan && { id: row.id, createdBy: row.created_by, revision: row.revision, terms: row.terms, plan, startedAt: row.started_at };
}

function readSealed(value: unknown, sizes: readonly number[]): SealedPart | null {
  const part = objectWith(value, ['keyVersion', 'iv', 'ciphertext']);
  if (!part || !isInt(part.keyVersion, 1, COUNTER_MAX) || typeof part.iv !== 'string' || typeof part.ciphertext !== 'string') return null;
  const size = base64ByteLength(part.ciphertext, Math.max(...sizes));
  return base64ByteLength(part.iv, 12) === 12 && size !== null && sizes.includes(size) ? { keyVersion: part.keyVersion, iv: part.iv, ciphertext: part.ciphertext } : null;
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const characterId = context.url.searchParams.get('character');
  if (characterId !== null) {
    if (!isUuid(characterId)) return contentError('invalidRequest', 400, locale);
    const { data, error } = await supabase
      .from('campaign_rests')
      .select(`${REST}, campaign_rest_characters!inner(character_id)`)
      .eq('campaign_id', campaignId)
      .eq('status', 'started')
      .eq('campaign_rest_characters.character_id', characterId)
      .is('campaign_rest_characters.taken_at', null)
      .order('started_at', { ascending: true })
      .limit(WAITING_MAX);
    if (error) return dbErrorResponse(error, locale, 'rests');
    return json({ success: true, waiting: data.flatMap((row) => restOf(row) ?? []) });
  }
  const rests = (status: string) =>
    supabase
      .from('campaign_rests')
      .select(`${REST}, campaign_rest_characters(character_id, state, key_version, iv, ciphertext, taken_at)`)
      .eq('campaign_id', campaignId)
      .eq('status', status)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
  const [open, last] = await Promise.all([rests('open'), rests('started')]);
  const failed = open.error ?? last.error;
  if (failed) return dbErrorResponse(failed, locale, 'rests');
  const withCharacters = (row: typeof open.data): RestsAnswer['open'] => {
    const rest = row && restOf(row);
    if (!rest) return null;
    const characters: StoredRestCharacter[] = row.campaign_rest_characters.flatMap((entry) => {
      const place = entry.state;
      return isOneOf(REST_PLACES, place) ? [{ characterId: entry.character_id, place, gains: sealedOf(entry), takenAt: entry.taken_at }] : [];
    });
    return { ...rest, characters };
  };
  return json({ success: true, open: withCharacters(open.data), last: withCharacters(last.data) });
};

/** The keys each action takes besides `action` */
const KEYS: Record<string, readonly string[]> = {
  open: ['id', 'plan'],
  revise: ['id', 'revision', 'newTerms', 'plan'],
  start: ['id', 'revision'],
  cancel: ['id'],
  place: ['id', 'characterId', 'place', 'terms', 'gains'],
  take: ['ids', 'characterId'],
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const body = await readJsonObject(context.request, ['action', 'id', 'ids', 'plan', 'revision', 'newTerms', 'characterId', 'place', 'terms', 'gains'], MAX_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const invalid = () => contentError('invalidRequest', 400, locale);
  const { action, id, ids, revision, newTerms, characterId, place, terms } = body.value;
  const keys = typeof action === 'string' && Object.hasOwn(KEYS, action) ? KEYS[action] : null;
  if (!keys || !hasOnly(body.value, ['action', ...keys])) return invalid();
  const answer = ({ error }: { error: Parameters<typeof dbErrorResponse>[0] | null }) => (error ? dbErrorResponse(error, locale, 'rests') : json({ success: true }));

  if (action === 'take') {
    if (!isUuid(characterId) || !Array.isArray(ids) || ids.length === 0 || ids.length > WAITING_MAX || !ids.every(isUuid)) return invalid();
    return answer(await supabase.rpc('take_campaign_rests', { p_character_id: characterId, p_rest_ids: ids }));
  }
  if (!isUuid(id)) return invalid();
  if (action !== 'open') {
    // The functions check the caller's role in the rest's own campaign; the address names that one
    const { data, error } = await supabase.from('campaign_rests').select('id').eq('id', id).eq('campaign_id', campaignId).maybeSingle();
    if (error) return dbErrorResponse(error, locale, 'rests');
    if (!data) return dbErrorResponse({ code: '40001' }, locale, 'rests');
  }
  if (action === 'cancel') return answer(await supabase.rpc('cancel_campaign_rest', { p_rest_id: id }));
  if (action === 'place') {
    const gains = body.value.gains === null ? null : readSealed(body.value.gains, GAINS_BYTES);
    if (!isUuid(characterId) || !isOneOf(REST_PLACES, place) || !isInt(terms, 1, COUNTER_MAX) || (gains === null && body.value.gains !== null)) return invalid();
    return answer(
      await supabase.rpc('place_rest_character', {
        p_rest_id: id,
        p_character_id: characterId,
        p_state: place,
        p_terms: terms,
        ...(gains ? { p_key_version: gains.keyVersion, p_iv: base64ToBytea(gains.iv), p_ciphertext: base64ToBytea(gains.ciphertext) } : {}),
      }),
    );
  }
  if (action === 'start') {
    if (!isInt(revision, 1, COUNTER_MAX)) return invalid();
    return answer(await supabase.rpc('start_campaign_rest', { p_rest_id: id, p_revision: revision }));
  }
  const plan = readSealed(body.value.plan, PLAN_BYTES);
  if (!plan) return invalid();
  const sealed = { p_key_version: plan.keyVersion, p_iv: base64ToBytea(plan.iv), p_ciphertext: base64ToBytea(plan.ciphertext) };
  if (action === 'open') return answer(await supabase.rpc('open_campaign_rest', { p_campaign_id: campaignId, p_rest_id: id, ...sealed }));
  if (!isInt(revision, 1, COUNTER_MAX) || typeof newTerms !== 'boolean') return invalid();
  return answer(await supabase.rpc('revise_campaign_rest', { p_rest_id: id, p_revision: revision, p_new_terms: newTerms, ...sealed }));
};
