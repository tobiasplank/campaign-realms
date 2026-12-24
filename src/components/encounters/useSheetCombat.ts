/**
 * What characters bring to a fight from their derived sheets (phase P6c, E5;
 * split from EncountersApp.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): attacks, features, saves,
 * Armor Class, Speed and pursuit values, by character id. Their spells:
 * useSheetSpells.ts.
 */
import { useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { sheetSaves } from '../../lib/encounters/actions';
import type { AttackOption } from '../../lib/encounters/events';
import { sheetFeatureActions, type FeatureAction } from '../../lib/encounters/features';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { sheetAttackOptions } from '../../lib/encounters/npcCombat';
import { sheetChase, type ChaseValues } from '../../lib/encounters/pursuit';
import type { Ability } from '../../lib/srd/schema';

/** Weapon attacks, saves and armor class from the derived sheets (phase P6c, E5) */
export function useSheetCombat(sheets: ReadonlyMap<string, DerivedSheet>, dictionary: TranslationDictionary, lang: string) {
  return useMemo(() => {
    const attacks = new Map<string, AttackOption[]>();
    const features = new Map<string, FeatureAction[]>();
    const armor = new Map<string, number>();
    const speed = new Map<string, number>();
    const saves = new Map<string, Record<Ability, number>>();
    const chase = new Map<string, ChaseValues>();
    for (const [id, { sheet, content }] of sheets) {
      chase.set(id, sheetChase(sheet));
      armor.set(id, sheet.armorClass.value);
      speed.set(id, sheet.speed);
      saves.set(id, sheetSaves(sheet));
      attacks.set(id, sheetAttackOptions(sheet, content, lang, dictionary.characters.play.unarmedStrike, dictionary.encounters.attack.offHandName));
      features.set(id, sheetFeatureActions(sheet, content, lang, { unarmed: dictionary.characters.play.unarmedStrike, featureAttack: dictionary.encounters.attack.featureAttackName }));
    }
    return { attacks, features, armor, speed, saves, chase };
  }, [sheets, dictionary, lang]);
}
