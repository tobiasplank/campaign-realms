/**
 * Inventory ledger of a character in its campaign (phase P2c) for the
 * owner's sheet: gold and items DM roles gave or took, the owner's own
 * coin exchanges, party storage transfers and the campaign's currencies.
 * The owner may put coins and items into the storage of a party the
 * character belongs to, and offer gifts and trades to other characters of
 * the campaign (phase P2d), which the receiving side accepts or declines.
 * Reloads on change signals.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { mayCreateFreeText, negateLine, tradePartner, tradeSides, type CountedChange, type FreeTextItemRule, type GiftBooking, type HeldItem, type InventoryChange, type ItemChange, type TransferLine } from '../../lib/campaign/inventory';
import type { OwedGift } from '../../lib/rules/srd521/gifts';
import { cancelTrade, confirmTrade, EMPTY_LINE, fetchTrades, openTrade, otherSide, partnerOf, reviseTrade, sideOf, tableOf } from '../../lib/campaign/trades';
import type { StoredTrade, TradeSide } from '../../lib/campaign/tradeWire';
import { openTradePapers, type PaperDraft, type TablePaper } from '../../lib/campaign/tradePapers';
import type { TradePapersAnswer } from '../../lib/campaign/tradePaperWire';
import {
  countingChanges,
  decideCharacterTrade,
  fetchInventory,
  openInventory,
  awaitingCheck,
  openOffers,
  recordCharacterTrade,
  recordOwnExchange,
  recordOwnUse,
  recordOwnRecovery,
  recordOwnText,
  recordOwnGift,
  recordItemRequest,
  withdrawItemRequest,
  type ChangeDraft,
  unconfirmedOf,
  type OpenedEntry,
  recordInventoryChanges,
  undoOwnEntry,
  recordPartyTransfer,
  recordOwnConditionChange,
  decideConditionRequest,
  isAlreadyDecided,
  openConditionRequests,
  orderedItems,
} from '../../lib/campaign/inventoryStore';
import { entryIdOf, isInLedger, sendPlan, type Sending } from '../../lib/campaign/distributionSending';
import { AlreadyDecidedError } from '../../lib/campaign/alreadyDecided';
import { spentPictures } from '../../lib/campaign/textPictures';
import { deleteWikiImage } from '../../lib/wiki/images';
import type { ConditionChangeMode, RequestDecision } from '../../lib/campaign/inventoryWire';
import { nameStateOf, type NameState } from '../../lib/campaign/nameState';
import { openCharacterCards, type CardSummary } from '../../lib/campaign/characterCards';
import { fetchCampaignRecords } from '../../lib/characters/client';
import { fetchMemberships, loadParties } from '../../lib/campaign/parties';
import { localize } from '../../lib/srd/content';
import { defaultCurrencyBook, type CurrencyBook, type Purse } from '../../lib/campaign/currency';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { fetchNpcs, openNpcSection } from '../../lib/npcs/client';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { defaultConditionSettings, type ConditionSettings } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';

interface SentDeposit {
  characterId: string;
  partyId: string;
  coins: Purse;
  items: ItemChange[];
  reason: string;
}

export interface InventoryLedgerView {
  /** Nothing can be taken, used or thrown away here (an NPC's member who may not play its sheet) */
  readOnly?: true;
  campaignId: string;
  characterId: string;
  /** Who acts on the sheet: the owner, or a DM role (DM entries; no trades, gifts or exchanges) */
  actor: 'owner' | 'dm';
  /** Changes that count, member changes marked `strict` (see `applyInventoryChanges`) */
  changes: CountedChange[];
  /** Entries that could not be opened or verified */
  unreadable: number;
  /** Entries of former members that don't count until a DM confirms them; `holder` names the other side of a transfer */
  former: (OpenedEntry & { holder: string })[];
  book: CurrencyBook;
  /** Item conditions of the campaign (phase L); mode 'off' without any */
  conditions: ConditionSettings;
  /** The owner swaps coins within one currency; resolves once stored */
  exchange: (coins: Purse) => Promise<void>;
  /** Active parties of the character, for putting things into their storage */
  parties: { id: string; name: string }[];
  /** Puts coins and items (positive counts) into a party storage */
  deposit: (partyId: string, coins: Purse, items: ItemChange[], reason: string) => Promise<boolean | null>;
  /** Other complete characters and the NPCs the member knows, to give to or trade with */
  partners: TradePartner[];
  /** Picture and class or role of everyone whose card opens, by character id */
  faces: ReadonlyMap<string, Face>;
  /** States of a table (`distributionId`) both sides confirmed: the trade took place */
  settled: ReadonlySet<string>;
  /** Open offers the character made or received */
  trades: OpenTrade[];
  /** What open offers of this character set aside (only the parts it gives) */
  reserved: InventoryChange[];
  /** What the character sells in orders that wait: still among its things */
  ordered: readonly HeldItem[];
  /** Offers coins and items (positive counts) to another character, optionally for coins */
  offer: (toId: string, coins: Purse, items: ItemChange[], reason: string) => Promise<void>;
  /** False when the offer was refused before it was sent, and the member told why. Fails with `AlreadyDecidedError` when it is no longer open */
  decideTrade: (distributionId: string, decision: RequestDecision) => Promise<boolean>;
  /** Open negotiations of the character (trades both sides confirm) */
  negotiations: Negotiation[];
  /** Starts a negotiation with `offer` (positive counts) and papers on this character's side */
  negotiate: (toId: string, offer: TransferLine, papers?: readonly PaperDraft[]) => Promise<void>;
  /** Puts a new offer of this character on the table; without `papers` its papers stay */
  reviseOffer: (tradeId: string, offer: TransferLine, papers?: readonly PaperDraft[]) => Promise<void>;
  confirmTrade: (tradeId: string, confirmed: boolean) => Promise<'open' | 'completed'>;
  cancelTrade: (tradeId: string) => Promise<void>;
  /** Offers and negotiations that wait for this character */
  waitingCount: number;
  /** Uses up or removes items (positive counts); resolves with the entry id, for undo */
  use: (items: ItemChange[]) => Promise<string | null>;
  /** Picks up ammunition the character shot (positive counts); resolves with the entry id, for undo. Null for DM roles, who hand items out */
  recover: ((items: ItemChange[]) => Promise<string | null>) | null;
  /**
   * Writes text items down, renames or recounts them (names only); null when
   * the campaign keeps that to DM roles. `changeId` belongs to the form, so a
   * second click counts once. Resolves with the entry id, for undo.
   */
  writeText: ((changeId: string, items: ItemChange[]) => Promise<string | null>) | null;
  /**
   * Deletes own pictures of text items that are gone for good
   * (`spentPictures`): the latest ones, or `all`. Resolves with their number.
   */
  freePictures: (all: boolean) => Promise<number>;
  /** Takes back an own entry of the last 15 minutes (undo from the toast) */
  undo: (entryId: string) => Promise<void>;
  /** Own repair requests waiting for a DM role (phase L3) */
  repairRequests: { distributionId: string; items: ItemChange[]; coins: Purse }[];
  /** Moves own items to another condition stage (wear, repair) at once or as a request */
  changeCondition: (items: ItemChange[], coins: Purse, mode: ConditionChangeMode, reason: string) => Promise<void>;
  withdrawRepair: (distributionId: string) => Promise<void>;
  /** Gift entries of the character (phase M6); empty for reader 'dm' */
  gifts: GiftBooking[];
  /** The owner books a gift the approved build owes; it waits for a DM browser's check */
  bookGift: (gift: OwedGift) => Promise<void>;
  /** DM roles: one DM entry (coins and items, negative counts take away) that counts at once, with the same `changeId` only once; null for others */
  dmChange: ((coins: Purse, items: ItemChange[], reason: string, changeId?: string) => Promise<void>) | null;
  /** DM roles: lets the character equip an item made "only for" others, or takes that back; null for others */
  allowWearer: ((itemRef: string, on: boolean) => Promise<void>) | null;
  /** DM roles: the overview of the text items, where one is replaced with a real item (plan 06); null for others */
  textBoardHref: string | null;
  /** When each exchange of a text item was written, by change id (for the notice on the owner's sheet) */
  replacedAt: ReadonlyMap<string, string>;
  /** Requests for items and their answers (plan 06, phase 6), for the owner's sheet */
  requestEntries: readonly OpenedEntry[];
  /** Asks the DM roles for an item; null where nobody may ask (guests, DM roles, switched off) */
  askItem: ((draft: ChangeDraft) => Promise<void>) | null;
  withdrawItem: (distributionId: string) => Promise<void>;
}

