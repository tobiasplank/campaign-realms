/**
 * An edit of the sheet after a choice at the table counts (`settleRestChoices`):
 * the owner's page that stores brings both together, once per sheet. DM roles
 * and NPC pages only show them together. Goes through `fit`, so it is no
 * change of the member and never stands against one from another device.
 * What does it loads later: only some characters ever have such a choice.
 */
import { useEffect } from 'react';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import type { PlayStateStore } from './usePlayState';

/** `sheet`: the revision of the stored sheet `build` is from; absent for NPCs */
export function useSettledChoices({ state, fit, leader }: Pick<PlayStateStore, 'state' | 'fit' | 'leader'>, build: CharacterBuild | null, content: RulesContent, sheet: number | undefined, enabled: boolean): void {
  const { restChoices, restBase } = state;
  useEffect(() => {
    if (!enabled || !leader || !build || sheet === undefined || !restChoices) return;
    let current = true;
    import('../../lib/play/restBase')
      .then(({ settleRestChoices }) => current && fit((now) => settleRestChoices(now, build, content, sheet)))
      .catch((err: unknown) => console.error('[play] Loading the choices after a rest failed:', err));
    return () => {
      current = false;
    };
  }, [enabled, leader, build, content, sheet, restChoices, restBase, fit]);
}
