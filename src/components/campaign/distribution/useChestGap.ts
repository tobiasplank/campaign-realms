/**
 * Asks again while a member lacks keys of a party's storage, and tells once
 * they have arrived. Keys come without a change signal, so an open page
 * would not notice them.
 */
import { useEffect, useRef } from 'react';
import { lacksChestKeys } from '../../../lib/campaign/inventoryStore';

const ASK_MS = 15_000;

export function useChestGap(campaignId: string, partyId: string | null, userId: string, waiting: boolean, onComplete: () => void): void {
  const complete = useRef(onComplete);
  complete.current = onComplete;
  useEffect(() => {
    if (!waiting || !partyId) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      lacksChestKeys(campaignId, partyId, userId)
        .then((lacks) => active && !lacks && complete.current())
        .catch((err: unknown) => console.warn('[party storage] Asking for missing keys failed:', err));
    }, ASK_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [campaignId, partyId, userId, waiting]);
}
