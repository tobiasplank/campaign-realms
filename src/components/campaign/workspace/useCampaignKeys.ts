/**
 * The campaign's keys for views that keep them open: fetched when the view
 * opens and again whenever a key is handed on or replaced. The result only
 * changes when the keys do, so what is loaded with them loads again then and
 * not before. Views that fetch the keys in every load of their own don't
 * need it; no view fetches them only once
 * (src/lib/campaign/__tests__/freshKeys.test.ts).
 */
import { useEffect, useState } from 'react';
import { ensureCampaignKeys, sameKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const KEY_TABLES = ['campaign_keys'] as const;

/** `identity` null: not yet, e.g. while the vault is locked or the keys are not needed */
export function useCampaignKeys(campaignId: string, identity: Identity | null): { keys: CampaignKeys | null; failed: boolean } {
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, KEY_TABLES, () => setRun((count) => count + 1), { enabled: identity !== null });
  useEffect(() => {
    if (!identity) return;
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((next) => {
        if (!active) return;
        setKeys((before) => (before && sameKeys(before, next) ? before : next));
        setFailed(false);
      })
      .catch((err: unknown) => {
        console.error('[campaign-keys] Opening the keys for a view failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);
  // Keys that are there stay in use when looking again fails
  return { keys, failed: failed && keys === null };
}
