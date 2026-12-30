/**
 * Character proposals of the takeover (plan section 7.11, phase 10c).
 *
 * GET    ?character=<id>  the proposal (RLS: DM roles always, the owner once
 *                         sent) with the keys the browser needs to verify
 * PUT    DM roles write the DM part (create or next revision) and the status
 * POST   the owner answers the current revision
 * PATCH  DM roles have opened the answers to a revision; they no longer wait
 * DELETE ?character=<id>  DM roles close the takeover; with &revision=<n> they
 *                         take back that revision while it waits for its answer
 *
 * Contents are end-to-end encrypted; the server checks sizes only.
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../../lib/api/errors';
import { json, readJsonObject } from '../../../../lib/http';
import { characterRequest, characterWriteError, errorResponse, UUID } from '../../../../lib/characters/server';
import { base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { isSealedPart, isWrapped } from '../../../../lib/characters/sealedPart';
import { toProposalStatus, type ProposalResponse, type StoredProposal } from '../../../../lib/characters/proposalWire';
import type { SealedProposalPart } from '../../../../lib/crypto/characterProposals';

const MAX_BODY_BYTES = 400_000;
const COLUMNS =
  'status, revision, author_id, dm_key_version, dm_wrapped_key, owner_wrapped_key, dm_iv, dm_ciphertext, dm_signature, player_revision, player_iv, player_ciphertext, player_signature, updated_at';

const isCounter = (value: unknown, min = 1): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value < 2 ** 31;

const dmRow = (part: SealedProposalPart) => ({
  dm_iv: base64ToBytea(part.iv),
  dm_ciphertext: base64ToBytea(part.ciphertext),
  dm_signature: base64ToBytea(part.signature),
});
const playerRow = (part: SealedProposalPart) => ({
  player_iv: base64ToBytea(part.iv),
  player_ciphertext: base64ToBytea(part.ciphertext),
  player_signature: base64ToBytea(part.signature),
});

function rowToProposal(row: Record<string, unknown>): StoredProposal | null {
  const status = toProposalStatus(row.status);
  const read = (column: string) => byteaToBase64(row[column]);
  const dm = { iv: read('dm_iv'), ciphertext: read('dm_ciphertext'), signature: read('dm_signature') };
  const player = { iv: read('player_iv'), ciphertext: read('player_ciphertext'), signature: read('player_signature') };
  const dmWrappedKey = read('dm_wrapped_key');
  const ownerWrappedKey = read('owner_wrapped_key');
  const { revision, author_id: authorId, dm_key_version: dmKeyVersion, player_revision: playerRevision, updated_at: updatedAt } = row;
  if (!status || !dm.iv || !dm.ciphertext || !dm.signature || !dmWrappedKey || !ownerWrappedKey) return null;
  if (typeof revision !== 'number' || typeof authorId !== 'string' || typeof dmKeyVersion !== 'number') return null;
  if (typeof playerRevision !== 'number' || typeof updatedAt !== 'string') return null;
  return {
    status,
    revision,
    authorId,
    dmKeyVersion,
    dmWrappedKey,
    ownerWrappedKey,
    dm: { iv: dm.iv, ciphertext: dm.ciphertext, signature: dm.signature },
    playerRevision,
    player: player.iv && player.ciphertext && player.signature ? { iv: player.iv, ciphertext: player.ciphertext, signature: player.signature } : null,
    updatedAt,
  };
}

export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const characterId = context.url.searchParams.get('character') ?? '';
  if (!UUID.test(campaignId) || !UUID.test(characterId)) return errorResponse('notFound', 404, locale);

  // RLS: members see the character row; others get nothing
  const { data: character, error: characterError } = await supabase.from('characters').select('owner_id').eq('id', characterId).eq('campaign_id', campaignId).maybeSingle();
  // "No proposal" would let a DM start a second one over it
  const unread = (error: { code?: string | null }) => {
    logApiError('characters', 'Loading the proposal failed', error);
    return errorResponse('loadFailed', 500, locale);
  };
  if (characterError) return unread(characterError);
  if (!character) return errorResponse('notFound', 404, locale);
  const { data: row, error: rowError } = await supabase.from('character_proposals').select(COLUMNS).eq('character_id', characterId).eq('campaign_id', campaignId).maybeSingle();
  if (rowError) return unread(rowError);
  const proposal = row ? rowToProposal(row) : null;
  const ids = [character.owner_id, ...(proposal ? [proposal.authorId] : [])];
  const { data: profiles, error: profileError } = await supabase.from('profiles').select('id, public_key_ed25519, public_key_mldsa, public_key_x25519, public_key_mlkem').in('id', ids);
  if (profileError) return unread(profileError);
  const signing = (id: string) => {
    const profile = profiles?.find((entry) => entry.id === id);
    return profile?.public_key_ed25519 && profile.public_key_mldsa ? { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa } : null;
  };
  const ownerProfile = profiles?.find((entry) => entry.id === character.owner_id);
  const body: ProposalResponse = {
    proposal,
    owner: {
      id: character.owner_id,
      signingKeys: signing(character.owner_id),
      publicKeys:
        ownerProfile?.public_key_x25519 && ownerProfile.public_key_mlkem
          ? { x25519PublicKey: ownerProfile.public_key_x25519, mlkemPublicKey: ownerProfile.public_key_mlkem }
          : null,
    },
    author: proposal ? signing(proposal.authorId) : null,
  };
  return json({ success: true, ...body });
};

export const PUT: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonObject(context.request, ['characterId', 'status', 'revision', 'dmKeyVersion', 'dmWrappedKey', 'ownerWrappedKey', 'dm'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const input = body.value;
  if (
    typeof input.characterId !== 'string' ||
    !UUID.test(input.characterId) ||
    (input.status !== 'draft' && input.status !== 'sent') ||
    !isCounter(input.revision, 0) ||
    !isCounter(input.dmKeyVersion) ||
    !isWrapped(input.dmWrappedKey) ||
    !isWrapped(input.ownerWrappedKey) ||
    !isSealedPart(input.dm)
  ) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const row = {
    status: input.status as 'draft' | 'sent',
    dm_key_version: input.dmKeyVersion,
    dm_wrapped_key: base64ToBytea(input.dmWrappedKey),
    owner_wrapped_key: base64ToBytea(input.ownerWrappedKey),
    ...dmRow(input.dm),
  };
  // The trigger counts the revision; the filter on the current one detects concurrent writes
  const { error, count } =
    input.revision === 0
      ? await supabase
          .from('character_proposals')
          .insert({ campaign_id: campaignId, character_id: input.characterId, author_id: request.userId, ...row }, { count: 'exact' })
      : await supabase
          .from('character_proposals')
          .update(row, { count: 'exact' })
          .eq('character_id', input.characterId)
          .eq('campaign_id', campaignId)
          .eq('revision', input.revision);
  if (error) return characterWriteError(error, locale);
  if (count === 0) return errorResponse('revisionConflict', 409, locale);
  return json({ success: true, revision: input.revision + 1 });
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonObject(context.request, ['characterId', 'revision', 'player'], MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const input = body.value;
  if (typeof input.characterId !== 'string' || !UUID.test(input.characterId) || !isCounter(input.revision) || !isSealedPart(input.player)) {
    return errorResponse('invalidRequest', 400, locale);
  }
  const { error, count } = await supabase
    .from('character_proposals')
    .update({ player_revision: input.revision, ...playerRow(input.player) }, { count: 'exact' })
    .eq('character_id', input.characterId)
    .eq('campaign_id', campaignId)
    .eq('revision', input.revision);
  if (error) return characterWriteError(error, locale);
  if (count === 0) return errorResponse('revisionConflict', 409, locale);
  return json({ success: true });
};

export const PATCH: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonObject(context.request, ['characterId', 'revision'], 1000);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const { characterId, revision } = body.value;
  if (typeof characterId !== 'string' || !UUID.test(characterId) || !isCounter(revision)) return errorResponse('invalidRequest', 400, locale);
  // The trigger sets the time and refuses everyone but DM roles. Nothing left to mark is no failure: another DM role was first
  const { error } = await supabase
    .from('character_proposals')
    .update({ answers_seen_at: new Date().toISOString() })
    .eq('character_id', characterId)
    .eq('campaign_id', campaignId)
    .eq('revision', revision)
    .eq('status', 'answered')
    .is('answers_seen_at', null);
  if (error) return characterWriteError(error, locale);
  return json({ success: true });
};

export const DELETE: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const characterId = context.url.searchParams.get('character') ?? '';
  if (!UUID.test(campaignId) || !UUID.test(characterId)) return errorResponse('notFound', 404, locale);
  const revision = context.url.searchParams.get('revision');
  if (revision !== null && !/^[1-9]\d{0,8}$/.test(revision)) return errorResponse('invalidRequest', 400, locale);
  const closing = supabase.from('character_proposals').delete({ count: 'exact' }).eq('character_id', characterId).eq('campaign_id', campaignId);
  const { error, count } = await (revision === null ? closing : closing.eq('revision', Number(revision)).eq('status', 'sent'));
  if (error) return characterWriteError(error, locale);
  if (count === 0) return revision === null ? errorResponse('notFound', 404, locale) : errorResponse('revisionConflict', 409, locale);
  return json({ success: true });
};
