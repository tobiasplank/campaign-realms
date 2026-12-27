/**
 * The campaign's paused fights with their events, the latest first (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 4). `loaded` is
 * null for a fight that could not be opened, so its card still shows. One this
 * browser lacks a key of is asked for again with every load of the running
 * fight, which a new key sets off (`loadPausedEncounter` keeps the others).
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import { readsAll, type LoadedEncounter, type PausedEncounter } from '../../lib/encounters/client';
import { loadPausedEncounter } from '../../lib/encounters/pastFights';

export interface OpenPausedFight extends PausedEncounter {
  loaded: LoadedEncounter | null;
}

/** Null while loading */
export function usePausedFights(campaignId: string, identity: Identity, loaded: LoadedEncounter | null): OpenPausedFight[] | null {
  const [fights, setFights] = useState<OpenPausedFight[] | null>(null);
  const paused = loaded?.paused ?? null;
  const key = paused?.map((item) => `${item.id}@${item.pausedAt}`).join(' ') ?? null;
  // One that did not open, or not whole for lack of a key, is tried again with every load
  const again = fights?.some((fight) => !fight.loaded || !readsAll(fight.loaded)) ? loaded : null;
  useEffect(() => {
    if (!paused) return;
    let active = true;
    void Promise.all(
      paused.map(async (item): Promise<OpenPausedFight> => {
        try {
          return { ...item, loaded: await loadPausedEncounter(campaignId, item, identity) };
        } catch (err) {
          console.error('[encounters] Loading a paused fight failed:', err);
          return { ...item, loaded: null };
        }
      }),
    ).then((result) => active && setFights(result));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a paused fight never changes: reloaded only when the list does, or `again`
  }, [campaignId, identity, key, again]);
  return fights;
}
