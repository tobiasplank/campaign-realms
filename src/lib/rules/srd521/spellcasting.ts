/**
 * Spellcasting per class: ability, save DC, attack bonus, cantrips,
 * prepared spells and the highest spell level by the class's own level,
 * plus the cantrips and spells the class's features add (featureSpells.ts).
 * Spell slots are shared: with Spellcasting from two or more classes they
 * come from the Multiclass Spellcaster table (multiclass.ts); Pact Magic
 * slots stay with the Warlock.
 */
import { abilityModifier } from './abilities.ts';
import { classAlwaysPrepared, maxSpellLevel, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { classFeatureCantrips, classFeatureSpells } from './featureSpells.ts';
import { withExtraSlots } from './grantEffects.ts';
import { sharedSpellSlots } from './multiclass.ts';
import type { AbilityScores, SpellcastingInfo } from './types.ts';

/** `extraSlots`: spell slots of homebrew grants, added to the shared slots */
export function spellcastingClasses(resolved: ResolvedBuild, content: RulesContent, scores: AbilityScores, bonus: number, extraSlots: readonly number[] = []): SpellcastingInfo[] {
  const shared = sharedSpellSlots(resolved.classes.map((cls) => ({ data: cls.entry.data, level: cls.level, row: cls.row })));
  const slots = extraSlots.length > 0 ? withExtraSlots(shared, extraSlots) : shared;
  const result: SpellcastingInfo[] = [];
  for (const cls of resolved.classes) {
    const casting = cls.entry.data.spellcasting;
    const row = cls.row;
    if (!casting || !row) continue;
    const modifier = abilityModifier(scores[casting.ability]);
    const always = classAlwaysPrepared(resolved, content, cls);
    result.push({
      class: cls.entry.ref,
      prefix: cls.prefix,
      ability: casting.ability,
      kind: casting.kind,
      saveDc: 8 + bonus + modifier,
      attackBonus: bonus + modifier,
      cantrips: row.cantrips ?? 0,
      preparedSpells: row.preparedSpells ?? 0,
      spellSlots: casting.kind === 'pact' ? [] : [...slots],
      pactSlots: row.pactSlots ? { ...row.pactSlots } : null,
      maxSpellLevel: maxSpellLevel(row),
      knownCantrips: [...(resolved.picks.get(`${cls.prefix}.cantrips`) ?? [])],
      preparedList: [...(resolved.picks.get(`${cls.prefix}.spells`) ?? [])],
      alwaysPrepared: always,
      featureCantrips: classFeatureCantrips(resolved, cls),
      featureSpells: classFeatureSpells(resolved, content, cls).filter((ref) => !always.includes(ref)),
      ...(casting.spellbook
        ? { spellbook: [...(resolved.picks.get(`${cls.prefix}.spellbook`) ?? []), ...(resolved.picks.get(`${cls.prefix}.spellbook.copied`) ?? [])] }
        : {}),
    });
  }
  return result;
}
