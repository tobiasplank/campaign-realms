/**
 * The spells characters bring to a running fight, by character id (split from
 * useSheetCombat.ts: only the fight itself loads what reads spells).
 */
import { useMemo } from 'react';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { sheetSpellActions, type SpellAction } from '../../lib/encounters/spellActions';
import { itemSpellGrants } from '../../lib/play/spellbook';
import type { OwnPlay } from './CharacterLink';

export function useSheetSpells(sheets: ReadonlyMap<string, DerivedSheet>, ownPlay: ReadonlyMap<string, OwnPlay>, lang: string): ReadonlyMap<string, SpellAction[]> {
  // Item spells count what the owner wears (S2); only the reader's own characters have a play state here
  const equippedKey = [...ownPlay].map(([id, play]) => `${id}:${JSON.stringify(play.state.equipped ?? {})}`).join('|');
  return useMemo(() => {
    const result = new Map<string, SpellAction[]>();
    for (const [id, { sheet, content }] of sheets) {
      const state = ownPlay.get(id)?.state;
      const grants = itemSpellGrants(sheet.carried ?? sheet.equipment.items, state?.equipped, content, state ? (state.attuned ?? []) : undefined);
      result.set(id, sheetSpellActions(sheet, content, lang, grants));
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed when worn items change, not on every play state save
  }, [sheets, lang, equippedKey]);
}
