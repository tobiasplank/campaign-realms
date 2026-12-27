/**
 * A play state that comes from elsewhere: a DM role at a player's sheet shows
 * what the player's device stored (src/components/character/useDmChanges.ts).
 * It is taken when a newer one arrives and again when the limits of the sheet
 * change (the inventory loaded, a level up), because what they cut before may
 * fit now. `external` gets the state shown so far, so changes made here since
 * then stay.
 */
import { useEffect, useRef } from 'react';
import { normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import type { Change } from './usePlayState';

/** `now`: the state shown, null at the first one; null back: nothing to take */
export type ExternalState = (now: CharacterPlayState | null, normalize: (state: CharacterPlayState) => CharacterPlayState) => CharacterPlayState | null;

export function useExternal(external: ExternalState | null, limits: PlayLimits, update: (next: Change) => void): void {
  const shows = useRef(false);
  useEffect(() => {
    if (!external) return;
    update((now) => {
      const next = external(shows.current ? now : null, (state) => normalizePlayState(state, limits));
      shows.current = true;
      return next && JSON.stringify(next) !== JSON.stringify(now) ? next : now;
    });
  }, [external, limits, update]);
}
