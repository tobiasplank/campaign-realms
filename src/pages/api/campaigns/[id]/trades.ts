/**
 * Trade negotiations between characters (migration trade_negotiations).
 *
 * GET  ?character=<id>  open negotiations of that character the caller may
 *      read (RLS: both sides, DM roles), newest first.
 * POST one action per request:
 *      { open: { fromId, toId, entries } }            starts a negotiation
 *      { revise: { tradeId, distributionId, entries } } puts a new state on the table
 *      { confirm: { tradeId, distributionId, confirmed } } confirms the current state
 *      { cancel: { tradeId } }                         ends the negotiation
 *
 * `entries` is the pair of sealed inventory entries of the state (one per
 * character). Contents are end-to-end encrypted; the server checks sizes
 * and who acts for which side.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { characterRequest, errorResponse, UUID } from '../../../../lib/characters/server';
import { readJsonBody } from '../../../../lib/characters/wire';
import { characterEntryJson, isCharacterEntry } from '../../../../lib/campaign/inventoryEntryCheck';
import type { CharacterEntryWrite } from '../../../../lib/campaign/inventoryWire';
import type { StoredTrade } from '../../../../lib/campaign/tradeWire';
import { errorCode } from '../../../../lib/api/errors';
import { limitErrorResponse } from '../../../../lib/storage/media';

const MAX_BODY_BYTES = 300_000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isPair = (value: unknown): value is CharacterEntryWrite[] => Array.isArray(value) && value.length === 2 && value.every(isCharacterEntry);
const exactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

function rpcError(error: { code?: string; message: string; details?: string }, locale: Parameters<typeof errorResponse>[2], what: string): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '42501') return errorResponse('forbidden', 403, locale);
  if (error.code === '40001') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '23514' || error.code === '22023') return errorResponse('invalidRequest', 400, locale);
  if (error.code === 'P0002' || error.code === '23503') return errorResponse('notFound', 404, locale);
  console.error(`[trades] ${what} failed:`, errorCode(error));
  return errorResponse('serverError', 500, locale);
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
  const trades: StoredTrade[] = (data ?? []).map((row) => ({
    id: row.id,
    fromId: row.from_character_id,
    toId: row.to_character_id,
    createdBy: row.created_by,
    distributionId: row.distribution_id,
    changedBy: row.changed_by_side === 'to' ? 'to' : 'from',
    fromConfirmed: row.from_confirmed,
    toConfirmed: row.to_confirmed,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  return json({ success: true, trades });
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
    if (!isObject(open) || !exactly(open, ['fromId', 'toId', 'entries']) || !isUuid(open.fromId) || !isUuid(open.toId) || open.fromId === open.toId || !isPair(open.entries)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('open_character_trade', {
      p_campaign_id: campaignId,
      p_from: open.fromId,
      p_to: open.toId,
      p_entries: open.entries.map(characterEntryJson),
    });
    if (error) return rpcError(error, locale, 'Opening a trade');
    return json({ success: true, tradeId: data });
  }

  if ('revise' in input) {
    const revise = input.revise;
    if (!isObject(revise) || !exactly(revise, ['tradeId', 'distributionId', 'entries']) || !isUuid(revise.tradeId) || !isUuid(revise.distributionId) || !isPair(revise.entries)) {
      return errorResponse('invalidRequest', 400, locale);
    }
    const { data, error } = await supabase.rpc('revise_character_trade', {
      p_trade_id: revise.tradeId,
      p_distribution_id: revise.distributionId,
      p_entries: revise.entries.map(characterEntryJson),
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
