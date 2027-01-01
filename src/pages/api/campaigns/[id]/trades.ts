/**
 * Trade negotiations between characters (migration trade_negotiations).
 *
 * GET  ?character=<id>  open negotiations of that character the caller may
 *      read (RLS: both sides, DM roles), newest first, and the papers on its
 *      tables with their authors' signing keys (tradePaperWire.ts).
 * POST one action per request:
 *      { open: { fromId, toId, entries } }            starts a negotiation
 *      { revise: { tradeId, distributionId, entries } } puts a new state on the table
 *      { confirm: { tradeId, distributionId, confirmed } } confirms the current state
 *      { cancel: { tradeId } }                         ends the negotiation
 *
 * `entries` is the pair of sealed inventory entries of the state (one per
 * character). `open` and `revise` may carry `papers`, all documents of the
 * caller's side; without the key those on the table stay. Contents are end-to-end encrypted; the server checks sizes
 * and who acts for which side.
 */
import type { APIRoute } from 'astro';
import { translate } from '../../../../i18n';
import { json, readJsonBody } from '../../../../lib/http';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import { parseLaidPapers, toLaidPapers, type StoredTradePaper } from '../../../../lib/campaign/tradePaperWire';
import type { SigningPublicKeys } from '../../../../lib/crypto/types';
import { characterRequest, errorResponse, UUID } from '../../../../lib/characters/server';
import { characterEntryJson, isCharacterEntry } from '../../../../lib/campaign/inventoryEntryCheck';
import type { CharacterEntryWrite } from '../../../../lib/campaign/inventoryWire';
import type { StoredTrade } from '../../../../lib/campaign/tradeWire';
import { errorCode, logApiError } from '../../../../lib/api/errors';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { hasOnly, isObject } from '../../../../lib/validate';

const MAX_BODY_BYTES = 300_000;

/** What a member should hear about a paper; the page shows these texts */
const PAPER_ERRORS: Record<string, string> = { paper_on_table: 'onTable', handover_conflict: 'moved' };

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isPair = (value: unknown): value is CharacterEntryWrite[] => Array.isArray(value) && value.length === 2 && value.every(isCharacterEntry);
const exactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

function rpcError(error: { code?: string; message: string; details?: string }, locale: Parameters<typeof errorResponse>[2], what: string): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const paper = PAPER_ERRORS[error.details ?? ''];
  if (paper) return json({ success: false, error: translate(locale, `documents.trade.errors.${paper}`), code: error.details }, 409);
  if (error.code === '42501') {
    logApiError('trades', 'Refused by the database', error);
    return errorResponse('forbidden', 403, locale);
  }
  if (error.code === '40001') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '23514' || error.code === '22023') return errorResponse('invalidRequest', 400, locale);
  if (error.code === 'P0002' || error.code === '23503') return errorResponse('notFound', 404, locale);
  console.error(`[trades] ${what} failed:`, errorCode(error));
  return errorResponse('serverError', 500, locale);
}

type ServerClient = Exclude<Awaited<ReturnType<typeof characterRequest>>, Response>['supabase'];

/** The papers on the tables of a character; the function names a document only to whoever may know it */
async function loadPapers(supabase: ServerClient, campaignId: string, characterId: string): Promise<{ papers: StoredTradePaper[]; paperAuthors: Record<string, SigningPublicKeys> } | null> {
  const { data, error } = await supabase.rpc('campaign_trade_papers', { p_campaign_id: campaignId, p_character_id: characterId });
  if (error) {
    console.error('[trades] Loading the papers failed:', errorCode(error));
    return null;
  }
  if (data.length === 0) return { papers: [], paperAuthors: {} };
  // Trades that wait for their check are not in the list above; DM pages need their sides (RLS as there)
  const { data: trades, error: unread } = await supabase
    .from('campaign_trades')
    .select('id, from_character_id, to_character_id')
    .in('id', [...new Set(data.map((row) => row.trade_id))]);
  if (unread) {
    console.error('[trades] Loading the sides failed:', errorCode(unread));
    return null;
  }
  const papers = data.flatMap((row): StoredTradePaper[] => {
    const trade = trades.find((entry) => entry.id === row.trade_id);
    const [iv, ciphertext, signature, wrappedKey] = [row.label_iv, row.label, row.label_signature, row.wrapped_key].map(byteaToBase64);
    // The trade ended in between
    if (!trade) return [];
    if (!iv || !ciphertext || !signature || !wrappedKey) return [];
    // The generated types don't know which columns of a function may be null
    const { document_id: documentId, label_author: authorId, dm_key_version: dmKeyVersion }: { document_id: string | null; label_author: string | null; dm_key_version: number | null } = row;
    return [{ id: row.id, tradeId: row.trade_id, distributionId: row.distribution_id, side: row.side === 'to' ? 'to' : 'from', giverId: row.side === 'to' ? trade.to_character_id : trade.from_character_id, documentId, gone: row.gone, sealed: { iv, ciphertext, signature }, authorId, wrappedKey, dmKeyVersion }];
  });
  const authorIds = [...new Set(papers.flatMap((paper) => paper.authorId ?? []))];
  const paperAuthors: Record<string, SigningPublicKeys> = {};
  if (authorIds.length > 0) {
    const { data: profiles, error: failed } = await supabase.from('profiles').select('id, public_key_ed25519, public_key_mldsa').in('id', authorIds);
    if (failed) {
      console.error('[trades] Loading the authors failed:', errorCode(failed));
      return null;
    }
    for (const profile of profiles) if (profile.public_key_ed25519 && profile.public_key_mldsa) paperAuthors[profile.id] = { ed25519PublicKey: profile.public_key_ed25519, mldsaPublicKey: profile.public_key_mldsa };
  }
  return { papers, paperAuthors };
}

