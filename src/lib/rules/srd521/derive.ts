/**
 * `deriveCharacterSheet`: every value of the character sheet, computed from
 * the build and the rules content. Works on incomplete builds too (wizard
 * preview); missing decisions fall back to neutral values.
 */
import { finalAbilityScores, abilityModifier, resolvedAbilityScores } from './abilities.ts';
import { armorClass } from './armorClass.ts';
import { extraTraining, resolveBuild, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { startingEquipment } from './equipment.ts';
import { hitDicePool, maxHitPoints } from './hitPoints.ts';
import { collectProficiencies, deriveAbilities, deriveSkills, proficiencyBonus, untrainedCheckBonus } from './proficiency.ts';
import { spellcastingClasses } from './spellcasting.ts';
import { freeCasts, spellGroups } from './featureSpells.ts';
import { traitEffects, type TraitEffects } from './grantEffects.ts';
import { activeMagicItems, magicBonus } from '../../items/magic.ts';

/** Whether homebrew traits add anything the sheet shows beyond the common fields */
const hasTraits = (traits: TraitEffects) =>
  traits.uses.length + traits.rollModes.length + traits.drawbacks.length + traits.useTempHp.length + traits.saveDcs.length + traits.spellSlots.length + traits.extraDamage.length + traits.rerolls.length + traits.actions.length + Object.keys(traits.senses).length > 0 || traits.restTempHp.short + traits.restTempHp.long > 0;
import type { AbilityScores, CharacterBuild, CharacterSheet, InventoryEntry, SheetConditions, Speeds } from './types.ts';

/** What a campaign adds to a sheet: the carried items and the item conditions in force */
export interface SheetContext {
  carried?: readonly InventoryEntry[];
  conditions?: SheetConditions | null;
  /** Armor and Shield the player put on (paper doll); absent: the best combination */
  worn?: WornArmor;
  /** Magic items the character is attuned to (play state); absent: not tracked, every item works */
  attuned?: readonly string[];
}
import type { WornArmor } from '../../play/equipment.ts';
import { SIZES, SPEED_MODES, type Size, type SpeedMode } from '../../srd/schema.ts';

export function deriveCharacterSheet(build: CharacterBuild, content: RulesContent, context: SheetContext = {}): CharacterSheet {
  return deriveFromResolved(resolveBuild(build, content), content, context);
}

export function deriveFromResolved(resolved: ResolvedBuild, content: RulesContent, context: SheetContext = {}): CharacterSheet {
  const { build } = resolved;
  // A multiclass character uses the bonus of the character level, not of a class table
  const bonus = resolved.classes.length === 1 ? (resolved.classLevel?.proficiencyBonus ?? proficiencyBonus(build.level)) : proficiencyBonus(build.level);
  const base = (build.abilities?.base ?? finalAbilityScores({ ...build, backgroundBonus: {} })) as AbilityScores;
  const scores = resolvedAbilityScores(resolved);
  const proficiencies = collectProficiencies(resolved, content);
  // Worn and attuned magic items (plan 20261217_plan_srd_magic_items.md, M2): saves, spell attacks and DCs
  const magic = activeMagicItems(context.worn, context.carried ?? [], content, context.attuned);
  const saveBonus = magicBonus(magic, 'saves');
  const spellAttack = magicBonus(magic, 'spellAttack');
  const spellDc = magicBonus(magic, 'spellDc');
  const abilities = deriveAbilities(base, scores, proficiencies, bonus, saveBonus);
  const skills = deriveSkills(resolved, scores, proficiencies, bonus);
  const equipment = startingEquipment(resolved, content);
  const conditions = context.conditions && context.conditions.stages.length > 0 ? context.conditions : null;
  const ac = armorClass(resolved, content, scores, context.carried ?? equipment.items, proficiencies.armor, conditions, context.worn ?? null, context.attuned);
  const species = resolved.species?.data;

  let speed = species?.speed ?? 0;
  const amounts = { level: build.level, proficiencyBonus: bonus, scores };
  const traits = traitEffects(resolved, amounts);
  let darkvision = Math.max(species?.darkvision ?? 0, traits.darkvision);
  const resistances = new Set<string>();
  for (const option of resolved.speciesOptions) {
    if (option.speed !== undefined) speed = option.speed;
    if (option.darkvision !== undefined) darkvision = Math.max(darkvision, option.darkvision);
    if (option.resistance) resistances.add(option.resistance);
  }
  // The sheet assumes the armor of the best Armor Class (armorClass.ts)
  const heavyArmor = content.get('item', ac.armor)?.data.armor?.training === 'heavy';
  const equalModes = new Set<SpeedMode>();
  for (const { grant } of resolved.grants) {
    if (grant.type === 'resistance') for (const type of grant.damageTypes) resistances.add(type);
    if (grant.type === 'unarmored-speed' && !ac.armor && !ac.shield) {
      const value = resolved.counters[grant.counter];
      if (typeof value === 'number') speed += value;
    }
    if (grant.type === 'speed' && !(grant.noHeavyArmor && heavyArmor)) {
      speed += grant.bonus;
      for (const mode of grant.equalModes) equalModes.add(mode);
    }
  }
  // Modes "equal to your Speed" follow the final walking Speed
  const speeds: Speeds = { walk: speed };
  for (const mode of SPEED_MODES) if (equalModes.has(mode)) speeds[mode] = speed;

  const pickedSize = resolved.picks.get('species.size')?.[0];
  const size: Size | null =
    pickedSize && (SIZES as readonly string[]).includes(pickedSize)
      ? (pickedSize as Size)
      : species?.sizes.length === 1
        ? species.sizes[0]
        : null;

  const dex = abilityModifier(scores.dex);
  const casting = spellcastingClasses(resolved, content, scores, bonus, traits.spellSlots).map((info) => ({ ...info, saveDc: info.saveDc + spellDc, attackBonus: info.attackBonus + spellAttack }));
  return {
    level: build.level,
    classes: resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level, subclass: cls.subclass?.ref ?? null })),
    proficiencyBonus: bonus,
    abilities,
    skills,
    passivePerception: 10 + skills.perception.bonus,
    passiveInsight: 10 + skills.insight.bonus,
    passiveInvestigation: 10 + skills.investigation.bonus,
    initiative: dex + (proficiencies.initiative ? bonus : untrainedCheckBonus(proficiencies, bonus)),
    hitPoints: {
      max: maxHitPoints(resolved, abilities.con.modifier, amounts),
      hitDie: resolved.classEntry?.data.hitDie ?? 0,
      hitDice: build.level,
      dice: hitDicePool(resolved),
    },
    armorClass: ac,
    speed,
    speeds,
    size,
    darkvision,
    ...(build.training ? { extraTraining: extraTraining(resolved, content) } : {}),
    proficiencies: {
      armor: [...proficiencies.armor],
      weaponCategories: [...proficiencies.weaponCategories],
      weapons: proficiencies.weapons,
      tools: [...proficiencies.tools],
      languages: [...proficiencies.languages],
    },
    resistances: [...resistances],
    features: resolved.features,
    feats: resolved.feats.map((feat) => feat.ref),
    counters: { ...resolved.counters },
    weaponMasteries: proficiencies.weaponMasteries,
    spellcasting: casting[0] ?? null,
    spellcastingClasses: casting,
    spellGroups: spellGroups(resolved, content, scores, bonus).map((group) => ({
      ...group,
      saveDc: group.saveDc === null ? null : group.saveDc + spellDc,
      attackBonus: group.attackBonus === null ? null : group.attackBonus + spellAttack,
    })),
    freeCasts: freeCasts(resolved, content, bonus),
    equipment: { items: equipment.items, coins: equipment.coins },
    ...(context.carried ? { carried: [...context.carried] } : {}),
    ...(context.worn ? { worn: context.worn } : {}),
    ...(context.attuned ? { attuned: [...context.attuned] } : {}),
    ...(conditions ? { itemConditions: conditions } : {}),
    ...(hasTraits(traits) ? { traits: { uses: traits.uses, rollModes: traits.rollModes, senses: traits.senses, restTempHp: traits.restTempHp, useTempHp: traits.useTempHp, drawbacks: traits.drawbacks, saveDcs: traits.saveDcs, spellSlots: traits.spellSlots, extraDamage: traits.extraDamage, rerolls: traits.rerolls, ...(traits.actions.length > 0 ? { actions: traits.actions } : {}) } } : {}),
  };
}
