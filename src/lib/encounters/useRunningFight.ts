/**
 * The campaign's running fight in an island (package S4 of
 * documentation/20261223_audit_2a_fixplan.md): all islands of a page share
 * one loader (`liveFight.ts`).
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { Identity } from '../crypto/identity';
import { fightSnapshot, NO_FIGHT, reloadFight, watchFight, type FightSnapshot } from './liveFight';

/** Loads nothing without campaign or identity */
export function useRunningFight(campaignId: string | null, identity: Identity | null): FightSnapshot & { reload: () => void } {
  const userId = identity?.userId ?? null;
  const subscribe = useCallback((listener: () => void) => (campaignId && identity ? watchFight(campaignId, identity, listener) : () => {}), [campaignId, identity]);
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (campaignId && userId ? fightSnapshot(campaignId, userId) : NO_FIGHT),
    () => NO_FIGHT,
  );
  const reload = useCallback(() => {
    if (campaignId && userId) reloadFight(campaignId, userId);
  }, [campaignId, userId]);
  return { ...snapshot, reload };
}
