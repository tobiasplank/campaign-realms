/**
 * Spellcasting of the class: ability, save DC, attack bonus, cantrips,
 * prepared spells and spell slots at the character level.
 */
import { abilityModifier } from './abilities.ts';
import type { ResolvedBuild } from './choices.ts';
import type { AbilityScores, SpellcastingInfo } from './types.ts';

export function spellcasting(resolved: ResolvedBuild, scores: AbilityScores, bonus: number): SpellcastingInfo | null {
  const casting = resolved.classEntry?.data.spellcasting;
  const row = resolved.classLevel;
  if (!casting || !row) return null;
  const modifier = abilityModifier(scores[casting.ability]);
  return {
    ability: casting.ability,
    kind: casting.kind,
    saveDc: 8 + bonus + modifier,
    attackBonus: bonus + modifier,
    cantrips: row.cantrips ?? 0,
    preparedSpells: row.preparedSpells ?? 0,
    spellSlots: [...(row.spellSlots ?? [])],
    pactSlots: row.pactSlots ? { ...row.pactSlots } : null,
  };
}
