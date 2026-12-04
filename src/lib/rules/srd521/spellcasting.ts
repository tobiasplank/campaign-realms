/**
 * Spellcasting of the class: ability, save DC, attack bonus, cantrips,
 * prepared spells and spell slots at the character level.
 */
import { abilityModifier } from './abilities.ts';
import { alwaysPreparedSpells, maxSpellLevel, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { AbilityScores, SpellcastingInfo } from './types.ts';

export function spellcasting(resolved: ResolvedBuild, content: RulesContent, scores: AbilityScores, bonus: number): SpellcastingInfo | null {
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
    maxSpellLevel: maxSpellLevel(row),
    knownCantrips: [...(resolved.picks.get('class.cantrips') ?? [])],
    preparedList: [...(resolved.picks.get('class.spells') ?? [])],
    alwaysPrepared: alwaysPreparedSpells(resolved, content),
  };
}
