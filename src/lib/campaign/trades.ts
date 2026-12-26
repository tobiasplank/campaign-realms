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
import { layPapers, type PaperDraft } from './tradePapers';
import { tradePapersFields, type TradePapersAnswer } from './tradePaperWire';
import { fetchWire } from '../api/client';
import { arr, bool, looseObject, obj, oneOf, str, type Parser } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';
import { isObject } from '../validate';

export class TradeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const url = (campaignId: string) => `/api/campaigns/${campaignId}/trades`;

const request = <T>(campaignId: string, init: RequestInit, parser: Parser<T>, query = ''): Promise<T> =>
  fetchWire(`${url(campaignId)}${query}`, init, parser, (status, message, body) =>
    // Only what became of a paper is worded for this place
    message && isObject(body) && typeof body.code === 'string' ? new ServerMessageError(message, status) : new TradeError(status, message ?? `Request failed (${status})`),
  );

const tradeWire: Parser<StoredTrade> = obj({
  id: str,
  fromId: str,
  toId: str,
  createdBy: str,
  distributionId: str,
  changedBy: oneOf(['from', 'to'] as const),
  fromConfirmed: bool,
  toConfirmed: bool,
  createdAt: str,
  updatedAt: str,
});

/** Open negotiations of a character and the papers on its tables, also of trades that wait for their check */
export const fetchTrades = (campaignId: string, characterId: string): Promise<{ trades: StoredTrade[]; laid: TradePapersAnswer }> =>
  request(campaignId, {}, looseObject({ trades: arr(tradeWire), ...tradePapersFields }), `?character=${characterId}`).then(({ trades, papers, paperAuthors }) => ({ trades, laid: { papers, authors: paperAuthors } }));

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

/** `papers`: all of the caller's side; without them those on the table stay */
async function sealTable(campaignId: string, keys: CampaignKeys, identity: Identity, fromId: string, toId: string, table: TradeTable, papers?: readonly PaperDraft[]) {
  const recipients = await fetchInventory(campaignId, [fromId, toId]);
  const sides = { from: recipients.owners[fromId]?.publicKeys ?? null, to: recipients.owners[toId]?.publicKeys ?? null };
  const [entries, laid] = await Promise.all([
    sealTradePair(campaignId, keys, identity, recipients, fromId, toId, table.from, table.to, '', true),
    papers && layPapers(campaignId, keys, identity, papers, sides),
  ]);
  return { entries, ...(laid ? { papers: laid } : {}) };
}

export async function openTrade(campaignId: string, keys: CampaignKeys, identity: Identity, fromId: string, toId: string, offer: TransferLine, papers: readonly PaperDraft[] = []): Promise<string> {
  const sealed = await sealTable(campaignId, keys, identity, fromId, toId, { from: offer, to: EMPTY_LINE }, papers.length > 0 ? papers : undefined);
  const body = await request(campaignId, { method: 'POST', body: JSON.stringify({ open: { fromId, toId, ...sealed } }) }, looseObject({ tradeId: str }));
  return body.tradeId;
}

/** Puts a new state on the table: the caller's side changed */
export async function reviseTrade(campaignId: string, keys: CampaignKeys, identity: Identity, trade: StoredTrade, table: TradeTable, papers?: readonly PaperDraft[]): Promise<string> {
  const sealed = await sealTable(campaignId, keys, identity, trade.fromId, trade.toId, table, papers);
  const body = await request(
    campaignId,
    { method: 'POST', body: JSON.stringify({ revise: { tradeId: trade.id, distributionId: trade.distributionId, ...sealed } }) },
    looseObject({ distributionId: str }),
  );
  return body.distributionId;
}

export async function confirmTrade(campaignId: string, trade: StoredTrade, confirmed: boolean): Promise<'open' | 'completed'> {
  const body = await request(
    campaignId,
    { method: 'POST', body: JSON.stringify({ confirm: { tradeId: trade.id, distributionId: trade.distributionId, confirmed } }) },
    looseObject({ status: oneOf(['open', 'completed'] as const) }),
  );
  return body.status;
}

export async function cancelTrade(campaignId: string, tradeId: string): Promise<void> {
  await request(campaignId, { method: 'POST', body: JSON.stringify({ cancel: { tradeId } }) }, looseObject({}));
}

/** The side a character is on */
export const sideOf = (trade: StoredTrade, characterId: string): TradeSide => (trade.fromId === characterId ? 'from' : 'to');
export const otherSide = (side: TradeSide): TradeSide => (side === 'from' ? 'to' : 'from');
export const partnerOf = (trade: StoredTrade, characterId: string) => (trade.fromId === characterId ? trade.toId : trade.fromId);
