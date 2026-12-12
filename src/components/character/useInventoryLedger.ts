/**
 * Inventory ledger of a character in its campaign (phase P2c) for the
 * owner's sheet: gold and items DM roles gave or took, the owner's own
 * coin exchanges, party storage transfers and the campaign's currencies.
 * The owner may put coins and items into the storage of a party the
 * character belongs to, and offer gifts and trades to other characters of
 * the campaign (phase P2d), which the receiving side accepts or declines.
 * Reloads on change signals.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { tradePartner, tradeSides, type InventoryChange, type ItemChange, type TransferLine } from '../../lib/campaign/inventory';
import {
  countingChanges,
  decideCharacterTrade,
  fetchInventory,
  openInventory,
  openTrades,
  recordCharacterTrade,
  recordOwnExchange,
  recordPartyTransfer,
  recordOwnConditionChange,
  decideConditionRequest,
  openConditionRequests,
} from '../../lib/campaign/inventoryStore';
import type { ConditionChangeMode, RequestDecision } from '../../lib/campaign/inventoryWire';
import { characterNames } from '../../lib/campaign/characterCards';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { fetchMemberships, loadParties } from '../../lib/campaign/parties';
import { localize } from '../../lib/srd/content';
import { defaultCurrencyBook, type CurrencyBook, type Purse } from '../../lib/campaign/currency';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { defaultConditionSettings, type ConditionSettings } from '../../lib/items/conditions';
import { loadConditionSettings } from '../../lib/items/conditionStore';

export interface InventoryLedgerView {
  changes: InventoryChange[];
  /** Entries that could not be opened or verified */
  unreadable: number;
  book: CurrencyBook;
  /** Item conditions of the campaign (phase L); mode 'off' without any */
  conditions: ConditionSettings;
  /** The owner swaps coins within one currency; resolves once stored */
  exchange: (coins: Purse) => Promise<void>;
  /** Active parties of the character, for putting things into their storage */
  parties: { id: string; name: string }[];
  /** Puts coins and items (positive counts) into a party storage */
  deposit: (partyId: string, coins: Purse, items: ItemChange[], reason: string) => Promise<void>;
  /** Other complete characters of the campaign the character may trade with */
  partners: { id: string; name: string }[];
  /** Open offers the character made or received */
  trades: OpenTrade[];
  /** What open offers of this character set aside (only the parts it gives) */
  reserved: InventoryChange[];
  /** Offers coins and items (positive counts) to another character, optionally for coins */
  offer: (toId: string, coins: Purse, items: ItemChange[], reason: string, asked: Purse) => Promise<void>;
  decideTrade: (distributionId: string, decision: RequestDecision) => Promise<void>;
  /** Own repair requests waiting for a DM role (phase L3) */
  repairRequests: { distributionId: string; items: ItemChange[]; coins: Purse }[];
  /** Moves own items to another condition stage (wear, repair) at once or as a request */
  changeCondition: (items: ItemChange[], coins: Purse, mode: ConditionChangeMode, reason: string) => Promise<void>;
  withdrawRepair: (distributionId: string) => Promise<void>;
}

export interface OpenTrade {
  distributionId: string;
  /** The character on the other side */
  partnerId: string;
  partnerName: string;
  /** This character made the offer (and may withdraw it); otherwise it decides */
  outgoing: boolean;
  gets: TransferLine;
  gives: TransferLine;
  reason: string;
}

const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_content', 'campaign_party_members'] as const;

/**
 * `reader` 'dm': DM roles open the entries through the DM key (NPC sheets);
 * 'owner': the owner, or the member an NPC is assigned to, through their own keys.
 */
