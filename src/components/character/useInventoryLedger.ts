/**
 * Inventory ledger of a character in its campaign (phase P2c) for the
 * owner's sheet: gold and items DM roles gave or took, the owner's own
 * coin exchanges, party storage transfers and the campaign's currencies.
 * The owner may put coins and items into the storage of a party the
 * character belongs to. Reloads on change signals.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { InventoryChange, ItemChange } from '../../lib/campaign/inventory';
import { countingChanges, fetchInventory, openInventory, recordOwnExchange, recordPartyTransfer } from '../../lib/campaign/inventoryStore';
import { fetchMemberships, loadParties } from '../../lib/campaign/parties';
import { localize } from '../../lib/srd/content';
import { defaultCurrencyBook, type CurrencyBook, type Purse } from '../../lib/campaign/currency';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface InventoryLedgerView {
  changes: InventoryChange[];
  /** Entries that could not be opened or verified */
  unreadable: number;
  book: CurrencyBook;
  /** The owner swaps coins within one currency; resolves once stored */
  exchange: (coins: Purse) => Promise<void>;
  /** Active parties of the character, for putting things into their storage */
  parties: { id: string; name: string }[];
  /** Puts coins and items (positive counts) into a party storage */
  deposit: (partyId: string, coins: Purse, items: ItemChange[], reason: string) => Promise<void>;
}

const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_content', 'campaign_party_members'] as const;

/**
 * `reader` 'dm': DM roles open the entries through the DM key (NPC sheets);
 * 'owner': the owner, or the member an NPC is assigned to, through their own keys.
 */
export function useInventoryLedger(campaignId: string | null, characterId: string, identity: Identity, locale = 'en', reader: 'owner' | 'dm' = 'owner'): InventoryLedgerView | null {
  const [state, setState] = useState<Omit<InventoryLedgerView, 'exchange' | 'deposit'> | null>(null);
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
      const [response, opened, memberships, parties] = await Promise.all([
        fetchInventory(campaignId, [characterId]),
        loadCurrencyBook(campaignId, keys, identity).catch(() => null),
        fetchMemberships(campaignId).catch(() => []),
        loadParties(campaignId, keys, identity, (text) => localize(text, locale, ['en'])).catch(() => []),
      ]);
      const book = opened?.book ?? defaultCurrencyBook();
      const { entries, unreadable } = await openInventory(campaignId, response, reader === 'dm' ? { kind: 'dm', keys } : { kind: 'owner', identity });
      const mine = new Set(memberships.filter((row) => row.characterId === characterId && row.status === 'active').map((row) => row.partyId));
      const ownParties = parties.filter((party) => mine.has(party.id)).map((party) => ({ id: party.id, name: localize(party.name, locale, ['en']) }));
      return { changes: countingChanges(entries, characterId, book), unreadable, book, parties: ownParties };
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

  return state ? { ...state, exchange, deposit } : null;
}
