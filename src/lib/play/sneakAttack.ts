/**
 * Sneak Attack of a sheet (SRD 5.2.1, Rogue): its name and its dice from the
 * class table. The sheet shows them with the extra damage; when they count in
 * a fight says encounters/sneakAttack.ts.
 */
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import type { LocalizedText } from '../srd/content';
import { parseDice } from './dice';

/** Key of the class feature and of the counter that holds its dice */
const SNEAK = 'sneak-attack';

/** The dice of a sheet's Sneak Attack; null without the feature */
export function sneakOf(sheet: CharacterSheet, content: RulesContent): { name: LocalizedText; dice: string } | null {
  const dice = sheet.counters[SNEAK];
  const feature = sheet.features.find((entry) => entry.key === SNEAK && entry.source === 'class');
  const entry = feature && content.get('class', feature.ref)?.data.features.find((item) => item.key === SNEAK);
  return entry && typeof dice === 'string' && parseDice(dice) ? { name: entry.name, dice } : null;
}
