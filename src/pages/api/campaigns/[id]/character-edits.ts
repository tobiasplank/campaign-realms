/**
 * What DM roles changed on a player's character, until the player's browser
 * takes it over (src/lib/characters/edits.ts).
 *
 * GET    ?character=<id>               the waiting edit (RLS: DM roles and the owner)
 * PUT                                  DM roles store it (create or next revision)
 * DELETE ?character=<id>&edit=<id>&revision=<n>  DM roles take it back
 *
 * The owner ends it with POST /api/characters/<id>/edit. Contents are
 * end-to-end encrypted; the server checks sizes only.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isInt, isUuid, objectWith } from '../../../../lib/validate';
import { characterRequest, characterWriteError, errorResponse, loadPeople, savedLogId } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { isSealedPart, isWrapped } from '../../../../lib/characters/sealedPart';
import type { EditApproval, EditRef, EditResponse, StoredEdit } from '../../../../lib/characters/editWire';
import { HYBRID_SIGNATURE_BYTES } from '../../../../lib/crypto/signing';

const MAX_BODY_BYTES = 400_000;
const COUNTER_MAX = 2 ** 31 - 2;

/** `undefined`: malformed */
function readApproval(value: unknown): EditApproval | null | undefined {
  if (value === null) return null;
  const entry = objectWith(value, ['revision', 'sheetHash', 'signature']);
  if (!entry || !isInt(entry.revision, 2, COUNTER_MAX)) return undefined;
  const { sheetHash, signature } = entry;
  if (typeof sheetHash !== 'string' || typeof signature !== 'string') return undefined;
  if (base64ByteLength(sheetHash, 32) !== 32 || base64ByteLength(signature, HYBRID_SIGNATURE_BYTES) !== HYBRID_SIGNATURE_BYTES) return undefined;
  return { revision: entry.revision, sheetHash, signature };
}

/** `undefined`: malformed */
function readFormer(value: unknown): EditRef | null | undefined {
  if (value === null) return null;
  const entry = objectWith(value, ['id', 'revision']);
  return entry && isUuid(entry.id) && isInt(entry.revision, 1, COUNTER_MAX) ? { id: entry.id, revision: entry.revision } : undefined;
}

export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id;
  const characterId = context.url.searchParams.get('character');
  if (!isUuid(campaignId) || !isUuid(characterId)) return errorResponse('notFound', 404, locale);

  // RLS: members see the character row, only DM roles and the owner its edit
  const [character, row] = await Promise.all([
    supabase.from('characters').select('owner_id').eq('id', characterId).eq('campaign_id', campaignId).maybeSingle(),
    supabase
      .from('character_edits')
      .select('id, revision, author_id, dm_key_version, dm_wrapped_key, owner_wrapped_key, iv, ciphertext, signature, sheet_revision, sheet_hash, sheet_signature, updated_at')
      .eq('character_id', characterId)
      .eq('campaign_id', campaignId)
      .maybeSingle(),
  ]);
  const failed = character.error ?? row.error;
  if (failed) return characterWriteError(failed, locale);
  if (!character.data) return errorResponse('notFound', 404, locale);
  const ownerId = character.data.owner_id;
  const [people, keys] = await Promise.all([
    loadPeople(supabase, [ownerId, ...(row.data ? [row.data.author_id] : [])]),
    supabase.from('profiles').select('public_key_x25519, public_key_mlkem').eq('id', ownerId).maybeSingle(),
  ]);

  let edit: StoredEdit | null = null;
  if (row.data) {
    const { data } = row;
    // Without the author's keys the browser could not tell an edit from a damaged one: it asks again later
    const author = people.get(data.author_id);
    if (!author?.signingKeys) return errorResponse('loadFailed', 500, locale);
    const [dmWrappedKey, ownerWrappedKey, iv, ciphertext, signature, sheetHash, sheetSignature] = [data.dm_wrapped_key, data.owner_wrapped_key, data.iv, data.ciphertext, data.signature, data.sheet_hash, data.sheet_signature].map(byteaToBase64);
    if (!dmWrappedKey || !ownerWrappedKey || !iv || !ciphertext || !signature) return errorResponse('loadFailed', 500, locale);
    edit = {
      id: data.id,
      revision: data.revision,
      dmKeyVersion: data.dm_key_version,
      dmWrappedKey,
      ownerWrappedKey,
      part: { iv, ciphertext, signature },
      approval: data.sheet_revision !== null && sheetHash && sheetSignature ? { revision: data.sheet_revision, sheetHash, signature: sheetSignature } : null,
      author,
      updatedAt: data.updated_at,
    };
  }
  if (keys.error) return characterWriteError(keys.error, locale);
  const { public_key_x25519: x25519PublicKey, public_key_mlkem: mlkemPublicKey } = keys.data ?? {};
  const body: EditResponse = {
    edit,
    owner: { id: ownerId, signingKeys: people.get(ownerId)?.signingKeys ?? null, publicKeys: x25519PublicKey && mlkemPublicKey ? { x25519PublicKey, mlkemPublicKey } : null },
  };
  return json({ success: true, ...body });
};