export function useInventoryLedger(campaignId: string | null, characterId: string, identity: Identity, locale = 'en', reader: 'owner' | 'dm' = 'owner'): InventoryLedgerView | null {
  const [state, setState] = useState<Omit<InventoryLedgerView, 'exchange' | 'deposit' | 'offer' | 'decideTrade' | 'changeCondition' | 'withdrawRepair'> | null>(null);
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
      const [response, opened, memberships, parties, records, conditions] = await Promise.all([
        fetchInventory(campaignId, [characterId]),
        loadCurrencyBook(campaignId, keys, identity).catch(() => null),
        fetchMemberships(campaignId).catch(() => []),
        loadParties(campaignId, keys, identity, (text) => localize(text, locale, ['en'])).catch(() => []),
        fetchCampaignRecords(campaignId).catch(() => [] as CampaignCharacterRecord[]),
        loadConditionSettings(campaignId, keys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => defaultConditionSettings()),
      ]);
      const names = await characterNames(campaignId, records, identity).catch(() => new Map<string, string>());
      const book = opened?.book ?? defaultCurrencyBook();
      const { entries, unreadable } = await openInventory(campaignId, response, reader === 'dm' ? { kind: 'dm', keys } : { kind: 'owner', identity });
      const mine = new Set(memberships.filter((row) => row.characterId === characterId && row.status === 'active').map((row) => row.partyId));
      const ownParties = parties.filter((party) => mine.has(party.id)).map((party) => ({ id: party.id, name: localize(party.name, locale, ['en']) }));
      const partners = records
        .filter((record) => record.id !== characterId && record.status === 'complete' && names.has(record.id))
        .map((record) => ({ id: record.id, name: names.get(record.id) ?? '' }))
        .sort((a, b) => a.name.localeCompare(b.name, locale));
      const open = openTrades(entries, characterId, book);
      const trades: OpenTrade[] = open.flatMap((item) => {
        const partnerId = tradePartner(item.change);
        if (!partnerId || !item.entry.distributionId) return [];
        return [
          {
            distributionId: item.entry.distributionId,
            partnerId,
            partnerName: names.get(partnerId) ?? '',
            outgoing: item.entry.authorId === identity.userId,
            ...tradeSides(item.change),
            reason: item.change.reason,
          },
        ];
      });
      // Coins and items an open offer gives away are set aside until it is decided
      const reserved = open.map((item) => {
        const { gives } = tradeSides(item.change);
        return {
          ...item.change,
          coins: Object.fromEntries(Object.entries(gives.coins).map(([coin, count]) => [coin, -count])),
          items: gives.items.map((entry) => ({ ...entry, quantity: -entry.quantity })),
        };
      });
      const repairRequests = openConditionRequests(entries, book)
        .filter((item) => item.entry.characterId === characterId && item.entry.distributionId)
        .map((item) => ({ distributionId: item.entry.distributionId!, items: item.change.items, coins: item.change.coins }));
      return { changes: countingChanges(entries, characterId, book), unreadable, book, conditions, repairRequests, parties: ownParties, partners, trades, reserved };
    })()
      .then((next) => active && setState(next))
      .catch((err) => console.warn('[inventory] Loading the ledger failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, locale, reader, run]);

  const exchange = useCallback(
    async (coins: Purse) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnExchange(campaignId, keys, identity, { id: uuidV7(), characterId, coins, items: [], reason: '' });
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const deposit = useCallback(
    async (partyId: string, coins: Purse, items: ItemChange[], reason: string) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const response = await fetchInventory(campaignId, [characterId], [partyId]);
      const negative: Purse = Object.fromEntries(Object.entries(coins).map(([key, count]) => [key, -count]));
      await recordPartyTransfer(campaignId, keys, identity, response, partyId, 'deposit', [{ characterId, coins: negative, items: items.map((item) => ({ ...item, quantity: -item.quantity })) }], reason);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const offer = useCallback(
    async (toId: string, coins: Purse, items: ItemChange[], reason: string, asked: Purse) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      const response = await fetchInventory(campaignId, [characterId, toId]);
      await recordCharacterTrade(campaignId, keys, identity, response, characterId, toId, { coins, items }, { coins: asked, items: [] }, reason);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const decideTrade = useCallback(
    async (distributionId: string, decision: RequestDecision) => {
      if (!campaignId) return;
      await decideCharacterTrade(campaignId, distributionId, decision);
      setRun((count) => count + 1);
    },
    [campaignId],
  );

  const changeCondition = useCallback(
    async (items: ItemChange[], coins: Purse, mode: ConditionChangeMode, reason: string) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnConditionChange(campaignId, keys, identity, { id: uuidV7(), characterId, coins, items, reason }, mode);
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  const withdrawRepair = useCallback(
    async (distributionId: string) => {
      if (!campaignId) return;
      await decideConditionRequest(campaignId, distributionId, 'withdrawn');
      setRun((count) => count + 1);
    },
    [campaignId],
  );

  return state ? { ...state, exchange, deposit, offer, decideTrade, changeCondition, withdrawRepair } : null;
}

/** Every character of the campaign (cards readable by members) */
async function fetchCampaignRecords(campaignId: string): Promise<CampaignCharacterRecord[]> {
  const response = await fetch(`/api/campaigns/${campaignId}/characters?players=1`);
  if (!response.ok) throw new Error(`Loading characters failed (${response.status})`);
  const body = (await response.json()) as { records?: CampaignCharacterRecord[] };
  return body.records ?? [];
}
