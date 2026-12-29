/**
 * The sheet changed while its play state is in use (a DM role's edit, taken
 * over live): current hit points, slots and uses fit the new maximums
 * (`fitPlayState`). Limits that change for another reason, such as an item
 * put on, stay as they were: spent amounts are clamped with the next change.
 */
import { useEffect, useRef } from 'react';
import { fitPlayState, type PlayLimits } from '../../lib/play/state';
import { samePlayState } from '../../lib/play/rebase';
import type { PlayStateStore } from './usePlayState';

export function useFittedPlay({ update, leader }: Pick<PlayStateStore, 'update' | 'leader'>, limits: PlayLimits, sheetRevision: number, enabled: boolean): void {
  const fitted = useRef({ limits, sheetRevision });
  useEffect(() => {
    const before = fitted.current;
    if (before.limits === limits) return;
    fitted.current = { limits, sheetRevision };
    // Only the page that stores does it, and any other device of the owner comes to the same values
    if (before.sheetRevision === sheetRevision || !leader || !enabled) return;
    update((now) => {
      const next = fitPlayState(now, before.limits, limits);
      return samePlayState(now, next) ? now : next;
    }, true);
  }, [limits, sheetRevision, leader, enabled, update]);
}
