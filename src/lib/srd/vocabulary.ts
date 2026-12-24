/**
 * Words the rules data, the rules engine and later modules share as the same
 * keys. Apart from the shapes and parsers of the rules data (schema.ts, which
 * passes them on), so code that only needs a word list doesn't load those
 * (plan documentation/20261223_audit_2a_fixplan.md, S8).
 */
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const SKILLS = [
  'acrobatics',
  'animal-handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight-of-hand',
  'stealth',
  'survival',
] as const;
export type Skill = (typeof SKILLS)[number];

/** Ability each skill uses */
export const SKILL_ABILITY: Record<Skill, Ability> = {
  acrobatics: 'dex',
  'animal-handling': 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  'sleight-of-hand': 'dex',
  stealth: 'dex',
  survival: 'wis',
};

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const;
export type Size = (typeof SIZES)[number];

export const ARMOR_TRAINING = ['light', 'medium', 'heavy', 'shield'] as const;
export type ArmorTraining = (typeof ARMOR_TRAINING)[number];

export const WEAPON_CATEGORIES = ['simple', 'martial'] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

export const WEAPON_PROPERTIES = [
  'ammunition',
  'finesse',
  'heavy',
  'light',
  'loading',
  'reach',
  'thrown',
  'two-handed',
  'versatile',
] as const;
export type WeaponProperty = (typeof WEAPON_PROPERTIES)[number];

export const WEAPON_MASTERIES = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'] as const;
export type WeaponMastery = (typeof WEAPON_MASTERIES)[number];

/** Item groups a choice can draw from ("one Musical Instrument of your choice") */
export const ITEM_GROUPS = [
  'artisan-tools',
  'musical-instrument',
  'gaming-set',
  'simple-weapon',
  'martial-weapon',
  'arcane-focus',
  'druidic-focus',
  'holy-symbol',
] as const;
export type ItemGroup = (typeof ITEM_GROUPS)[number];

export const ITEM_RARITIES = ['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact'] as const;
export type ItemRarity = (typeof ITEM_RARITIES)[number];
/** The nine categories of the SRD's Magic Item Categories table */
export const MAGIC_ITEM_KINDS = ['armor', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand', 'weapon', 'wondrous'] as const;
export type MagicItemKind = (typeof MAGIC_ITEM_KINDS)[number];

export const SPELL_SCHOOLS = [
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
] as const;
export type SpellSchool = (typeof SPELL_SCHOOLS)[number];

/** Verbal, Somatic, Material */
export const SPELL_COMPONENTS = ['V', 'S', 'M'] as const;
export type SpellComponent = (typeof SPELL_COMPONENTS)[number];

/**
 * The conditions of SRD 5.2.1 ("Rules Glossary"), shared by stat blocks,
 * character sheets and later modules (combat, dice) as the same keys.
 * Exhaustion counts as a condition, as in the condition immunities of the
 * stat blocks.
 */
export const CONDITIONS = [
  'blinded',
  'charmed',
  'deafened',
  'exhaustion',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
] as const;
export type Condition = (typeof CONDITIONS)[number];
/** Conditions a consumable can end (`use.consume.cures`) */
export type CurableCondition = Exclude<Condition, 'exhaustion'>;
export const CURABLE_CONDITIONS = /* @__PURE__ */ CONDITIONS.filter((condition): condition is CurableCondition => condition !== 'exhaustion');

export const CREATURE_TYPES = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const;
export type CreatureType = (typeof CREATURE_TYPES)[number];

export const ALIGNMENTS = [
  'lawful-good',
  'neutral-good',
  'chaotic-good',
  'lawful-neutral',
  'neutral',
  'chaotic-neutral',
  'lawful-evil',
  'neutral-evil',
  'chaotic-evil',
  'unaligned',
  // SRD 5.1 NPCs ("Any Alignment", "Any Non-Good Alignment", S6)
  'any',
  'any-non-good',
] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

/** Movement modes of a stat block besides walking */
export const SPEED_MODES = ['burrow', 'climb', 'fly', 'swim'] as const;
export type SpeedMode = (typeof SPEED_MODES)[number];

/** Stat block lines between the ability table and the challenge rating, in print order */
export const MONSTER_DETAILS = ['skills', 'resistances', 'vulnerabilities', 'immunities', 'gear', 'senses', 'languages'] as const;
export type MonsterDetail = (typeof MONSTER_DETAILS)[number];

/** Sections of a stat block, in print order */
export const MONSTER_SECTIONS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;
export type MonsterSection = (typeof MONSTER_SECTIONS)[number];
