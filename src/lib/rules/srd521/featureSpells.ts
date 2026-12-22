/**
 * Spells beyond the class spell lists: spells class and subclass features
 * let the character cast (Wild Companion, Dragon Companion), cantrips of
 * class feature choices (Thaumaturge, Magician, Blessed Warrior), spells of
 * feats (Magic Initiate) and of the species (Elven Lineage, Gnomish Lineage,
 * Fiendish Legacy), and how often each is cast without a spell slot.
 *
 * Feat and species spells use their own spellcasting ability (chosen with
 * the feat or species), so they form their own groups instead of joining a
 * class.
 */
import { ABILITIES, type Ability, type FeatureSpell, type FreeCasts, type RestKind } from '../../srd/schema.ts';
import { abilityModifier } from './abilities.ts';
import type { ResolvedBuild, ResolvedClass } from './choices.ts';
import { refKey, type RulesContent } from './content.ts';
import { subclassFeaturePrefix } from './multiclass.ts';
import { speciesCantrip } from './restChoices.ts';
import type { AbilityScores, CharacterSheet, FreeCast, SpellGroup } from './types.ts';

/** Feature spells of class grants, with the class level that counts */
interface GrantedSpell {
  entry: FeatureSpell;
  /** Reference of the class, subclass or species that grants it */
  source: string;
  limit: number;
  prepared: boolean;
}

function grantedSpells(resolved: ResolvedBuild): GrantedSpell[] {
  const result: GrantedSpell[] = [];
  for (const { grant, ref, level } of resolved.grants) {
    if (grant.type !== 'prepared-spells' && grant.type !== 'cast-spells') continue;
    const limit = level ?? resolved.build.level;
    for (const entry of grant.spells) result.push({ entry, source: ref, limit, prepared: grant.type === 'prepared-spells' });
  }
  return result;
}

/** Class and subclass references of a class */
const classSources = (cls: ResolvedClass): Set<string> => new Set([cls.entry.ref, ...(cls.subclass ? [cls.subclass.ref] : [])]);

/** Spells the features of a class let the character cast without preparing them */
export function classFeatureSpells(resolved: ResolvedBuild, content: RulesContent, cls: ResolvedClass): string[] {
  const own = classSources(cls);
  const refs = new Set<string>();
  for (const { entry, source, limit, prepared } of grantedSpells(resolved)) {
    if (prepared || !own.has(source) || entry.level > limit) continue;
    const ref = content.resolve('spell', entry.spell);
    if (ref) refs.add(ref);
  }
  return [...refs];
}

/**
 * Cantrips picked in choices of the class's own features and subclass
 * features, apart from the class's cantrip list (`<prefix>.cantrips`)
 */
export function classFeatureCantrips(resolved: ResolvedBuild, cls: ResolvedClass): string[] {
  const prefixes = [`${cls.prefix}.feature.`, `${subclassFeaturePrefix(cls.prefix)}.feature.`];
  const refs = new Set<string>();
  for (const slot of resolved.slots) {
    if (slot.kind !== 'cantrip' || !prefixes.some((prefix) => slot.id.startsWith(prefix))) continue;
    for (const ref of resolved.picks.get(slot.id) ?? []) refs.add(ref);
  }
  return [...refs];
}

const pickedAbility = (resolved: ResolvedBuild, slotId: string): Ability | null => {
  const value = resolved.picks.get(slotId)?.[0];
  return value && (ABILITIES as readonly string[]).includes(value) ? (value as Ability) : null;
};

