import type { APIRoute } from 'astro';
import { json } from '../../../../../lib/http';
import { parseSectionEnvelope } from '../../../../../lib/crypto/characterSections';
import {
  base64ToBytea,
  envelopeToSectionColumns,
  isWrappedKey,
  MAX_SECTION_BODY_BYTES,
  readJsonBody,
  toCharacterSection,
} from '../../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../../lib/characters/server';

/**
 * Stores a new revision of a section (plan section 6.6).
 * Body: `{ envelope, wrappedKey? }`
 * - `envelope`: `{ v: 1, iv, ct, sig, keyVersion, revision }`, strictly checked.
 * - `wrappedKey`: the section key wrapped for the owner; required for the
 *   first revision, ignored afterwards.
 *
 * The database enforces ownership (RLS), the key version, `revision = old
 * + 1`, size tiers, quotas and the rate limit. The route only checks shape
 * and size, and answers 409 when another tab saved in between.
 */
export const PUT: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;

  const characterId = context.params.id ?? '';
  const section = toCharacterSection(context.params.section);
  if (!UUID.test(characterId) || !section) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, MAX_SECTION_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { envelope: rawEnvelope, wrappedKey } = (body.value ?? {}) as Record<string, unknown>;
  const envelope = parseSectionEnvelope(rawEnvelope);
  if (!envelope) return errorResponse('invalidEnvelope', 400, locale);

  const columns = envelopeToSectionColumns(envelope);

  if (envelope.revision === 1) {
    if (!isWrappedKey(wrappedKey)) return errorResponse('invalidEnvelope', 400, locale);

    const { data: existing } = await supabase
      .from('character_sections')
      .select('revision')
      .eq('character_id', characterId)
      .eq('section', section)
      .maybeSingle();
    if (existing) return errorResponse('revisionConflict', 409, locale);

    // A grant left over from a failed first save is replaced.
    await supabase
      .from('character_key_grants')
      .delete()
      .eq('character_id', characterId)
      .eq('section', section)
      .eq('key_version', envelope.keyVersion)
      .eq('recipient_kind', 'owner');

    const { error: grantError } = await supabase.from('character_key_grants').insert({
      character_id: characterId,
      owner_id: userId,
      section,
      key_version: envelope.keyVersion,
      recipient_kind: 'owner',
      recipient_id: userId,
      wrapped_key: base64ToBytea(wrappedKey),
    });
    if (grantError) return characterWriteError(grantError, locale);

    const { error } = await supabase
      .from('character_sections')
      .insert({ character_id: characterId, owner_id: userId, section, ...columns });
    if (error) return characterWriteError(error, locale);
    return json({ success: true, revision: envelope.revision });
  }

  const { data, error } = await supabase
    .from('character_sections')
    .update(columns)
    .eq('character_id', characterId)
    .eq('section', section)
    .eq('revision', envelope.revision - 1)
    .select('revision');
  if (error) return characterWriteError(error, locale);
  if (!data?.length) return errorResponse('revisionConflict', 409, locale);
  return json({ success: true, revision: envelope.revision });
};
