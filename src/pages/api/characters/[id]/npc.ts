/**
 * /api/characters/<id>/npc: a DM role turns an own character of the campaign
 * into an NPC, for good (plan 20261221_plan_next_stage/04, FB-18).
 * GET lists what still stands in the way, with ids only; POST takes every
 * section re-encrypted for the DM key.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isInt, objectWith } from '../../../../lib/validate';
import { CHARACTER_SECTIONS } from '../../../../lib/crypto/characterSections';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { base64ByteLength, MAX_SECTION_BODY_BYTES, parseSealedSections, toCharacterSection, toSectionArgs } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { toNpcBlockReason, type NpcBlocker } from '../../../../lib/characters/npcBlockers';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES * CHARACTER_SECTIONS.length + 16_000;
/** Largest value of the database's integer */
const MAX_KEY_VERSION = 2_147_483_647;

/** Answers `{ blockers: [{ reason, refId }] }`; empty when the character can become an NPC */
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
  return json({ success: true, blockers });
};

/** Body: `{ sections: [{ section, envelope }], grants: [{ section, campaignKeyVersion, wrappedKey }] }`, all four sections */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['sections', 'grants'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { sections, grants: rawGrants } = body.value;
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

  const { data, error } = await supabase.rpc('convert_character_to_npc', {
    p_character_id: characterId,
    p_key_version: sealed[0].keyVersion,
    p_sections: toSectionArgs(sealed),
    p_grants: grants,
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true, publicId: data });
};