export const PUT: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale } = request;
  const campaignId = context.params.id;
  if (!isUuid(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonObject(context.request, ['characterId', 'former', 'dmKeyVersion', 'dmWrappedKey', 'ownerWrappedKey', 'part', 'approval'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { characterId, dmKeyVersion, dmWrappedKey, ownerWrappedKey, part } = body.value;
  const former = readFormer(body.value.former);
  const approval = readApproval(body.value.approval);
  if (!isUuid(characterId) || former === undefined || !isInt(dmKeyVersion, 1, COUNTER_MAX) || !isWrapped(dmWrappedKey) || !isWrapped(ownerWrappedKey) || !isSealedPart(part) || approval === undefined) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const row = {
    dm_key_version: dmKeyVersion,
    dm_wrapped_key: base64ToBytea(dmWrappedKey),
    owner_wrapped_key: base64ToBytea(ownerWrappedKey),
    iv: base64ToBytea(part.iv),
    ciphertext: base64ToBytea(part.ciphertext),
    signature: base64ToBytea(part.signature),
    sheet_revision: approval?.revision ?? null,
    sheet_hash: approval ? base64ToBytea(approval.sheetHash) : null,
    sheet_signature: approval ? base64ToBytea(approval.signature) : null,
  };
  // The trigger counts the revision; the filter on the current one detects concurrent writes
  const { error, count } =
    former === null
      ? await supabase.from('character_edits').insert({ campaign_id: campaignId, character_id: characterId, author_id: userId, ...row }, { count: 'exact' })
      : await supabase.from('character_edits').update(row, { count: 'exact' }).eq('character_id', characterId).eq('campaign_id', campaignId).eq('id', former.id).eq('revision', former.revision);
  if (error) return characterWriteError(error, locale);
  if (count === 0) return errorResponse('editTaken', 409, locale);
  return json({ success: true, revision: (former?.revision ?? 0) + 1, logId: await savedLogId(supabase, userId, characterId, 'character.edited') });
};

export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id;
  const characterId = context.url.searchParams.get('character');
  const editId = context.url.searchParams.get('edit');
  const revision = context.url.searchParams.get('revision') ?? '';
  if (!isUuid(campaignId) || !isUuid(characterId)) return errorResponse('notFound', 404, locale);
  if (!isUuid(editId) || !/^[1-9]\d{0,8}$/.test(revision)) return errorResponse('invalidRequest', 400, locale);
  const { error, count } = await supabase.from('character_edits').delete({ count: 'exact' }).eq('character_id', characterId).eq('campaign_id', campaignId).eq('id', editId).eq('revision', Number(revision));
  if (error) return characterWriteError(error, locale);
  if (count === 0) return errorResponse('editTaken', 409, locale);
  return json({ success: true });
};
