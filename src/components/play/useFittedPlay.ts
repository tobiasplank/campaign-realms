/**
 * The sheet changed while its play state is in use (a DM role's edit, taken
 * over live), or since the state was stored: the page that stores fits it to
 * the new limits (`normalizePlayState`), which changes nothing twice, on
 * whichever device. Answers with the limits to show and count with, also
 * while this page still has the older sheet.
 */
import { useEffect, useMemo, useRef } from 'react';
import { limitsOf, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import type { PlayStateStore } from './usePlayState';

/** `opened`: the state as it was stored when the page opened */
export function useFittedPlay({ state, update, leader }: Pick<PlayStateStore, 'state' | 'update' | 'leader'>, limits: PlayLimits, opened: CharacterPlayState | null | undefined, enabled: boolean): PlayLimits {
  /** The page opened with a state fitted only here, not on the server */
  const unfitted = useRef(!!opened?.trackers && opened.trackers.sheet !== limits.sheet);
  useEffect(() => {
    if (!leader || !enabled || limits.sheet === undefined) return;
    const { sheet } = limits;
    update((now) => (!unfitted.current && now.trackers && now.trackers.sheet >= sheet ? now : normalizePlayState(now, limits)));
    unfitted.current = false;
  }, [limits, leader, enabled, update]);
  const { maxHp } = limitsOf(state, limits);
  return useMemo(() => (maxHp === limits.maxHp ? limits : { ...limits, maxHp }), [limits, maxHp]);
}
