/**
 * An edit of the sheet after a choice at the table counts (`settleRestChoices`):
 * the owner's page that stores brings both together, once per sheet. DM roles
 * and NPC pages only show them together. Goes through `fit`, so it is no
 * change of the member and never stands against one from another device.
 */
import { useEffect } from 'react';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { settleRestChoices } from '../../lib/play/restBase';
import type { PlayStateStore } from './usePlayState';

/** `sheet`: the revision of the stored sheet `build` is from; absent for NPCs */
export function useSettledChoices({ state, fit, leader }: Pick<PlayStateStore, 'state' | 'fit' | 'leader'>, build: CharacterBuild | null, content: RulesContent, sheet: number | undefined, enabled: boolean): void {
  const { restChoices, restBase } = state;
  useEffect(() => {
    if (!enabled || !leader || !build || sheet === undefined || !restChoices) return;
    fit((now) => settleRestChoices(now, build, content, sheet));
  }, [enabled, leader, build, content, sheet, restChoices, restBase, fit]);
}