export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  const characterId = context.url.searchParams.get('character') ?? '';
  if (!UUID.test(campaignId) || !UUID.test(characterId)) return errorResponse('notFound', 404, locale);
  const { data, error } = await supabase
    .from('campaign_trades')
    .select('id, from_character_id, to_character_id, created_by, status, distribution_id, changed_by_side, from_confirmed, to_confirmed, created_at, updated_at')
    .eq('campaign_id', campaignId)
    .eq('status', 'open')
    .or(`from_character_id.eq.${characterId},to_character_id.eq.${characterId}`)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) {
    console.error('[trades] Loading failed:', errorCode(error));
    return errorResponse('serverError', 500, locale);
  }
  const laid = await loadPapers(supabase, campaignId, characterId);
  if (!laid) return errorResponse('serverError', 500, locale);
  const trades: StoredTrade[] = (data ?? []).map((row) => ({
    id: row.id,
    fromId: row.from_character_id,
    toId: row.to_character_id,
    createdBy: row.created_by ?? '',
    distributionId: row.distribution_id,
    changedBy: row.changed_by_side === 'to' ? 'to' : 'from',
    fromConfirmed: row.from_confirmed,
    toConfirmed: row.to_confirmed,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  return json({ success: true, trades, ...laid });
};

export const POST: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return errorResponse('notFound', 404, locale);
  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return errorResponse('invalidRequest', body.status, locale);
  const input = body.value;
  if (!isObject(input) || Object.keys(input).length !== 1) return errorResponse('invalidRequest', 400, locale);

  if ('open' in input) {
    const open = input.open;
    if (!isObject(open) || !hasOnly(open, ['fromId', 'toId', 'entries', 'papers']) || !isUuid(open.fromId) || !isUuid(open.toId) || open.fromId === open.toId || !isPair(open.entries)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const papers = open.papers === undefined ? undefined : parseLaidPapers(open.papers);
    if (papers === null) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('open_character_trade', {
      p_campaign_id: campaignId,
      p_from: open.fromId,
      p_to: open.toId,
      p_entries: open.entries.map(characterEntryJson),
      ...(papers ? { p_papers: toLaidPapers(papers) } : {}),
    });
    if (error) return rpcError(error, locale, 'Opening a trade');
    return json({ success: true, tradeId: data });
  }

  if ('revise' in input) {
    const revise = input.revise;
    if (!isObject(revise) || !hasOnly(revise, ['tradeId', 'distributionId', 'entries', 'papers']) || !isUuid(revise.tradeId) || !isUuid(revise.distributionId) || !isPair(revise.entries)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const papers = revise.papers === undefined ? undefined : parseLaidPapers(revise.papers);
    if (papers === null) return errorResponse('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('revise_character_trade', {
      p_trade_id: revise.tradeId,
      p_distribution_id: revise.distributionId,
      p_entries: revise.entries.map(characterEntryJson),
      ...(papers ? { p_papers: toLaidPapers(papers) } : {}),
    });
    if (error) return rpcError(error, locale, 'Changing a trade');
    return json({ success: true, distributionId: data });
  }

  if ('confirm' in input) {
    const confirm = input.confirm;
    if (!isObject(confirm) || !exactly(confirm, ['tradeId', 'distributionId', 'confirmed']) || !isUuid(confirm.tradeId) || !isUuid(confirm.distributionId) || typeof confirm.confirmed !== 'boolean') {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('confirm_character_trade', {
      p_trade_id: confirm.tradeId,
      p_distribution_id: confirm.distributionId,
      p_confirmed: confirm.confirmed,
    });
    if (error) return rpcError(error, locale, 'Confirming a trade');
    return json({ success: true, status: data === 'completed' ? 'completed' : 'open' });
  }

  if ('cancel' in input) {
    const cancel = input.cancel;
    if (!isObject(cancel) || !exactly(cancel, ['tradeId']) || !isUuid(cancel.tradeId)) return errorResponse('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('cancel_character_trade', { p_trade_id: cancel.tradeId });
    if (error) return rpcError(error, locale, 'Ending a trade');
    return json({ success: true });
  }

  return errorResponse('invalidRequest', 400, locale);
};
