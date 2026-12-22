/**
 * Form state of the wizards for character options (phase 10.5): classes,
 * subclasses, species, backgrounds and feats.
 *
 * The forms edit what a DM typically changes: core rules values and the
 * rules texts of features, tool proficiencies and starting equipment options
 * ("(A) ... or (B) 50 GP"). Everything else (mechanical grants of features,
 * class counters, option lists, species options) is
 * kept from the template or the stored entry (`kept`), so a variant of an
 * SRD class keeps working in the rules engine. New features are rules text
 * without mechanics.
 *
 * Like drafts.ts, a form is written in one language.
 */
import {
  ABILITIES,
  type Ability,
  type ArmorTraining,
  type EquipmentEntry,
  type EquipmentOption,
  type BackgroundData,
  type ClassData,
  type ClassLevel,
  type CreatureType,
  type FeatData,
  type Feature,
  type Grant,
  type ItemGroup,
  type LanguageData,
  type Size,
  type Skill,
  type SpeciesData,
  type SpeciesOption,
  type SubclassData,
  type ToolProficiencies,
  type WeaponCategory,
} from '../srd/schema';
import { localize, type FeatCategory } from '../srd/content';
import { textIn, wrap } from './drafts';

// ---------------------------------------------------------------------------
// Rules tables (SRD 5.2.1, checked against the class data in tests)
// ---------------------------------------------------------------------------

