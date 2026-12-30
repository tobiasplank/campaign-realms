/**
 * The name of a weapon as the fight's attack options carry it. Apart from
 * npcCombat.ts, so a sheet can explain a weapon without the code of NPCs.
 */
import { UNARMED_STRIKE } from '../play/attacks';
import type { RulesContent } from '../rules/srd521/content';
import { localize } from '../srd/content';
import { clip } from '../validate';
import { ATTACK_NAME_MAX } from './eventTypes';

/** Name of a sheet weapon's attack option (S2: the sheet's cards find their option by it) */
export function sheetWeaponName(ref: string, content: RulesContent, locale: string, unarmedName: string): string {
  const item = ref === UNARMED_STRIKE ? null : content.get('item', ref);
  return clip(item ? localize(item.name, locale) : unarmedName, ATTACK_NAME_MAX);
}
