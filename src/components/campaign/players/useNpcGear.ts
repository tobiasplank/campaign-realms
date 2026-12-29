/**
 * Puts what a stat block names into the NPC's inventory: by itself for new
 * values, on a DM's click for others (`gearFill.ts`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ItemChange } from '../../../lib/campaign/inventory';
import { declinedGear, gearChangeId, gearStep, idOfGear, missingGear, type KnownGear } from '../../../lib/npcs/gearFill';
import type { InventoryLedgerView } from '../../character/useInventoryLedger';

export interface GearOffer {
  items: ItemChange[];
  add: () => Promise<void>;
  /** Not wanted: these values are never offered again */
  dismiss: () => Promise<void>;
}

/** The offer to show; null while there is none, and for everyone but DM roles */
export function useNpcGear(npcId: string, assigned: string | null, items: readonly ItemChange[], ledger: InventoryLedgerView | null, reason: string, declined: string): GearOffer | null {
  const [known, setKnown] = useState<KnownGear | null>(null);
  const changeId = idOfGear(known, npcId, assigned);
  useEffect(() => {
    let active = true;
    void gearChangeId(npcId, assigned).then((id) => active && setKnown({ npcId, assigned, id }));
    return () => {
      active = false;
    };
  }, [npcId, assigned]);

  const change = ledger?.dmChange ?? null;
  const missing = useMemo(() => (ledger ? missingGear(items, ledger.changes, ledger.book) : []), [items, ledger]);
  const step = ledger && change && changeId ? gearStep(assigned, changeId, missing, ledger) : 'done';

  // Once for each set of values; when it fails, the offer takes its place
  const tried = useRef<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (step !== 'fill' || !change || !changeId || tried.current === changeId) return;
    tried.current = changeId;
    change({}, missing, reason, changeId).catch((err: unknown) => {
      console.error('[npc] Adding the gear failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(changeId);
    });
  }, [step, change, changeId, missing, reason]);

  if (!change || !changeId || step === 'done' || (step === 'fill' && failed !== changeId)) return null;
  return { items: missing, add: () => change({}, missing, reason, changeId), dismiss: () => change({}, declinedGear(missing), declined, changeId) };
}
