/**
 * Trade negotiations between characters (migration trade_negotiations):
 * both sides put coins and items on the table, see the other side live and
 * confirm; the trade happens once both confirmed the same state. Every
 * state is a pair of pending inventory entries with both offers
 * (sealTradePair); the server only sees ids and flags.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from './keys';
import { fetchInventory, sealTradePair, type OpenedEntry } from './inventoryStore';
import type { TransferLine } from './inventory';
import type { StoredTrade, TradeSide } from './tradeWire';

export class TradeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const url = (campaignId: string) => `/api/campaigns/${campaignId}/trades`;

async function request<T>(campaignId: string, init: RequestInit = {}, query = ''): Promise<T> {
  const response = await fetch(`${url(campaignId)}${query}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new TradeError(response.status, body.error ?? `Request failed (${response.status})`);
  return body;
}

export const fetchTrades = (campaignId: string, characterId: string): Promise<StoredTrade[]> =>
  request<{ trades: StoredTrade[] }>(campaignId, {}, `?character=${characterId}`).then((body) => body.trades);

/** What each side puts on the table (positive counts) */
export interface TradeTable {
  from: TransferLine;
  to: TransferLine;
}

export const EMPTY_LINE: TransferLine = { coins: {}, items: [] };

/** The current table of a negotiation from the reader's own entry of its pair */
export function tableOf(trade: StoredTrade, entries: readonly OpenedEntry[]): TradeTable | null {
  const own = entries.find((opened) => opened.entry.distributionId === trade.distributionId && opened.entry.status === 'pending' && opened.change.offers);
  const offers = own?.change.offers;
  if (!offers) return null;
  return { from: offers[trade.fromId] ?? EMPTY_LINE, to: offers[trade.toId] ?? EMPTY_LINE };
}

async function sealTable(campaignId: string, keys: CampaignKeys, identity: Identity, fromId: string, toId: string, table: TradeTable) {
  const recipients = await fetchInventory(campaignId, [fromId, toId]);
  return sealTradePair(campaignId, keys, identity, recipients, fromId, toId, table.from, table.to, '', true);
}

export async function openTrade(campaignId: string, keys: CampaignKeys, identity: Identity, fromId: string, toId: string, offer: TransferLine): Promise<string> {
  const entries = await sealTable(campaignId, keys, identity, fromId, toId, { from: offer, to: EMPTY_LINE });
  const body = await request<{ tradeId: string }>(campaignId, { method: 'POST', body: JSON.stringify({ open: { fromId, toId, entries } }) });
  return body.tradeId;
}

/** Puts a new state on the table: the caller's side changed */
export async function reviseTrade(campaignId: string, keys: CampaignKeys, identity: Identity, trade: StoredTrade, table: TradeTable): Promise<string> {
  const entries = await sealTable(campaignId, keys, identity, trade.fromId, trade.toId, table);
  const body = await request<{ distributionId: string }>(campaignId, {
    method: 'POST',
    body: JSON.stringify({ revise: { tradeId: trade.id, distributionId: trade.distributionId, entries } }),
  });
  return body.distributionId;
}

export async function confirmTrade(campaignId: string, trade: StoredTrade, confirmed: boolean): Promise<'open' | 'completed'> {
  const body = await request<{ status: 'open' | 'completed' }>(campaignId, {
    method: 'POST',
    body: JSON.stringify({ confirm: { tradeId: trade.id, distributionId: trade.distributionId, confirmed } }),
  });
  return body.status;
}

export async function cancelTrade(campaignId: string, tradeId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ cancel: { tradeId } }) });
}

/** The side a character is on */
export const sideOf = (trade: StoredTrade, characterId: string): TradeSide => (trade.fromId === characterId ? 'from' : 'to');
export const otherSide = (side: TradeSide): TradeSide => (side === 'from' ? 'to' : 'from');
export const partnerOf = (trade: StoredTrade, characterId: string) => (trade.fromId === characterId ? trade.toId : trade.fromId);
