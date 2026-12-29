/**
 * POST /api/characters/<id>/approve: a DM role approves the signed snapshot of
 * a character.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { objectWith } from '../../../../lib/validate';
import { HYBRID_SIGNATURE_BYTES } from '../../../../lib/crypto/signing';
import { isCiphertextTierSize } from '../../../../lib/crypto/padding';
import { base64ByteLength, base64ToBytea, MAX_SECTION_BODY_BYTES } from '../../../../lib/characters/wire';
import { characterRequest, characterWriteError, errorResponse, stateKept, UUID } from '../../../../lib/characters/server';

const MAX_BODY_BYTES = MAX_SECTION_BODY_BYTES + 8_000;
const MAX_COUNTER = 2 ** 31 - 1;

/**
 * A DM role approves the current sheet of a character (plan section 6.5).
 * Body: `{ revision, sheetHash, signature, snapshot: { iv, ct } }`
 * The signature covers character, campaign, revision, ruleset and the sheet
 * hash; clients verify it. The snapshot is the approved sheet, encrypted
 * with the sheet key, for later diffs.
 */
export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('invalidRequest', 400, locale);

  const body = await readJsonObject(context.request, ['revision', 'sheetHash', 'signature', 'snapshot'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { revision, sheetHash, signature, snapshot } = body.value;
  const { iv, ct } = objectWith(snapshot, ['iv', 'ct']) ?? {};
  if (!Number.isInteger(revision) || (revision as number) < 1 || (revision as number) > MAX_COUNTER) return errorResponse('invalidRequest', 400, locale);
  const ctLength = base64ByteLength(ct, 256 * 1024);
  if (
    base64ByteLength(sheetHash, 32) !== 32 ||
    base64ByteLength(signature, HYBRID_SIGNATURE_BYTES) !== HYBRID_SIGNATURE_BYTES ||
    base64ByteLength(iv, 12) !== 12 ||
    ctLength === null ||
    !isCiphertextTierSize(ctLength)
  ) {
    return errorResponse('invalidEnvelope', 400, locale);
  }

  const { data, error } = await supabase.rpc('approve_character', {
    p_character_id: characterId,
    p_revision: revision as number,
    p_sheet_hash: base64ToBytea(sheetHash as string),
    p_signature: base64ToBytea(signature as string),
    p_snapshot_iv: base64ToBytea(iv as string),
    p_snapshot: base64ToBytea(ct as string),
  });
  if (error) return characterWriteError(error, locale);
  return json({ success: true, id: data, kept: await stateKept(supabase, characterId) });
};
