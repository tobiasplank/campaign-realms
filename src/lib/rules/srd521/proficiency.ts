/**
 * Proficiency bonus, saving throws, skills, tools, armor and weapon training,
 * languages and weapon masteries.
 */
import { ABILITIES, SKILLS, SKILL_ABILITY, type Ability, type Skill } from '../../srd/vocabulary.ts';
import { abilityModifier } from './abilities.ts';
import { extraTraining, picksOfKind, proficientSkills, proficientWeaponCategories, proficientWeapons, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { AbilityScores, DerivedAbility, DerivedSkill } from './types.ts';

/** Proficiency bonus by character level: +2 at levels 1 to 4, +6 at 17 to 20 */
export const proficiencyBonus = (level: number): number => Math.ceil(level / 4) + 1;

export interface Proficiencies {
  savingThrows: Set<Ability>;
  skills: Set<string>;
  expertise: Set<string>;
  armor: Set<string>;
  weaponCategories: Set<string>;
  weapons: string[];
  tools: Set<string>;
  languages: Set<string>;
  weaponMasteries: string[];
  jackOfAllTrades: boolean;
  initiative: boolean;
}

export function collectProficiencies(resolved: ResolvedBuild, content: RulesContent): Proficiencies {
  const armor = new Set<string>();
  const tools = new Set<string>();
  const languages = new Set<string>();
  let jackOfAllTrades = false;
  let initiative = false;
  for (const { grant } of resolved.grants) {
    if (grant.type === 'proficiency') {
      for (const value of grant.armor ?? []) armor.add(value);
      for (const value of grant.tools ?? []) {
        const ref = content.resolve('item', value);
        if (ref) tools.add(ref);
      }
      for (const value of grant.languages ?? []) {
        const ref = content.resolve('language', value);
        if (ref) languages.add(ref);
      }
    }
    if (grant.type === 'jack-of-all-trades') jackOfAllTrades = true;
    if (grant.type === 'initiative-proficiency') initiative = true;
  }
  const added = extraTraining(resolved, content);
  for (const ref of added.tools) tools.add(ref);
  for (const ref of added.languages) languages.add(ref);
  const skills = proficientSkills(resolved);
  for (const value of picksOfKind(resolved, ['tool', 'skill-or-tool'])) if (!skills.has(value)) tools.add(value);
  for (const value of picksOfKind(resolved, ['language'])) languages.add(value);
  return {
    // Homebrew traits may add saving throw proficiencies (save-proficiency grants)
    savingThrows: new Set([...(resolved.classEntry?.data.savingThrows ?? []), ...resolved.grants.flatMap(({ grant }) => (grant.type === 'save-proficiency' ? grant.abilities : []))]),
    skills,
    expertise: new Set([...picksOfKind(resolved, ['expertise']), ...added.expertise]),
    armor,
    weaponCategories: proficientWeaponCategories(resolved),
    weapons: proficientWeapons(resolved, content),
    tools,
    languages,
    weaponMasteries: picksOfKind(resolved, ['weapon-mastery']),
    jackOfAllTrades,
    initiative,
  };
}

export function deriveAbilities(
  base: AbilityScores,
  scores: AbilityScores,
  proficiencies: Proficiencies,
  bonus: number,
  /** Bonus of magic items to every saving throw (Ring of Protection) */
  saveBonus = 0,
): Record<Ability, DerivedAbility> {
  const result = {} as Record<Ability, DerivedAbility>;
  for (const ability of ABILITIES) {
    const modifier = abilityModifier(scores[ability]);
    const saveProficient = proficiencies.savingThrows.has(ability);
    result[ability] = {
      base: base[ability],
      bonus: scores[ability] - base[ability],
      score: scores[ability],
      modifier,
      save: modifier + (saveProficient ? bonus : 0) + saveBonus,
      saveProficient,
    };
  }
  return result;
}

/** Ability check bonus without proficiency: Jack of All Trades adds half the bonus */
export const untrainedCheckBonus = (proficiencies: Proficiencies, bonus: number): number =>
  proficiencies.jackOfAllTrades ? Math.floor(bonus / 2) : 0;

export function deriveSkills(
  resolved: ResolvedBuild,
  scores: AbilityScores,
  proficiencies: Proficiencies,
  bonus: number,
): Record<Skill, DerivedSkill> {
  // Thaumaturge / Magician: a skill bonus equal to an ability modifier (minimum +1)
  const extra = new Map<Skill, number>();
  for (const { grant } of resolved.grants) {
    if (grant.type !== 'skill-bonus') continue;
    const value = Math.max(grant.minimum, abilityModifier(scores[grant.ability]));
    for (const skill of grant.skills) extra.set(skill, (extra.get(skill) ?? 0) + value);
  }
  const result = {} as Record<Skill, DerivedSkill>;
  for (const skill of SKILLS) {
    const ability = SKILL_ABILITY[skill];
    const proficient = proficiencies.skills.has(skill);
    const expertise = proficient && proficiencies.expertise.has(skill);
    const training = expertise ? bonus * 2 : proficient ? bonus : untrainedCheckBonus(proficiencies, bonus);
    result[skill] = { ability, proficient, expertise, bonus: abilityModifier(scores[ability]) + training + (extra.get(skill) ?? 0) };
  }
  return result;
}
