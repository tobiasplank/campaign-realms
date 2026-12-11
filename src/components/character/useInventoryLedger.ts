/**
 * Inventory ledger of a character in its campaign (phase P2c) for the
 * owner's sheet: gold and items DM roles gave or took. Reloads on change
 * signals.
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { InventoryChange } from '../../lib/campaign/inventory';
import { countingChanges, fetchInventory, openInventory } from '../../lib/campaign/inventoryStore';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface InventoryLedgerView {
  changes: InventoryChange[];
  /** Entries that could not be opened or verified */
  unreadable: number;
}

const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export function useInventoryLedger(campaignId: string | null, characterId: string, identity: Identity): InventoryLedgerView | null {
  const [view, setView] = useState<InventoryLedgerView | null>(null);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled: campaignId !== null });

  useEffect(() => {
    if (!campaignId) {
      setView(null);
      return;
    }
    let active = true;
    fetchInventory(campaignId, [characterId])
      .then((response) => openInventory(campaignId, response, { kind: 'owner', identity }))
      .then(({ entries, unreadable }) => active && setView({ changes: countingChanges(entries, characterId), unreadable }))
      .catch((err) => console.warn('[inventory] Loading the ledger failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, run]);

  return view;
}
