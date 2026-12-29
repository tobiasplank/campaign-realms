/**
 * The sheet changed while its play state is in use (a DM role's edit, taken
 * over live), or since the state was stored: the page that stores fits it to
 * the new limits (`normalizePlayState`), which changes nothing twice, on
 * whichever device. Answers with the state and the limits to show and count
 * with, which fit each other on every page: also while it still has the older
 * sheet, and where it doesn't store (any more).
 */
import { useEffect, useMemo, useRef } from 'react';
import { limitsOf, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import type { PlayStateStore } from './usePlayState';

/** Only the number of the sheet is new: worth no save, whose answer could get lost */
const onlyNumber = (now: CharacterPlayState, next: CharacterPlayState) => now.trackers?.maxHp === next.trackers?.maxHp && JSON.stringify({ ...next, trackers: now.trackers }) === JSON.stringify(now);

/** `opened`: the state as it was stored when the page opened */
export function useFittedPlay({ state, fit, leader }: Pick<PlayStateStore, 'state' | 'fit' | 'leader'>, limits: PlayLimits, opened: CharacterPlayState | null | undefined, enabled: boolean): { state: CharacterPlayState; limits: PlayLimits } {
  const { sheet } = limits;
  const from = opened?.trackers;
  /** The page opened with a state fitted only here, not on the server; a higher number comes from another sheet (a copy) */
  const unfitted = useRef(!!from && sheet !== undefined && (from.sheet > sheet || (from.sheet < sheet && from.maxHp !== limits.maxHp)));
  /** The server knows a maximum for the damage; a state from before that gets it with the next sheet */
  const numbered = useRef(!!from);
  useEffect(() => {
    if (!leader || !enabled || sheet === undefined) return;
    const first = unfitted.current;
    const skips = !first && numbered.current;
    unfitted.current = false;
    fit((now) => {
      if (!first && now.trackers && now.trackers.sheet >= sheet) return now;
      const next = normalizePlayState(now, limits);
      if (skips && onlyNumber(now, next)) return now;
      numbered.current = true;
      return next;
    });
  }, [limits, sheet, leader, enabled, fit]);
  const { maxHp } = limitsOf(state, limits);
  const shown = useMemo(() => (sheet !== undefined && state.trackers && state.trackers.sheet < sheet && state.trackers.maxHp !== limits.maxHp ? normalizePlayState(state, limits) : state), [state, limits, sheet]);
  return { state: shown, limits: useMemo(() => (maxHp === limits.maxHp ? limits : { ...limits, maxHp }), [limits, maxHp]) };
}