/** Spells of feats and the species, each group with its own spellcasting ability */
export function spellGroups(resolved: ResolvedBuild, content: RulesContent, scores: AbilityScores, bonus: number): SpellGroup[] {
  const groups: SpellGroup[] = [];
  const stats = (ability: Ability | null) => {
    if (!ability) return { saveDc: null, attackBonus: null };
    const modifier = abilityModifier(scores[ability]);
    return { saveDc: 8 + bonus + modifier, attackBonus: bonus + modifier };
  };
  const sort = (refs: Iterable<string>) => {
    const cantrips: string[] = [];
    const spells: string[] = [];
    for (const ref of new Set(refs)) {
      const level = content.get('spell', ref)?.data.level;
      if (level === undefined) continue;
      (level === 0 ? cantrips : spells).push(ref);
    }
    return { cantrips, spells };
  };

  for (const feat of resolved.feats) {
    const refs: string[] = [];
    for (const slot of resolved.slots) {
      if ((slot.kind === 'cantrip' || slot.kind === 'spell') && slot.id.startsWith(`${feat.prefix}.`)) refs.push(...(resolved.picks.get(slot.id) ?? []));
    }
    if (refs.length === 0) continue;
    const ability = pickedAbility(resolved, `${feat.prefix}.ability`);
    groups.push({ key: feat.prefix, source: 'feat', ref: feat.ref, ability, ...stats(ability), ...sort(refs) });
  }

  const species = resolved.species;
  if (species) {
    const refs: string[] = [];
    const level = resolved.build.level;
    for (const [trait, options] of Object.entries(species.data.options ?? {})) {
      const key = resolved.picks.get(`species.option.${trait}`)?.[0];
      for (const entry of options.find((option) => option.key === key)?.spells ?? []) {
        if (entry.level > level) continue;
        // A cantrip the character may replace after a Long Rest (High Elf)
        const ref = entry.restSwap ? speciesCantrip(resolved, content, trait) : content.resolve('spell', entry.spell);
        if (ref) refs.push(ref);
      }
    }
    for (const { entry, source, limit } of grantedSpells(resolved)) {
      if (source !== species.ref || entry.level > limit) continue;
      const ref = content.resolve('spell', entry.spell);
      if (ref) refs.push(ref);
    }
    if (refs.length > 0) {
      const ability = pickedAbility(resolved, 'species.spellcasting-ability');
      const option = resolved.speciesOptions.find((candidate) => (candidate.spells ?? []).length > 0)?.name;
      groups.push({ key: 'species', source: 'species', ref: species.ref, ...(option ? { option } : {}), ability, ...stats(ability), ...sort(refs) });
    }
  }
  return groups;
}

/** Casts without a spell slot of every feature, feat and species spell */
export function freeCasts(resolved: ResolvedBuild, content: RulesContent, bonus: number): FreeCast[] {
  const result: FreeCast[] = [];
  const add = (spell: string | null, free: FreeCasts | undefined, recharge: RestKind | undefined) => {
    if (!spell || free === undefined || result.some((cast) => cast.spell === spell)) return;
    if (typeof free === 'object') {
      const value = resolved.counters[free.counter];
      if (typeof value === 'number' && value > 0) result.push({ spell, key: free.counter, max: value, counter: true });
      return;
    }
    const max = free === 'proficiency' ? bonus : free;
    if (max > 0) result.push({ spell, key: `free-${refKey(spell)}`, max, counter: false, ...(recharge === 'short' ? { recharge } : {}) });
  };
  for (const { entry, limit } of grantedSpells(resolved)) {
    if (entry.level <= limit) add(content.resolve('spell', entry.spell), entry.free, entry.recharge);
  }
  for (const option of resolved.speciesOptions) {
    for (const entry of option.spells ?? []) {
      if (entry.level <= resolved.build.level) add(content.resolve('spell', entry.spell), entry.free, entry.recharge);
    }
  }
  for (const slot of resolved.slots) {
    if (!slot.freeCasts) continue;
    for (const ref of resolved.picks.get(slot.id) ?? []) add(ref, slot.freeCasts, slot.recharge);
  }
  return result;
}

/** Every spell on the sheet: class lists, spellbooks, class features, feats and species */
export function sheetSpellRefs(sheet: Pick<CharacterSheet, 'spellcastingClasses' | 'spellGroups'>): string[] {
  const refs = new Set<string>();
  for (const casting of sheet.spellcastingClasses) {
    for (const ref of [...casting.knownCantrips, ...casting.featureCantrips, ...casting.preparedList, ...casting.alwaysPrepared, ...casting.featureSpells, ...(casting.spellbook ?? [])]) refs.add(ref);
  }
  for (const group of sheet.spellGroups) for (const ref of [...group.cantrips, ...group.spells]) refs.add(ref);
  return [...refs];
}

/** The sheet has spells to show: a spellcasting class, or spells from a feat or the species */
export const hasSpells = (sheet: Pick<CharacterSheet, 'spellcastingClasses' | 'spellGroups'>): boolean =>
  sheet.spellcastingClasses.length > 0 || sheet.spellGroups.length > 0;
