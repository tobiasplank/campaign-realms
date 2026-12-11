/**
 * Inventory ledger of a character in its campaign (phase P2c) for the
 * owner's sheet: gold and items DM roles gave or took, the owner's own
 * coin exchanges and the campaign's currencies. Reloads on change signals.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { InventoryChange } from '../../lib/campaign/inventory';
import { countingChanges, fetchInventory, openInventory, recordOwnExchange } from '../../lib/campaign/inventoryStore';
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
}

const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_content'] as const;

export function useInventoryLedger(campaignId: string | null, characterId: string, identity: Identity): InventoryLedgerView | null {
  const [state, setState] = useState<Omit<InventoryLedgerView, 'exchange'> | null>(null);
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
      const [response, opened] = await Promise.all([fetchInventory(campaignId, [characterId]), loadCurrencyBook(campaignId, keys, identity).catch(() => null)]);
      const book = opened?.book ?? defaultCurrencyBook();
      const { entries, unreadable } = await openInventory(campaignId, response, { kind: 'owner', identity });
      return { changes: countingChanges(entries, characterId, book), unreadable, book };
    })()
      .then((next) => active && setState(next))
      .catch((err) => console.warn('[inventory] Loading the ledger failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, run]);

  const exchange = useCallback(
    async (coins: Purse) => {
      if (!campaignId) return;
      const keys = await ensureCampaignKeys(campaignId, identity);
      await recordOwnExchange(campaignId, keys, identity, { id: uuidV7(), characterId, coins, items: [], reason: '' });
      setRun((count) => count + 1);
    },
    [campaignId, characterId, identity],
  );

  return state ? { ...state, exchange } : null;
}
