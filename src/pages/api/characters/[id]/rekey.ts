import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { CHARACTER_SECTIONS, parseSectionEnvelope } from '../../../../lib/crypto/characterSections';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { base64ByteLength, MAX_SECTION_BODY_BYTES, readJsonBody, toCharacterSection } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES * CHARACTER_SECTIONS.length + 16_000;

/**
 * Re-encrypts a character with new section keys and leaves its campaign
 * (owner removes it, or after a DM released it). Plan section 6.10.
 * Body: `{ sections: [{ section, envelope }], ownerGrants: [{ section, wrappedKey }] }`
 * Every existing section, sealed for key version + 1 at its next revision.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { sections, ownerGrants } = (body.value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(sections) || !Array.isArray(ownerGrants) || sections.length === 0 || sections.length > CHARACTER_SECTIONS.length) {
    return errorResponse('invalidRequest', 400, locale);
  }
  if (ownerGrants.length !== sections.length) return errorResponse('invalidRequest', 400, locale);

  const sealed = [];
  for (const entry of sections as unknown[]) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const section = toCharacterSection(item.section);
    const envelope = parseSectionEnvelope(item.envelope);
    if (!section || !envelope) return errorResponse('invalidEnvelope', 400, locale);
    sealed.push({ section, revision: envelope.revision, keyVersion: envelope.keyVersion, iv: envelope.iv, ciphertext: envelope.ct, signature: envelope.sig });
  }
  const keyVersions = new Set(sealed.map((item) => item.keyVersion));
  if (keyVersions.size !== 1) return errorResponse('invalidEnvelope', 400, locale);

  const grants = [];
  for (const entry of ownerGrants as unknown[]) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const section = toCharacterSection(item.section);
    if (!section || base64ByteLength(item.wrappedKey, HYBRID_WRAPPED_BYTES) !== HYBRID_WRAPPED_BYTES) {
      return errorResponse('invalidEnvelope', 400, locale);
    }
    grants.push({ section, wrappedKey: item.wrappedKey as string });
  }

  const { data: character } = await supabase.from('characters').select('key_version').eq('id', characterId).maybeSingle();
  if (!character) return errorResponse('notFound', 404, locale);
  if ([...keyVersions][0] !== character.key_version + 1) return errorResponse('keyVersionConflict', 409, locale);

  const { data, error } = await supabase.rpc('rekey_character', {
    p_character_id: characterId,
    p_sections: sealed.map(({ keyVersion: _keyVersion, ...rest }) => rest),
    p_owner_grants: grants,
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true, keyVersion: data });
};
