/**
 * /api/characters/<id>/npc: a DM role turns an own character of the campaign
 * into an NPC, for good (plan 20261221_plan_next_stage/04, FB-18).
 * GET lists what still stands in the way, with ids only; POST takes every
 * section re-encrypted for the DM key.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isInt, isUuid, objectWith } from '../../../../lib/validate';
import { CHARACTER_SECTIONS } from '../../../../lib/crypto/characterSections';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { base64ByteLength, MAX_SECTION_BODY_BYTES, parseSealedSections, toCharacterSection, toSectionArgs } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { toNpcBlockReason, type NpcBlocker } from '../../../../lib/characters/npcBlockers';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES * CHARACTER_SECTIONS.length + 16_000;
/** Largest value of the database's integer */
const MAX_KEY_VERSION = 2_147_483_647;

/** Open fights one conversion may name (the database's limit: one running and ten paused) */
const ABSENT_MAX = 20;
const SEQ_MAX = 1_000_000;

/**
 * Answers `{ blockers: [{ reason, refId }], untracked: [id] }`; without
 * blockers the character can become an NPC. `untracked` are open fights from
 * before the bookings, where only the browser can tell who takes part.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const { data, error } = await supabase.rpc('npc_conversion_blockers', { p_character_id: characterId });
  if (error) return characterWriteError(error, locale);
  const blockers = data.flatMap((row): NpcBlocker[] => {
    const reason = toNpcBlockReason(row.reason);
    return reason ? [{ reason, refId: row.ref_id }] : [];
  });
  // A reason this version doesn't know still blocks: never answer "free"
  if (blockers.length < data.length) return errorResponse('conversionBlocked', 409, locale);
  const fights = blockers.flatMap(({ reason, refId }) => (refId && (reason === 'fight_running' || reason === 'fight_paused') ? [refId] : []));
  if (fights.length === 0) return json({ success: true, blockers, untracked: [] });
  // Characters who joined such a fight later have a booking nevertheless
  const [{ data: rows, error: fightsError }, { data: known, error: knownError }] = await Promise.all([
    supabase.from('campaign_encounters').select('id').in('id', fights).eq('tracks_bookings', false),
    supabase.from('campaign_encounter_bookings').select('encounter_id').in('encounter_id', fights).eq('character_id', characterId),
  ]);
  const failed = fightsError ?? knownError;
  if (failed || !rows || !known) return failed ? characterWriteError(failed, locale) : errorResponse('loadFailed', 500, locale);
  return json({ success: true, blockers, untracked: rows.map((row) => row.id).filter((id) => !known.some((row) => row.encounter_id === id)) });
};

/** Body: `{ sections: [{ section, envelope }], grants: [{ section, campaignKeyVersion, wrappedKey }], absent? }`, all four sections; `absent: [{ id, seq }]` are open fights the character never joined, read up to event `seq` */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['sections', 'grants', 'absent'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { sections, grants: rawGrants, absent: rawAbsent = [] } = body.value;
  if (!Array.isArray(sections) || !Array.isArray(rawGrants) || rawGrants.length !== sections.length) return errorResponse('invalidRequest', 400, locale);

  const sealed = parseSealedSections(sections);
  if (!sealed) return errorResponse('invalidEnvelope', 400, locale);

  const grants = [];
  for (const entry of rawGrants as unknown[]) {
    const item = objectWith(entry, ['section', 'campaignKeyVersion', 'wrappedKey']);
    const section = item && toCharacterSection(item.section);
    if (!item || !section || !isInt(item.campaignKeyVersion, 1, MAX_KEY_VERSION) || base64ByteLength(item.wrappedKey, HYBRID_WRAPPED_BYTES) !== HYBRID_WRAPPED_BYTES) {
      return errorResponse('invalidEnvelope', 400, locale);
    }
    grants.push({ section, campaignKeyVersion: item.campaignKeyVersion, wrappedKey: item.wrappedKey as string });
  }

  if (!Array.isArray(rawAbsent) || rawAbsent.length > ABSENT_MAX) return errorResponse('invalidRequest', 400, locale);
  const absent = [];
  for (const entry of rawAbsent as unknown[]) {
    const item = objectWith(entry, ['id', 'seq']);
    if (!item || !isUuid(item.id) || !isInt(item.seq, 0, SEQ_MAX)) return errorResponse('invalidRequest', 400, locale);
    absent.push({ id: item.id, seq: item.seq });
  }

  const { data, error } = await supabase.rpc('convert_character_to_npc', {
    p_character_id: characterId,
    p_key_version: sealed[0].keyVersion,
    p_sections: toSectionArgs(sealed),
    p_grants: grants,
    ...(absent.length > 0 ? { p_absent: absent } : {}),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true, publicId: data });
};