export interface OpenTrade {
  distributionId: string;
  /** The character on the other side */
  partnerId: string;
  partnerName: string;
  /** What is known when the name can't be read; a hidden NPC simply has none and counts as named */
  partnerState: NameState;
  /** This character made the offer (and may withdraw it); otherwise it decides */
  outgoing: boolean;
  gets: TransferLine;
  gives: TransferLine;
  reason: string;
}

/** How someone looks in a list to trade with */
export type Face = Pick<CardSummary, 'portrait' | 'art' | 'classLabel'> & { level?: number };

export interface TradePartner {
  id: string;
  name: string;
  kind: 'pc' | 'npc';
  /** The member acts for this NPC too (DM roles, its controller): it can only be given to */
  giftOnly?: true;
}

export interface Negotiation {
  trade: StoredTrade;
  partnerId: string;
  partnerName: string;
  /** What is known when the name can't be read; a hidden NPC simply has none and counts as named */
  partnerState: NameState;
  side: TradeSide;
  /** What this character and the partner put on the table; null while the state can't be read */
  mine: TransferLine | null;
  theirs: TransferLine | null;
  /** Papers beside the goods; what is in them the other side learns after the trade */
  myPapers: TablePaper[];
  theirPapers: TablePaper[];
  myConfirmed: boolean;
  theirConfirmed: boolean;
  /** The partner changed the table last, or confirmed: this side has to answer */
  waitingForMe: boolean;
}