/** Spell slots of full casters (Wizard) per class level */
export const FULL_CASTER_SLOTS: readonly (readonly number[])[] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** Spell slots of half casters (Paladin, Ranger) per class level */
export const HALF_CASTER_SLOTS: readonly (readonly number[])[] = [
  [2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2],
  [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
];

/** Pact Magic slots (Warlock) per class level: [count, slot level] */
export const PACT_SLOTS: readonly (readonly [number, number])[] = [
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
];

export const proficiencyBonusAt = (level: number): number => Math.ceil(level / 4) + 1;

export const HIT_DICE = [6, 8, 10, 12] as const;
export const SLOT_TABLES = ['none', 'full', 'half', 'pact', 'custom'] as const;
export type SlotTable = (typeof SLOT_TABLES)[number];

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

export interface FeatureForm {
  /** Stable key; empty for new features until saved */
  key: string;
  /** Levels the feature is gained or improved at; the first is the feature's level */
  levels: number[];
  name: string;
  text: string;
  /** Mechanics of template or stored features, kept unchanged */
  grants?: readonly Grant[];
  /** Species traits only: options the player chooses from (plan 20261215_plan_homebrew_mechanics_and_reserve.md, D) */
  choice?: TraitChoiceForm;
}

/** Options of a species trait; `rest`: the player may change the option after a Long Rest */
export interface TraitChoiceForm {
  options: SpeciesOptionForm[];
  rest: boolean;
}

export interface SpeciesOptionForm {
  /** Stable key; empty for new options until saved */
  key: string;
  name: string;
  text: string;
  grants: readonly Grant[];
  /** Fields of template options the form doesn't edit (spells, damage type, ...), kept unchanged */
  kept: Omit<SpeciesOption, 'key' | 'name' | 'description' | 'grants'>;
}

export const blankSpeciesOption = (): SpeciesOptionForm => ({ key: '', name: '', text: '', grants: [], kept: {} });

/** A trait choice needs at least two named options */
export const MIN_TRAIT_OPTIONS = 2;

export const blankFeature = (level = 1): FeatureForm => ({ key: '', levels: [level], name: '', text: '' });

/** A slug for a feature name in any language: "Wütender Angriff" -> "wutender-angriff" */
export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

/** Features (or options) with keys: stored keys stay, new ones get a unique key from their name */
export function withKeys<T extends { key: string; name: string }>(features: readonly T[]): T[] {
  const used = new Set(features.map((feature) => feature.key).filter(Boolean));
  return features.map((feature, index) => {
    if (feature.key) return feature;
    const base = slugify(feature.name) || `feature-${index + 1}`;
    let key = base;
    for (let n = 2; used.has(key); n += 1) key = `${base}-${n}`;
    used.add(key);
    return { ...feature, key };
  });
}

const featureFromData = (feature: Feature, lang: string, levels: number[] = [feature.level]): FeatureForm => ({
  key: feature.key,
  levels,
  name: textIn(feature.name, lang),
  text: textIn(feature.description, lang),
  ...(feature.grants ? { grants: feature.grants } : {}),
});

/** Feature data; blank features (no name and no text) are left out */
function featuresToData(features: readonly FeatureForm[], lang: string): Feature[] {
  return withKeys(features.filter((feature) => feature.name.trim() || feature.text.trim())).map((feature) => ({
    key: feature.key,
    level: Math.min(...feature.levels),
    name: wrap(feature.name, lang),
    description: wrap(feature.text, lang),
    ...(feature.grants ? { grants: feature.grants } : {}),
  }));
}

/** A feature needs a name; without a text the sheet shows its name and effect */
export const incompleteFeature = (features: readonly FeatureForm[]): boolean =>
  features.some((feature) => !feature.name.trim() && (feature.text.trim() !== '' || (feature.grants?.length ?? 0) > 0));

// ---------------------------------------------------------------------------
// Tools and starting equipment (classes and backgrounds)
// ---------------------------------------------------------------------------

/** Options a character chooses between; the letters follow the order */
export const MAX_EQUIPMENT_OPTIONS = 4;
export const MAX_EQUIPMENT_LINES = 20;
export const MAX_FIXED_TOOLS = 10;
export const MAX_TOOL_CHOICES = 3;

export interface ToolsForm {
  fixed: string[];
  choices: { count: number; groups: ItemGroup[] }[];
}

export interface EquipmentOptionForm {
  key: string;
  items: EquipmentEntry[];
  /** Coins in copper pieces */
  coins: number;
}

export const blankTools = (): ToolsForm => ({ fixed: [], choices: [] });

export const toolsFromData = (tools: ToolProficiencies): ToolsForm => ({
  fixed: [...tools.fixed],
  choices: tools.choices.map((choice) => ({ count: choice.count, groups: [...choice.groups] })),
});

export const toolsToData = (form: ToolsForm): ToolProficiencies => ({
  fixed: [...new Set(form.fixed)],
  choices: form.choices.map((choice) => ({ count: choice.count, groups: [...choice.groups] })),
});

export const goldOption = (gold: number): EquipmentOptionForm[] => [{ key: 'a', items: [], coins: Math.round(gold * 100) }];

export const equipmentFromData = (options: readonly EquipmentOption[]): EquipmentOptionForm[] =>
  options.map((option) => ({ key: option.key, items: [...option.items], coins: option.coins }));

/** The letter of the option at `index` ("a", "b", ...) */
export const optionKey = (index: number): string => String.fromCharCode(97 + index);

/**
 * Options keep their letters by position, so choices of existing characters
 * stay on the same option; a group line only reuses the tool choice while
 * there is one.
 */
export function equipmentToData(form: readonly EquipmentOptionForm[], tools: ToolsForm): EquipmentOption[] {
  return form.map((option, index) => ({
    key: optionKey(index),
    coins: Math.max(0, Math.round(option.coins)),
    items: option.items.map((entry) => {
      if ('item' in entry) return entry;
      const { matchesToolChoice, ...rest } = entry;
      return matchesToolChoice && tools.choices.length > 0 ? { ...rest, matchesToolChoice: true } : rest;
    }),
  }));
}

export type GearProblem = 'noOption' | 'emptyLine' | 'emptyChoice';

/** First problem of tools and equipment, or null */
export function gearProblem(tools: ToolsForm, equipment: readonly EquipmentOptionForm[]): GearProblem | null {
  if (tools.choices.some((choice) => choice.groups.length === 0)) return 'emptyChoice';
  if (equipment.length === 0) return 'noOption';
  for (const option of equipment) {
    for (const entry of option.items) {
      if ('item' in entry ? !entry.item : entry.groups.length === 0) return 'emptyLine';
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

export interface ClassForm {
  hitDie: number;
  primaryMode: 'all' | 'any';
  primaryAbilities: Ability[];
  savingThrows: Ability[];
  skillCount: number;
  skillFrom: Skill[];
  weaponCategories: WeaponCategory[];
  armor: ArmorTraining[];
  /** Traits for characters who take the class as a further class (phase 14) */
  multiclassArmor: ArmorTraining[];
  multiclassWeapons: WeaponCategory[];
  casting: 'none' | 'prepared' | 'pact';
  castingAbility: Ability;
  slotTable: SlotTable;
  /** Cantrips and prepared spells per class level (index 0 = level 1) */
  cantrips: (number | null)[];
  preparedSpells: (number | null)[];
  subclassLevel: number;
  subclassFeatureLevels: number[];
  features: FeatureForm[];
  tools: ToolsForm;
  equipment: EquipmentOptionForm[];
  kept: Pick<ClassData, 'counters' | 'optionLists' | 'levelUpSwaps' | 'restSwaps'> & {
    weaponsMartialWithAnyProperty?: ClassData['weapons']['martialWithAnyProperty'];
    focus?: NonNullable<ClassData['spellcasting']>['focus'];
    standardArray?: ClassData['standardArray'];
    /** Counters and custom spell slots per level */
    levels: readonly ClassLevel[];
    /** Multiclass tools and skills, which the form doesn't edit */
    multiclassTools?: NonNullable<ClassData['multiclass']>['tools'];
    multiclassSkills?: NonNullable<ClassData['multiclass']>['skills'];
    /** Spellcasting progression of a custom slot table */
    progression?: NonNullable<ClassData['spellcasting']>['progression'];
    /** Spellbook of the class, which the form doesn't edit */
    spellbook?: NonNullable<ClassData['spellcasting']>['spellbook'];
  };
}

const twenty = <T,>(value: (level: number) => T): T[] => Array.from({ length: 20 }, (_, index) => value(index + 1));

export function blankClass(): ClassForm {
  return {
    hitDie: 8,
    primaryMode: 'any',
    primaryAbilities: ['str'],
    savingThrows: ['str', 'con'],
    skillCount: 2,
    skillFrom: ['athletics', 'intimidation', 'perception', 'survival'],
    weaponCategories: ['simple'],
    armor: ['light'],
    multiclassArmor: [],
    multiclassWeapons: [],
    casting: 'none',
    castingAbility: 'int',
    slotTable: 'none',
    cantrips: twenty(() => null),
    preparedSpells: twenty(() => null),
    subclassLevel: 3,
    subclassFeatureLevels: [3, 6, 10, 14],
    features: [blankFeature(1)],
    tools: blankTools(),
    equipment: goldOption(100),
    kept: { counters: [], levels: [] },
  };
}

function slotTableOf(levels: readonly ClassLevel[]): SlotTable {
  const slots = JSON.stringify(levels.map((level) => level.spellSlots ?? null));
  if (levels.some((level) => level.pactSlots)) {
    const pact = JSON.stringify(levels.map((level) => (level.pactSlots ? [level.pactSlots.count, level.pactSlots.level] : null)));
    return pact === JSON.stringify(PACT_SLOTS) ? 'pact' : 'custom';
  }
  if (levels.every((level) => !level.spellSlots)) return 'none';
  if (slots === JSON.stringify(FULL_CASTER_SLOTS)) return 'full';
  if (slots === JSON.stringify(HALF_CASTER_SLOTS)) return 'half';
  return 'custom';
}

export function classFromData(data: ClassData, lang: string): ClassForm {
  const levelsOf = (key: string) => data.levels.filter((level) => level.features.includes(key)).map((level) => level.level);
  const byLevel = (level: number) => data.levels.find((entry) => entry.level === level);
  return {
    hitDie: data.hitDie,
    primaryMode: data.primaryAbilities.mode,
    primaryAbilities: [...data.primaryAbilities.abilities],
    savingThrows: [...data.savingThrows],
    skillCount: data.skills.count,
    skillFrom: [...data.skills.from],
    weaponCategories: [...data.weapons.categories],
    armor: [...data.armor],
    multiclassArmor: [...(data.multiclass?.armor ?? [])],
    multiclassWeapons: [...(data.multiclass?.weapons ?? [])],
    casting: data.spellcasting?.kind ?? 'none',
    castingAbility: data.spellcasting?.ability ?? 'int',
    slotTable: slotTableOf(data.levels),
    cantrips: twenty((level) => byLevel(level)?.cantrips ?? null),
    preparedSpells: twenty((level) => byLevel(level)?.preparedSpells ?? null),
    subclassLevel: data.subclassLevel,
    subclassFeatureLevels: [...data.subclassFeatureLevels],
    features: data.features.map((feature) => {
      const levels = levelsOf(feature.key);
      return featureFromData(feature, lang, levels.length > 0 ? levels : [feature.level]);
    }),
    tools: toolsFromData(data.tools),
    equipment: equipmentFromData(data.startingEquipment),
    kept: {
      counters: data.counters,
      ...(data.optionLists ? { optionLists: data.optionLists } : {}),
      ...(data.levelUpSwaps ? { levelUpSwaps: data.levelUpSwaps } : {}),
      ...(data.restSwaps ? { restSwaps: data.restSwaps } : {}),
      ...(data.weapons.martialWithAnyProperty ? { weaponsMartialWithAnyProperty: data.weapons.martialWithAnyProperty } : {}),
      ...(data.spellcasting?.focus ? { focus: data.spellcasting.focus } : {}),
      standardArray: data.standardArray,
      levels: data.levels,
      ...(data.multiclass ? { multiclassTools: data.multiclass.tools } : {}),
      ...(data.multiclass?.skills ? { multiclassSkills: data.multiclass.skills } : {}),
      ...(data.spellcasting?.progression ? { progression: data.spellcasting.progression } : {}),
      ...(data.spellcasting?.spellbook ? { spellbook: data.spellcasting.spellbook } : {}),
    },
  };
}

/** How the class counts for multiclass spell slots: from the slot table, or kept for a custom table */
function progressionOf(form: ClassForm): NonNullable<ClassData['spellcasting']>['progression'] | undefined {
  if (form.casting !== 'prepared') return undefined;
  if (form.slotTable === 'full' || form.slotTable === 'half') return form.slotTable;
  return form.kept.progression;
}

/** Standard array: 15 to the primary abilities, then Constitution, Dexterity and the rest */
function suggestedArray(primary: readonly Ability[]): ClassData['standardArray'] {
  const order = [...new Set<Ability>([...primary, 'con', 'dex', 'wis', 'str', 'cha', 'int', ...ABILITIES])];
  return Object.fromEntries(order.map((ability, index) => [ability, STANDARD_ARRAY[index]])) as ClassData['standardArray'];
}

export function classToData(form: ClassForm, lang: string): ClassData {
  const features = featuresToData(form.features, lang);
  const keyed = withKeys(form.features.filter((feature) => feature.name.trim() || feature.text.trim()));
  const casting = form.casting !== 'none';
  const keptLevel = (level: number) => form.kept.levels.find((entry) => entry.level === level);
  const levels: ClassLevel[] = twenty((level) => {
    const kept = keptLevel(level);
    const entry: { -readonly [K in keyof ClassLevel]: ClassLevel[K] } = {
      level,
      proficiencyBonus: proficiencyBonusAt(level),
      features: keyed.filter((feature) => feature.levels.includes(level)).map((feature) => feature.key),
    };
    const cantrips = form.cantrips[level - 1];
    const prepared = form.preparedSpells[level - 1];
    if (casting && cantrips !== null) entry.cantrips = cantrips;
    if (casting && prepared !== null) entry.preparedSpells = prepared;
    if (casting && form.slotTable === 'full') entry.spellSlots = [...FULL_CASTER_SLOTS[level - 1]];
    if (casting && form.slotTable === 'half') entry.spellSlots = [...HALF_CASTER_SLOTS[level - 1]];
    if (casting && form.slotTable === 'pact') entry.pactSlots = { count: PACT_SLOTS[level - 1][0], level: PACT_SLOTS[level - 1][1] };
    if (casting && form.slotTable === 'custom') {
      if (kept?.spellSlots) entry.spellSlots = kept.spellSlots;
      if (kept?.pactSlots) entry.pactSlots = kept.pactSlots;
    }
    if (kept?.counters && Object.keys(kept.counters).length > 0) entry.counters = kept.counters;
    return entry;
  });
  // Option lists stay only while their feature exists
  const featureKeys = new Set(features.map((feature) => feature.key));
  const optionLists = form.kept.optionLists?.filter((list) => featureKeys.has(list.feature));
  return {
    hitDie: form.hitDie,
    primaryAbilities: { mode: form.primaryMode, abilities: [...form.primaryAbilities] },
    savingThrows: [...form.savingThrows],
    skills: { count: form.skillCount, from: [...form.skillFrom] },
    weapons: {
      categories: [...form.weaponCategories],
      ...(form.kept.weaponsMartialWithAnyProperty ? { martialWithAnyProperty: form.kept.weaponsMartialWithAnyProperty } : {}),
    },
    armor: [...form.armor],
    tools: toolsToData(form.tools),
    startingEquipment: equipmentToData(form.equipment, form.tools),
    standardArray: form.kept.standardArray ?? suggestedArray(form.primaryAbilities),
    ...(casting
      ? {
          spellcasting: {
            ability: form.castingAbility,
            kind: form.casting as 'prepared' | 'pact',
            ...(form.kept.focus ? { focus: form.kept.focus } : {}),
            ...(progressionOf(form) ? { progression: progressionOf(form)! } : {}),
            ...(form.kept.spellbook && form.casting === 'prepared' ? { spellbook: form.kept.spellbook } : {}),
          },
        }
      : {}),
    multiclass: {
      armor: [...form.multiclassArmor],
      weapons: [...form.multiclassWeapons],
      tools: form.kept.multiclassTools ?? { fixed: [], choices: [] },
      ...(form.kept.multiclassSkills ? { skills: form.kept.multiclassSkills } : {}),
    },
    subclassLevel: form.subclassLevel,
    subclassFeatureLevels: [...form.subclassFeatureLevels],
    counters: form.kept.counters,
    levels,
    features,
    ...(optionLists && optionLists.length > 0 ? { optionLists } : {}),
    // Replacements on a level up stay as the copied class had them
    ...(form.kept.levelUpSwaps && form.kept.levelUpSwaps.length > 0 ? { levelUpSwaps: form.kept.levelUpSwaps } : {}),
    // Replacements after a Long Rest likewise
    ...(form.kept.restSwaps && form.kept.restSwaps.length > 0 ? { restSwaps: form.kept.restSwaps } : {}),
  };
}

/** Parses "3, 6, 10" into ascending, unique levels 1..20; null when invalid */
export function parseLevels(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const levels = parts.map(Number);
  if (!levels.every((level) => Number.isInteger(level) && level >= 1 && level <= 20)) return null;
  return [...new Set(levels)].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Subclasses
// ---------------------------------------------------------------------------

export interface SubclassForm {
  /** Slug of an SRD class or reference of a campaign class */
  classRef: string;
  features: FeatureForm[];
  /** Kept as the copied subclass had them */
  kept?: Pick<SubclassData, 'restSwaps'>;
}

export const blankSubclass = (): SubclassForm => ({ classRef: '', features: [blankFeature(3)] });

export const subclassFromData = (data: SubclassData, lang: string): SubclassForm => ({
  classRef: data.class,
  features: data.features.map((feature) => featureFromData(feature, lang)),
  ...(data.restSwaps ? { kept: { restSwaps: data.restSwaps } } : {}),
});

export const subclassToData = (form: SubclassForm, lang: string): SubclassData => ({
  class: form.classRef,
  features: featuresToData(form.features, lang),
  // Replacements after a Long Rest stay as the copied subclass had them
  ...(form.kept?.restSwaps && form.kept.restSwaps.length > 0 ? { restSwaps: form.kept.restSwaps } : {}),
});

// ---------------------------------------------------------------------------
// Species
// ---------------------------------------------------------------------------

export interface SpeciesForm {
  creatureType: CreatureType;
  sizes: Size[];
  height: string;
  speed: number;
  darkvision: number | null;
  /** The species brings its own ability score increases (a choice in a trait) */
  ownAbilityIncreases: boolean;
  traits: FeatureForm[];
  /** Kept unchanged: casting abilities, and the edition of an SRD 5.1 species, so a variant still names it */
  kept: Pick<SpeciesData, 'spellcastingAbilities' | 'edition'>;
}

export const blankSpecies = (): SpeciesForm => ({
  creatureType: 'humanoid',
  sizes: ['medium'],
  height: '',
  speed: 30,
  darkvision: null,
  ownAbilityIncreases: false,
  traits: [blankFeature(1)],
  kept: {},
});

export const speciesFromData = (data: SpeciesData, lang: string): SpeciesForm => ({
  creatureType: data.creatureType,
  sizes: [...data.sizes],
  height: textIn(data.height, lang),
  speed: data.speed,
  darkvision: data.darkvision ?? null,
  ownAbilityIncreases: data.ownAbilityIncreases === true,
  traits: data.traits.map((trait) => {
    const options = data.options?.[trait.key];
    return {
      ...featureFromData(trait, lang),
      ...(options ? { choice: { options: options.map((option) => speciesOptionFromData(option, lang)), rest: (data.restOptions ?? []).includes(trait.key) } } : {}),
    };
  }),
  kept: { ...(data.spellcastingAbilities ? { spellcastingAbilities: data.spellcastingAbilities } : {}), ...(data.edition ? { edition: data.edition } : {}) },
});

function speciesOptionFromData(option: SpeciesOption, lang: string): SpeciesOptionForm {
  const { key, name, description, grants, ...kept } = option;
  return { key, name: textIn(name, lang), text: description ? textIn(description, lang) : '', grants: grants ?? [], kept };
}

/** Options with a name, with keys; blank options are left out */
function speciesOptionsToData(options: readonly SpeciesOptionForm[], lang: string): SpeciesOption[] {
  return withKeys(options.filter((option) => option.name.trim())).map((option) => ({
    key: option.key,
    name: wrap(option.name, lang),
    ...(option.text.trim() ? { description: wrap(option.text, lang) } : {}),
    ...option.kept,
    ...(option.grants.length > 0 ? { grants: option.grants } : {}),
  }));
}

export function speciesToData(form: SpeciesForm, lang: string): SpeciesData {
  const traits = featuresToData(form.traits, lang);
  // The same filter and keys as featuresToData, so the forms line up with the stored traits
  const forms = withKeys(form.traits.filter((feature) => feature.name.trim() || feature.text.trim()));
  const options: Record<string, SpeciesOption[]> = {};
  const restOptions: string[] = [];
  forms.forEach((trait, index) => {
    const list = trait.choice ? speciesOptionsToData(trait.choice.options, lang) : [];
    if (list.length < MIN_TRAIT_OPTIONS) return;
    options[traits[index].key] = list;
    if (trait.choice?.rest) restOptions.push(traits[index].key);
  });
  return {
    ...(form.kept.edition ? { edition: form.kept.edition } : {}),
    creatureType: form.creatureType,
    sizes: [...form.sizes],
    height: wrap(form.height, lang),
    speed: form.speed,
    ...(form.darkvision !== null ? { darkvision: form.darkvision } : {}),
    traits,
    ...(Object.keys(options).length > 0 ? { options } : {}),
    ...(restOptions.length > 0 ? { restOptions } : {}),
    ...(form.kept.spellcastingAbilities ? { spellcastingAbilities: form.kept.spellcastingAbilities } : {}),
    ...(form.ownAbilityIncreases ? { ownAbilityIncreases: true as const } : {}),
  };
}

// ---------------------------------------------------------------------------
// Backgrounds
// ---------------------------------------------------------------------------

export interface BackgroundForm {
  abilityScores: Ability[];
  /** A fixed feat, or a choice among listed feats and every feat of a category */
  featMode: 'fixed' | 'choice';
  /** Slug of an SRD origin feat or reference of a campaign feat */
  feat: string;
  featVariant: string | null;
  choiceFeats: string[];
  choiceCategory: FeatCategory | null;
  skills: Skill[];
  tools: ToolsForm;
  equipment: EquipmentOptionForm[];
  /** Homebrew mechanics (grant editor) */
  grants: Grant[];
}

export const blankBackground = (): BackgroundForm => ({
  abilityScores: ['str', 'dex', 'con'],
  featMode: 'fixed',
  feat: 'alert',
  featVariant: null,
  choiceFeats: [],
  choiceCategory: null,
  skills: [],
  tools: blankTools(),
  equipment: goldOption(50),
  grants: [],
});

export const backgroundFromData = (data: BackgroundData): BackgroundForm => ({
  abilityScores: [...data.abilityScores],
  featMode: data.featChoice ? 'choice' : 'fixed',
  feat: data.feat?.feat ?? 'alert',
  featVariant: data.feat?.variant ?? null,
  choiceFeats: [...(data.featChoice?.feats ?? [])],
  choiceCategory: data.featChoice?.category ?? null,
  skills: [...data.skills],
  tools: toolsFromData(data.tools),
  equipment: equipmentFromData(data.startingEquipment),
  grants: [...(data.grants ?? [])],
});

export const backgroundToData = (form: BackgroundForm): BackgroundData => ({
  abilityScores: [...form.abilityScores],
  ...(form.featMode === 'choice'
    ? { featChoice: { ...(form.choiceFeats.length > 0 ? { feats: [...form.choiceFeats] } : {}), ...(form.choiceCategory ? { category: form.choiceCategory } : {}) } }
    : { feat: { feat: form.feat, ...(form.featVariant ? { variant: form.featVariant } : {}) } }),
  skills: [...form.skills],
  tools: toolsToData(form.tools),
  startingEquipment: equipmentToData(form.equipment, form.tools),
  ...(form.grants.length > 0 ? { grants: [...form.grants] } : {}),
});

// ---------------------------------------------------------------------------
// Feats
// ---------------------------------------------------------------------------

export interface FeatForm {
  category: FeatCategory;
  repeatable: boolean;
  prerequisiteLevel: number | null;
  prerequisiteAbilities: Ability[];
  prerequisiteScore: number | null;
  benefits: FeatureForm[];
  kept: Pick<FeatData, 'variants' | 'grants' | 'levelUpSwaps'> & { prerequisiteFeature?: string };
}

export const blankFeat = (): FeatForm => ({
  category: 'general',
  repeatable: false,
  prerequisiteLevel: 4,
  prerequisiteAbilities: [],
  prerequisiteScore: null,
  benefits: [blankFeature(1)],
  kept: {},
});

export const featFromData = (data: FeatData, category: FeatCategory, lang: string): FeatForm => ({
  category,
  repeatable: data.repeatable,
  prerequisiteLevel: data.prerequisite?.level ?? null,
  prerequisiteAbilities: [...(data.prerequisite?.abilities ?? [])],
  prerequisiteScore: data.prerequisite?.minimumScore ?? null,
  benefits: data.benefits.map((benefit) => featureFromData(benefit, lang)),
  kept: {
    ...(data.variants ? { variants: data.variants } : {}),
    ...(data.grants ? { grants: data.grants } : {}),
    ...(data.levelUpSwaps ? { levelUpSwaps: data.levelUpSwaps } : {}),
    ...(data.prerequisite?.feature ? { prerequisiteFeature: data.prerequisite.feature } : {}),
  },
});

export function featToData(form: FeatForm, lang: string): FeatData {
  const abilities = form.prerequisiteScore !== null && form.prerequisiteAbilities.length > 0;
  const prerequisite = {
    ...(form.prerequisiteLevel !== null ? { level: form.prerequisiteLevel } : {}),
    ...(abilities ? { abilities: [...form.prerequisiteAbilities], minimumScore: form.prerequisiteScore as number } : {}),
    ...(form.kept.prerequisiteFeature ? { feature: form.kept.prerequisiteFeature } : {}),
  };
  return {
    category: form.category,
    repeatable: form.repeatable,
    ...(Object.keys(prerequisite).length > 0 ? { prerequisite } : {}),
    ...(form.kept.variants ? { variants: form.kept.variants } : {}),
    benefits: featuresToData(form.benefits, lang),
    ...(form.kept.grants ? { grants: form.kept.grants } : {}),
    ...(form.kept.levelUpSwaps ? { levelUpSwaps: form.kept.levelUpSwaps } : {}),
  };
}

// ---------------------------------------------------------------------------
// Languages (plan 20261215_plan_homebrew_mechanics_and_reserve.md, phase M7)
// ---------------------------------------------------------------------------

/** Most dialects a language lists */
export const MAX_DIALECTS = 12;

export interface LanguageForm {
  rarity: LanguageData['rarity'];
  /** Dialects in the form's language, one per entry */
  dialects: string[];
  /** How it is written; empty: no script given */
  script: string;
  /** Data the form doesn't edit (the 1d12 range of SRD templates, texts in other languages) */
  kept: Pick<LanguageData, 'roll' | 'dialects' | 'script'>;
}

export const blankLanguage = (): LanguageForm => ({ rarity: 'standard', dialects: [], script: '', kept: {} });

export const languageFromData = (data: LanguageData, lang: string): LanguageForm => ({
  rarity: data.rarity,
  dialects: (data.dialects ?? []).map((dialect) => localize(dialect, lang, ['en'])),
  script: data.script ? localize(data.script, lang, ['en']) : '',
  kept: { ...(data.roll ? { roll: data.roll } : {}), ...(data.dialects ? { dialects: data.dialects } : {}), ...(data.script ? { script: data.script } : {}) },
});

export function languageToData(form: LanguageForm, lang: string): LanguageData {
  // Dialects keep their other languages by position, as long as the list keeps its order
  const dialects = form.dialects
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
    .slice(0, MAX_DIALECTS)
    .map((name, index) => ({ ...(form.kept.dialects?.[index] ?? {}), [lang]: name }));
  const script = form.script.trim();
  return {
    rarity: form.rarity,
    ...(form.kept.roll ? { roll: form.kept.roll } : {}),
    ...(dialects.length > 0 ? { dialects } : {}),
    ...(script ? { script: { ...(form.kept.script ?? {}), [lang]: script } } : {}),
  };
}
