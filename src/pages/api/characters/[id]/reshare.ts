/**
 * POST /api/characters/<id>/reshare: re-wraps section keys for the current
 * campaign keys.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { objectWith } from '../../../../lib/validate';
import { CHARACTER_SECTIONS } from '../../../../lib/crypto/characterSections';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { base64ByteLength, MAX_SECTION_BODY_BYTES, parseSealedSections, toCharacterSection, toSectionArgs } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES * CHARACTER_SECTIONS.length + 24_000;
const MAX_GRANTS = CHARACTER_SECTIONS.length + 4;
const LAYOUT = { owner: HYBRID_WRAPPED_BYTES, campaign: SYMMETRIC_WRAPPED_BYTES, campaign_gm: HYBRID_WRAPPED_BYTES } as const;

/**
 * Re-encrypts a character inside its campaign with new section keys, after
 * the owner switched a sharing toggle off (plan section 6.3).
 * Body: `{ sections: [{ section, envelope }], grants: [{ section, recipientKind, campaignKeyVersion?, wrappedKey }] }`
 * The database function requires owner grants for every section plus the
 * card and sheet grants of the campaign.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['sections', 'grants'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { sections, grants } = body.value;
  const sealed = parseSealedSections(sections);
  if (!sealed) return errorResponse('invalidEnvelope', 400, locale);
  if (!Array.isArray(grants) || grants.length === 0 || grants.length > MAX_GRANTS) return errorResponse('invalidRequest', 400, locale);

  const cleaned = [];
  for (const entry of grants as unknown[]) {
    const grant = objectWith(entry, ['section', 'recipientKind', 'campaignKeyVersion', 'wrappedKey']);
    if (!grant) return errorResponse('invalidRequest', 400, locale);
    const section = toCharacterSection(grant.section);
    const kind = grant.recipientKind;
    if (!section || (kind !== 'owner' && kind !== 'campaign' && kind !== 'campaign_gm')) return errorResponse('invalidRequest', 400, locale);
    if (base64ByteLength(grant.wrappedKey, LAYOUT[kind]) !== LAYOUT[kind]) return errorResponse('invalidEnvelope', 400, locale);
    if (kind === 'owner') {
      cleaned.push({ section, recipientKind: kind, wrappedKey: grant.wrappedKey as string });
      continue;
    }
    if (!Number.isInteger(grant.campaignKeyVersion) || (grant.campaignKeyVersion as number) < 1) return errorResponse('invalidRequest', 400, locale);
    cleaned.push({ section, recipientKind: kind, campaignKeyVersion: grant.campaignKeyVersion as number, wrappedKey: grant.wrappedKey as string });
  }

  const { data: character } = await supabase.from('characters').select('key_version').eq('id', characterId).maybeSingle();
  if (!character) return errorResponse('notFound', 404, locale);
  if (sealed[0].keyVersion !== character.key_version + 1) return errorResponse('keyVersionConflict', 409, locale);

  const { data, error } = await supabase.rpc('reshare_character', {
    p_character_id: characterId,
    p_sections: toSectionArgs(sealed),
    p_grants: cleaned,
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true, keyVersion: data });
};
