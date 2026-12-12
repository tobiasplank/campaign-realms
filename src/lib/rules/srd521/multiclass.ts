/**
 * Multiclassing after SRD 5.2.1 (phase 14, "Character Creation" >
 * "Multiclassing").
 *
 * A build keeps its first class in `class` and the character level in
 * `level`; further classes with their levels are listed in `multiclass`, in
 * the order they were taken. The first class has the remaining levels. The
 * choices of the first class keep their slot ids (`class.*`); a further
 * class uses `mc.<class key>.*`, so adding a class never moves existing
 * picks.
 *
 * Rules applied here and in the engine:
 * - Prerequisite: 13 in the primary ability of every class (first and new)
 * - Proficiency bonus by character level
 * - Hit points: the first class's die at character level 1, every other
 *   level its class's die as for levels after 1; Hit Dice per die type
 * - Proficiencies: only the traits of the class's "As a Multiclass
 *   Character" box (`ClassData.multiclass`); no saving throws, no starting
 *   equipment
 * - Spell slots: with Spellcasting from two or more classes, the full levels
 *   of full casters plus half (rounded up) of half casters, looked up in the
 *   Multiclass Spellcaster table; Pact Magic stays separate
 */
import type { Ability, ClassData, ClassLevel, SpellcastingProgression } from '../../srd/schema.ts';
import { refKey } from './content.ts';
import type { CharacterBuild, ContentEntry, MulticlassLevel } from './types.ts';

/** Score each primary ability needs for multiclassing */
export const MULTICLASS_MINIMUM = 13;

/** Most further classes a build may list (the SRD has 12 classes) */
export const MAX_MULTICLASSES = 11;

/** Slot prefix of a class: `class` for the first one, `mc.<key>` for the others */
export const classSlotPrefix = (ref: string, initial: boolean): string => (initial ? 'class' : `mc.${refKey(ref)}`);

/** Slot id of the subclass choice of a class */
export const subclassSlotId = (prefix: string): string => `${prefix}.subclass`;

/** Prefix of the subclass feature choices of a class */
export const subclassFeaturePrefix = (prefix: string): string => (prefix === 'class' ? 'subclass' : `${prefix}.subclass`);

/** The further classes of a build */
export const multiclassesOf = (build: CharacterBuild): readonly MulticlassLevel[] => build.multiclass ?? [];

/** Levels of the first class: the character level minus the levels of the further classes */
export const initialClassLevel = (build: CharacterBuild): number =>
  build.level - multiclassesOf(build).reduce((sum, entry) => sum + entry.level, 0);

/**
 * Multiclass Spellcaster table: spell slots per spell level (index 0 =
 * level 1) by spellcaster level 1 to 20; the same as a full caster's table.
 */
export const MULTICLASS_SPELL_SLOTS: readonly (readonly number[])[] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/**
 * How a class counts toward the Multiclass Spellcaster table; null for
 * classes without the Spellcasting feature (Pact Magic counts separately).
 * Campaign classes without `progression` are read from their table: a full
 * caster has three level 1 slots at class level 2.
 */
export function spellcastingProgression(data: ClassData): SpellcastingProgression | null {
  const casting = data.spellcasting;
  if (!casting || casting.kind !== 'prepared') return null;
  if (casting.progression) return casting.progression;
  const second = data.levels.find((row) => row.level === 2);
  return (second?.spellSlots?.[0] ?? 0) >= 3 ? 'full' : 'half';
}

export interface CasterClass {
  data: ClassData;
  level: number;
}

/** Spellcaster level for the Multiclass Spellcaster table */
export function spellcasterLevel(classes: readonly CasterClass[]): number {
  let total = 0;
  for (const { data, level } of classes) {
    const progression = spellcastingProgression(data);
    if (progression === 'full') total += level;
    else if (progression === 'half') total += Math.ceil(level / 2);
  }
  return total;
}

/**
 * Spell slots of the character: with Spellcasting from one class that
 * class's own table row, from two or more the Multiclass Spellcaster table.
 */
export function sharedSpellSlots(classes: readonly (CasterClass & { row: ClassLevel | null })[]): number[] {
  const casters = classes.filter((entry) => spellcastingProgression(entry.data) !== null);
  if (casters.length === 0) return [];
  if (casters.length === 1) return [...(casters[0].row?.spellSlots ?? [])];
  const level = Math.min(MULTICLASS_SPELL_SLOTS.length, spellcasterLevel(casters));
  return level > 0 ? [...MULTICLASS_SPELL_SLOTS[level - 1]] : [];
}

/** True if the scores meet the primary ability prerequisite of a class */
export function meetsPrimaryAbilities(data: ClassData, scores: Readonly<Record<Ability, number>>): boolean {
  const { mode, abilities } = data.primaryAbilities;
  const meets = (ability: Ability) => scores[ability] >= MULTICLASS_MINIMUM;
  return mode === 'any' ? abilities.some(meets) : abilities.every(meets);
}

/** Classes of the build that miss the prerequisite (first class included once multiclassing) */
export function unmetPrerequisites(classes: readonly ContentEntry<'class'>[], scores: Readonly<Record<Ability, number>>): ContentEntry<'class'>[] {
  if (classes.length < 2) return [];
  return classes.filter((entry) => !meetsPrimaryAbilities(entry.data, scores));
}

/** Slot id pattern of a class prefix: `class` or `mc.<key>` */
const CLASS_PREFIX = '(?:class|mc\\.[a-z0-9-]+)';
const SUBCLASS_SLOT = new RegExp(`^${CLASS_PREFIX}\\.subclass$`);
const CLASS_SPELL_SLOT = new RegExp(`^${CLASS_PREFIX}\\.(?:cantrips|spellbook|spellbook\\.copied|spells)$`);

/** True for the subclass choice of any class */
export const isSubclassSlotId = (id: string): boolean => SUBCLASS_SLOT.test(id);

/** True for the cantrip, spellbook and prepared spell choices of any class */
export const isClassSpellSlotId = (id: string): boolean => CLASS_SPELL_SLOT.test(id);

/** Prefix (`class`, `mc.<key>`) of a class slot id, or null for other slots */
export function classPrefixOf(id: string): string | null {
  if (id === 'class' || id.startsWith('class.')) return 'class';
  const match = /^mc\.[a-z0-9-]+/.exec(id);
  return match ? match[0] : null;
}