/** Pictures already deleted on this page; asking again would do no harm */
const freed = new Set<string>();
const TIDY_AT_ONCE = 10;

const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_content', 'campaign_party_members', 'campaign_trades'] as const;

/**
 * `reader` 'dm': DM roles open the entries through the DM key (NPC sheets);
 * 'owner': the owner, or the member an NPC is assigned to, through their own keys.
 */
/**
 * `dmRole`: the reader holds a DM role in the campaign and may change the
 * holdings with DM entries (always true for reader 'dm'), also on their own
 * characters.
 */
export function useInventoryLedger(
  campaignId: string | null,
  characterId: string,
  identity: Identity,
  locale = 'en',
  reader: 'owner' | 'dm' = 'owner',
  dmRole = reader === 'dm',
  textBoardHref: string | null = null,
): InventoryLedgerView | null {
  const [state, setState] = useState<Omit<InventoryLedgerView, 'campaignId' | 'characterId' | 'actor' | 'exchange' | 'deposit' | 'offer' | 'decideTrade' | 'changeCondition' | 'withdrawRepair' | 'negotiate' | 'reviseOffer' | 'confirmTrade' | 'cancelTrade' | 'use' | 'recover' | 'writeText' | 'freePictures' | 'undo' | 'dmChange' | 'bookGift' | 'allowWearer' | 'textBoardHref' | 'askItem' | 'withdrawItem'> & { textItems: FreeTextItemRule; mayAsk: boolean; spent: string[] } | null>(null);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled: campaignId !== null, throttleMs: 1200 });

  useEffect(() => {
    if (!campaignId) {
      setState(null);
      return;
    }
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [response, opened, memberships, parties, found, conditions, stored] = await Promise.all([
        fetchInventory(campaignId, [characterId]),
        loadCurrencyBook(campaignId, keys, identity).catch(() => null),
        fetchMemberships(campaignId).catch(() => []),
        loadParties(campaignId, keys, identity, (text) => localize(text, locale, ['en'])).catch(() => []),
        fetchCampaignRecords(campaignId).catch(() => null),
        loadConditionSettings(campaignId, keys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => defaultConditionSettings()),
        fetchTrades(campaignId, characterId).catch(() => ({ trades: [] as StoredTrade[], laid: { papers: [], authors: {} } as TradePapersAnswer })),
      ]);
      const npcs = await knownNpcs(campaignId, keys, identity).catch(() => null);
      const npcNames = npcs ?? new Map<string, KnownNpc>();
      const records = found ?? [];
      const read = await openCharacterCards(campaignId, records, identity).catch(() => null);
      const names = new Map([...(read ?? [])].map(([id, card]) => [id, card.name]));
      const faces = new Map<string, Face>([...(read ?? []), ...npcNames]);
      const book = opened?.book ?? defaultCurrencyBook();
      const { entries, unread } = await openInventory(campaignId, response, reader === 'dm' ? { kind: 'dm', keys } : { kind: 'owner', identity });
      const unproven = unconfirmedOf(unread);
      const unreadable = unread.length - unproven.length;
      // A DM confirms a transfer with both sides, so the sheet shows the other one too
      const sides = reader === 'dm' && unproven.some(({ entry }) => entry.distributionId)
        ? await import('../../lib/closing/otherSides')
            .then(({ withOtherSides }) => withOtherSides(campaignId, unproven, keys))
            .catch((err: unknown) => {
              console.error('[inventory] Loading the other sides of transfers failed:', err instanceof Error ? err.name : 'unknown');
              return unproven;
            })
        : unproven;
      const holderNames = new Map([...names, ...[...npcNames].map(([id, npc]) => [id, npc.name] as const), ...parties.map((party) => [party.id, localize(party.name, locale, ['en'])] as const)]);
      // One's own side needs no name on the sheet
      const former = sides.map((opened) => ({ ...opened, holder: opened.entry.characterId === characterId ? '' : (holderNames.get(opened.entry.partyId ?? opened.entry.characterId ?? '') ?? '') }));
      const mine = new Set(memberships.filter((row) => row.characterId === characterId && row.status === 'active').map((row) => row.partyId));
      const ownParties = parties.filter((party) => mine.has(party.id)).map((party) => ({ id: party.id, name: localize(party.name, locale, ['en']) }));
      for (const [id, npc] of npcNames) names.set(id, npc.name);
      const partners: TradePartner[] = [
        ...records
          .filter((record) => record.id !== characterId && record.status === 'complete' && names.has(record.id))
          // A member never trades with a side they act for: their own characters only get gifts
          .map((record) => ({ id: record.id, name: names.get(record.id) ?? '', kind: 'pc' as const, ...(record.owner.id === identity.userId ? { giftOnly: true as const } : {}) })),
        ...[...npcNames]
          .filter(([id]) => id !== characterId)
          .map(([id, npc]) => ({ id, name: npc.name, kind: 'npc' as const, ...(npc.ownSide ? { giftOnly: true as const } : {}) })),
      ].sort((a, b) => a.name.localeCompare(b.name, locale));
      const partnerState = (id: string): NameState => (found && npcs && !records.some((record) => record.id === id) ? 'named' : nameStateOf(id, read ? names : null, records));
      const open = openOffers(entries, characterId, book);
      const trades: OpenTrade[] = open.flatMap((item) => {
        const partnerId = tradePartner(item.change);
        if (!partnerId || !item.entry.distributionId) return [];
        return [
          {
            distributionId: item.entry.distributionId,
            partnerId,
            partnerName: names.get(partnerId) ?? '',
            partnerState: partnerState(partnerId),
            outgoing: item.entry.authorId === identity.userId,
            ...tradeSides(item.change),
            reason: item.change.reason,
          },
        ];
      });
      const ownSide = (tradeId: string) => {
        const trade = stored.trades.find((entry) => entry.id === tradeId);
        return trade ? sideOf(trade, characterId) : null;
      };
      const table = await openTradePapers(campaignId, stored.laid, identity, keys, ownSide);
      const negotiations: Negotiation[] = stored.trades.map((trade) => {
        const side = sideOf(trade, characterId);
        const goods = tableOf(trade, entries);
        const papers = table.filter((paper) => paper.tradeId === trade.id);
        const partnerId = partnerOf(trade, characterId);
        const myConfirmed = side === 'from' ? trade.fromConfirmed : trade.toConfirmed;
        const theirConfirmed = side === 'from' ? trade.toConfirmed : trade.fromConfirmed;
        return {
          trade,
          partnerId,
          partnerName: names.get(partnerId) ?? '',
          partnerState: partnerState(partnerId),
          side,
          mine: goods ? goods[side] : null,
          theirs: goods ? goods[otherSide(side)] : null,
          myPapers: papers.filter((paper) => paper.side === side),
          theirPapers: papers.filter((paper) => paper.side !== side),
          myConfirmed,
          theirConfirmed,
          waitingForMe: !myConfirmed && (trade.changedBy !== side || theirConfirmed),
        };
      });
      // Coins and items an open offer or a negotiation gives away are set aside until it is decided, and then until it is checked
      const reserved = [
        ...open.map((item) => ({ ...item.change, ...negateLine(tradeSides(item.change).gives) })),
        ...negotiations.flatMap((item) => (item.mine ? [{ ...emptyChange(characterId), ...negateLine(item.mine) }] : [])),
        ...awaitingCheck(entries, characterId, book),
      ];
      const ordered = orderedItems(entries, characterId, book);
      const repairRequests = openConditionRequests(entries, book)
        .filter((item) => item.entry.characterId === characterId && item.entry.distributionId)
        .map((item) => ({ distributionId: item.entry.distributionId!, items: item.change.items, coins: item.change.coins }));
      const waitingCount = trades.filter((trade) => !trade.outgoing).length + negotiations.filter((item) => item.waitingForMe).length;
      const replacedAt = new Map(entries.flatMap(({ entry, change }) => (change.kind === 'replace' ? [[change.id, entry.createdAt] as const] : [])));
      if (reader === 'dm') {
        // DM roles change the holdings with their own entries; trades and gifts stay with the owner
        return { textItems: response.textItems ?? 'dm', mayAsk: false, requestEntries: [], spent: [], changes: countingChanges(entries, characterId, book, conditions), unreadable, former, book, conditions, repairRequests: [], parties: [], partners: [], faces, settled: new Set<string>(), trades: [], reserved: [], ordered, negotiations: [], waitingCount: 0, gifts: [], replacedAt };
      }
      const settled = new Set(entries.flatMap(({ entry, change }) => (entry.status === 'applied' && entry.distributionId && change.offers ? [entry.distributionId] : [])));
      const gifts: GiftBooking[] = entries.flatMap(({ entry, change }) =>
        entry.characterId === characterId && change.kind === 'gift' && change.gift
          ? [{ ...change.gift, line: { coins: change.coins, items: change.items }, declined: entry.status === 'declined' || entry.checkState === 'declined' }]
          : [],
      );
      return {
        textItems: response.textItems ?? 'dm',
        mayAsk: response.itemRequests === true,
        requestEntries: entries.filter(({ change }) => change.kind === 'ask' || change.kind === 'answer'),
        // An entry that can't be opened may be the one that passed a picture on
        spent: unread.length > 0 ? [] : spentPictures(entries, countingChanges(entries, characterId, book, conditions), characterId, identity.userId, Date.now()),
        changes: countingChanges(entries, characterId, book, conditions), unreadable, former, book, conditions, repairRequests, parties: ownParties, partners, faces, settled, trades, reserved, ordered, negotiations, waitingCount, gifts, replacedAt };
    })()
      .then((next) => active && setState(next))
      .catch((err) => console.warn('[inventory] Loading the ledger failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, locale, reader, run]);

  // DM roles: one DM entry for the character (counts at once, no undo)
  const recordAsDm = useCallback(
    async (coins: Purse, items: ItemChange[], reason: string, changeId = uuidV7()) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const response = await fetchInventory(campaignId, [characterId]);
      await recordInventoryChanges(campaignId, keys, identity, response, [{ id: changeId, characterId, coins, items, reason }], null);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const allowWearer = useCallback(
    async (itemRef: string, on: boolean) => {
      if (!campaignId) return;
      const { nameWearer } = await import('../../lib/items/wearerStore');
      await nameWearer(campaignId, await ensureCampaignKeys(campaignId, identity), identity, itemRef, characterId, on);
    },
    [campaignId, characterId, identity],
  );

  const exchange = useCallback(
    async (coins: Purse) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnExchange(campaignId, keys, identity, { id: uuidV7(), characterId, coins, items: [], reason: '' });
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  /** A deposit on its way: after a lost answer the next click looks for it first */
  const depositing = useRef<Sending<SentDeposit> | null>(null);
  /** Entries that were there before it went out: those that stay closed say nothing about it */
  const before = useRef<ReadonlySet<string>>(new Set());

  const deposit = useCallback(
    async (partyId: string, coins: Purse, items: ItemChange[], reason: string) => {
      if (!campaignId) return false;
      const look = async (sending: Sending<SentDeposit>): Promise<boolean> => {
        const opened = await openInventory(campaignId, await fetchInventory(campaignId, [sending.plan.characterId]), reader === 'dm' ? { kind: 'dm', keys: await ensureCampaignKeys(campaignId, identity) } : { kind: 'owner', identity });
        if (isInLedger(sending, opened.entries, identity.userId)) return true;
        if (opened.unread.some(({ entry }) => entry.authorId === identity.userId && !before.current.has(entry.id))) throw new Error('deposit unreadable');
        return false;
      };
      const send = async (sending: Sending<SentDeposit>): Promise<void> => {
        const keys = await ensureCampaignKeys(campaignId, identity);
        const response = await fetchInventory(campaignId, [characterId], [partyId]);
        before.current = new Set(response.entries.map((entry) => entry.id));
        const negative: Purse = Object.fromEntries(Object.entries(coins).map(([key, count]) => [key, -count]));
        const part = { characterId, coins: negative, items: items.map((item) => ({ ...item, quantity: -item.quantity })) };
        await recordPartyTransfer(campaignId, keys, identity, response, partyId, 'deposit', [part], reason, (holder) => entryIdOf(sending, holder, uuidV7));
      };
      return sendPlan(depositing, { characterId, partyId, coins, items, reason }, send, look).finally(() => setRun((count) => count + 1));
    },
    [campaignId, characterId, identity, reader],
  );

  const offer = useCallback(
    async (toId: string, coins: Purse, items: ItemChange[], reason: string) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const response = await fetchInventory(campaignId, [characterId, toId]);
      await recordCharacterTrade(campaignId, keys, identity, response, characterId, toId, { coins, items }, { coins: {}, items: [] }, reason);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const decideTrade = useCallback(
    async (distributionId: string, decision: RequestDecision) => {
      if (!campaignId) return false;
      try {
        await decideCharacterTrade(campaignId, distributionId, decision);
      } catch (err) {
        if (!isAlreadyDecided(err)) throw err;
        setRun((count) => count + 1);
        throw new AlreadyDecidedError();
      }
      setRun((count) => count + 1);
      return true;
    },
    [campaignId],
  );

  const changeCondition = useCallback(
    async (items: ItemChange[], coins: Purse, mode: ConditionChangeMode, reason: string) => {
      if (!campaignId) return;
      if (reader === 'dm') {
        // A DM role's change of stage needs nobody's approval
        await recordAsDm(coins, items, reason);
        return;
      }
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnConditionChange(campaignId, keys, identity, { id: uuidV7(), characterId, coins, items, reason }, mode);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity, reader, recordAsDm],
  );

  const withdrawRepair = useCallback(
    async (distributionId: string) => {
      if (!campaignId) return;
      // Also when it was decided already: the sheet then shows what came of it
      await decideConditionRequest(campaignId, distributionId, 'withdrawn').finally(() => setRun((count) => count + 1));
    },
    [campaignId],
  );

  const use = useCallback(
    async (items: ItemChange[]) => {
      if (!campaignId) return null;
      if (reader === 'dm') {
        await recordAsDm({}, items.map((item) => ({ ...item, quantity: -Math.abs(item.quantity) })), '');
        return null;
      }
      const keys = await ensureCampaignKeys(campaignId, identity);
      const id = await recordOwnUse(campaignId, keys, identity, { id: uuidV7(), characterId, coins: {}, items: items.map((item) => ({ ...item, quantity: -Math.abs(item.quantity) })), reason: '' });
      setRun((count) => count + 1);
      return id;
    },
    [campaignId, characterId, identity, reader, recordAsDm],
  );

  const recover = useCallback(
    async (items: ItemChange[]) => {
      if (!campaignId) return null;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const id = await recordOwnRecovery(campaignId, keys, identity, { id: uuidV7(), characterId, coins: {}, items, reason: '' });
      setRun((count) => count + 1);
      return id;
    },
    [campaignId, characterId, identity],
  );

  const writeText = useCallback(
    async (changeId: string, items: ItemChange[]) => {
      if (!campaignId) return null;
      if (reader === 'dm') {
        await recordAsDm({}, items, '', changeId);
        return null;
      }
      const keys = await ensureCampaignKeys(campaignId, identity);
      const id = await recordOwnText(campaignId, keys, identity, { id: changeId, characterId, coins: {}, items, reason: '' });
      setRun((count) => count + 1);
      return id;
    },
    [campaignId, characterId, identity, reader, recordAsDm],
  );

  const spent = state?.spent;
  const freePictures = useCallback(
    async (all: boolean) => {
      const paths = (spent ?? []).filter((path) => !freed.has(path)).slice(0, all ? undefined : TIDY_AT_ONCE);
      for (const path of paths) freed.add(path);
      await Promise.all(paths.map(deleteWikiImage));
      return paths.length;
    },
    [spent],
  );

  const bookGift = useCallback(
    async (gift: OwedGift) => {
      if (!campaignId || reader === 'dm') return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnGift(campaignId, keys, identity, {
        id: uuidV7(),
        characterId,
        coins: { ...gift.coins },
        items: gift.items.map((item) => ({ ...item })),
        reason: '',
        gift: { key: gift.key, level: gift.level },
      });
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity, reader],
  );

  const undo = useCallback(
    async (entryId: string) => {
      if (!campaignId) return;
      await undoOwnEntry(campaignId, entryId);
      setRun((count) => count + 1);
    },
    [campaignId],
  );

  const askItem = useCallback(
    async (draft: ChangeDraft) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordItemRequest(campaignId, keys, identity, draft);
      setRun((count) => count + 1);
    },
    [campaignId, identity],
  );

  const withdrawItem = useCallback(
    async (distributionId: string) => {
      if (!campaignId) return;
      // Answered meanwhile: the reload shows the answer either way
      await withdrawItemRequest(campaignId, distributionId).finally(() => setRun((count) => count + 1));
    },
    [campaignId],
  );

  const negotiate = useCallback(
    async (toId: string, offer: TransferLine, papers?: readonly PaperDraft[]) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await openTrade(campaignId, keys, identity, characterId, toId, offer, papers);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const negotiations = state?.negotiations;
  const reviseOffer = useCallback(
    async (tradeId: string, offer: TransferLine, papers?: readonly PaperDraft[]) => {
      const item = negotiations?.find((entry) => entry.trade.id === tradeId);
      if (!campaignId || !item) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const theirs = item.theirs ?? EMPTY_LINE;
      const table = item.side === 'from' ? { from: offer, to: theirs } : { from: theirs, to: offer };
      await reviseTrade(campaignId, keys, identity, item.trade, table, papers);
      setRun((count) => count + 1);
    },
    [campaignId, identity, negotiations],
  );

  const confirm = useCallback(
    async (tradeId: string, confirmed: boolean) => {
      const item = negotiations?.find((entry) => entry.trade.id === tradeId);
      if (!campaignId || !item) return 'open' as const;
      const status = await confirmTrade(campaignId, item.trade, confirmed);
      setRun((count) => count + 1);
      return status;
    },
    [campaignId, negotiations],
  );

  const cancel = useCallback(
    async (tradeId: string) => {
      if (!campaignId) return;
      await cancelTrade(campaignId, tradeId);
      setRun((count) => count + 1);
    },
    [campaignId],
  );

  if (!state || !campaignId) return null;
  const { textItems, mayAsk, spent: _spent, ...view } = state;
  return { ...view, campaignId, characterId, actor: reader, exchange, deposit, offer, decideTrade, changeCondition, withdrawRepair, negotiate, reviseOffer, confirmTrade: confirm, cancelTrade: cancel, use, recover: reader === 'dm' ? null : recover, writeText: mayCreateFreeText(textItems, dmRole) ? writeText : null, freePictures, undo, bookGift, askItem: mayAsk && !dmRole ? askItem : null, withdrawItem, dmChange: dmRole ? recordAsDm : null, allowWearer: dmRole ? allowWearer : null, textBoardHref: dmRole ? textBoardHref : null };
}

type KnownNpc = Face & { name: string; ownSide: boolean };

/**
 * The NPCs whose card the reader may open (revealed or assigned ones; DM
 * roles: all) and whether the reader acts for them as well (DM roles, the
 * member an NPC is assigned to): a trade needs someone else on the other side.
 */
async function knownNpcs(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, KnownNpc>> {
  const list = await fetchNpcs(campaignId);
  const isDm = list.dmIds.includes(identity.userId);
  const names = new Map<string, KnownNpc>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (card?.ok && card.value.name) names.set(record.id, { name: card.value.name, portrait: card.value.portrait ?? null, art: card.value.art, classLabel: card.value.classLabel, ownSide: isDm || record.settings.controllerId === identity.userId });
    }),
  );
  return names;
}

/** A change that only sets aside (never stored) */
const emptyChange = (characterId: string): InventoryChange => ({ v: 2, id: characterId, characterId, coins: {}, items: [], reason: '' });

