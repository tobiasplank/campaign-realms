/**
 * POST /api/characters/<id>/edit: the owner ends the edit a DM role made
 * (src/lib/characters/edits.ts). Body: `{ edit: { id, revision }, sections, snapshot?, unkept? }`
 * - `sections`: the new revisions the owner's browser sealed, or null when
 *   they keep their character as it is.
 * - `snapshot`: the new sheet for the author's approval, when it is exactly
 *   the one they signed.
 * - `unkept`: go on although no checkpoint fits into the storage.
 * The database does all of it in one step or nothing.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isInt, isUuid, objectWith } from '../../../../lib/validate';
import { isCiphertextTierSize } from '../../../../lib/crypto/padding';
import { characterRequest, characterWriteError, errorResponse } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, MAX_SECTION_BODY_BYTES, parseSealedSections, toSectionArgs } from '../../../../lib/characters/wire';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES * 4;
const MAX_COUNTER = 2 ** 31 - 1;

/** `undefined`: malformed */
function readSnapshot(value: unknown): { iv: string; ct: string } | null | undefined {
  if (value === undefined) return null;
  const { iv, ct } = objectWith(value, ['iv', 'ct']) ?? {};
  const length = base64ByteLength(ct, 256 * 1024);
  if (typeof iv !== 'string' || typeof ct !== 'string' || base64ByteLength(iv, 12) !== 12 || length === null || !isCiphertextTierSize(length)) return undefined;
  return { iv, ct };
}

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const characterId = context.params.id;
  if (!isUuid(characterId)) return errorResponse('invalidRequest', 400, locale);
  const body = await readJsonObject(context.request, ['edit', 'sections', 'snapshot', 'unkept'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { sections, unkept } = body.value;
  const { id: editId, revision } = objectWith(body.value.edit, ['id', 'revision']) ?? {};
  const snapshot = readSnapshot(body.value.snapshot);
  if (!isUuid(editId) || !isInt(revision, 1, MAX_COUNTER) || snapshot === undefined || (unkept !== undefined && unkept !== true)) return errorResponse('invalidRequest', 400, locale);

  let args = null;
  if (sections !== null) {
    const sealed = Array.isArray(sections) && sections.length === 0 ? [] : parseSealedSections(sections);
    if (!sealed) return errorResponse('invalidEnvelope', 400, locale);
    if (sealed.length > 0) {
      const { data: character, error } = await supabase.from('characters').select('key_version').eq('id', characterId).maybeSingle();
      if (error) return characterWriteError(error, locale);
      if (character?.key_version !== sealed[0].keyVersion) return errorResponse('keyVersionConflict', 409, locale);
    }
    args = toSectionArgs(sealed);
  }
  const { error } = await supabase.rpc('settle_character_edit', {
    p_character_id: characterId,
    p_edit_id: editId,
    p_revision: revision,
    // The generated type can't say that a jsonb argument may be null: the owner keeps their character
    p_sections: args,
    ...(snapshot ? { p_snapshot_iv: base64ToBytea(snapshot.iv), p_snapshot: base64ToBytea(snapshot.ct) } : {}),
    ...(unkept ? { p_unkept: true } : {}),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};
