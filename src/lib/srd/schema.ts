/**
 * Mechanics stored in the `data` column of rules content.
 *
 * SRD rows and campaign content (homebrew) share these shapes, so the
 * character wizard and the rules engine read both the same way. Text inside
 * `data` (feature names, descriptions, option names) is localized text, like
 * the `name` and `description` columns.
 *
 * Units are stored in the source units of the SRD and converted for display:
 * distances in feet, weights in pounds, prices in copper pieces.
 *
 * Content references inside `data` are slugs of the same ruleset for SRD rows
 * (e.g. `feat: 'alert'`). Campaign content uses full references
 * (`srd:feat:alert`, `campaign:<id>@<revision>`); see content.ts.
 *
 * `validateContentData` returns a list of problems instead of throwing, so the
 * import check can report every problem at once.
 */
import {
  CONTENT_KINDS,
  FEAT_CATEGORIES,
  isSlug,
  parseContentRef,
  parseLocalizedText,
  type ContentKind,
  type FeatCategory,
  type LocalizedText,
} from './content.ts';
import { ACT_ACTIONS, ACT_TARGETED, type ActAction } from '../play/standardActions.ts';
import { hasOnly, isObject } from '../validate.ts';

// ---------------------------------------------------------------------------
// Shared vocabularies
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/** A named rules text: class feature, species trait, feat benefit */
export interface Feature {
  /** Stable key within its parent, used by character builds */
  key: string;
  /** Character or class level the feature is gained at (1 for species traits) */
  level: number;
  name: LocalizedText;
  description: LocalizedText;
  /** Mechanics the rules engine applies; the description stays the rules text */
  grants?: readonly Grant[];
}

/**
 * What a player picks in a `choice` grant:
 * - `skill`: skill proficiencies (from `from`, or any skill)
 * - `expertise`: skills the character is proficient in (from `from`, or any)
 * - `skill-or-tool`: skills or tools (Skilled)
 * - `language`: languages (from `from`, or any)
 * - `feat`: a feat of `featCategory`
 * - `weapon-mastery`: kinds of weapons (item slugs)
 * - `option`: one of `options`, each with its own grants
 * - `ability`: an ability from `from`
 * - `cantrip` / `spell`: spells of `spellList` (and `spellLevel`), or of the
 *   spell list named by the feat variant (`spellListFromVariant`)
 * - `ability-increase`: `count` points to spend on abilities from `from` (or
 *   any), at most `perAbility` on one ability, never above `maximum`
 *   (Ability Score Improvement: 2 points, 2 per ability, maximum 20)
 */
export const CHOICE_KINDS = [
  'skill',
  'expertise',
  'skill-or-tool',
  'language',
  'feat',
  'weapon-mastery',
  'option',
  'ability',
  'cantrip',
  'spell',
  'ability-increase',
] as const;
export type ChoiceKind = (typeof CHOICE_KINDS)[number];

export interface GrantOption {
  key: string;
  name: LocalizedText;
  grants: readonly Grant[];
}

/**
 * A number a grant gives (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * A2): fixed, the Proficiency Bonus, a multiple of the character level or an
 * ability modifier (at least `minimum`, default 1)
 */
export type Amount = number | 'proficiency' | { perLevel: number } | { ability: Ability; minimum?: number };

/** Character levels a grant applies at (A1); both ends included */
export interface LevelScope {
  from?: number;
  to?: number;
}

/** Senses with a range in feet (Darkvision also has the species field) */
export const SENSES = ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const;
export type Sense = (typeof SENSES)[number];

/** What a `roll-mode` grant changes: all ability checks, checks of skills, saves (of abilities or against conditions), attack rolls, Initiative */
export const ROLL_TARGETS = ['check', 'skill', 'save', 'attack', 'initiative'] as const;
export type RollTarget = (typeof ROLL_TARGETS)[number];
export const ROLL_MODE_KINDS = ['advantage', 'disadvantage'] as const;
export type RollModeKind = (typeof ROLL_MODE_KINDS)[number];

/** Rests that give temporary hit points: `long` after a Long Rest, `short` after any rest */
export const TEMP_HP_RESTS = ['short', 'long'] as const;
/** Rolls a re-roll grant covers (plan M9) */
export const REROLL_ROLLS = ['attack', 'check', 'save', 'damage'] as const;
export type RerollRoll = (typeof REROLL_ROLLS)[number];
/** Whose roll: the character's own, or one made against it (an attack on it) */
export const REROLL_WHOSE = ['own', 'against'] as const;
/** Which result stands: the new one, the better one, or the roller's choice */
export const REROLL_KEEPS = ['new', 'better', 'choose'] as const;

/** What an action of a feature costs in a turn */
export const GRANT_ACTION_COSTS = ['action', 'bonus', 'reaction'] as const;
/**
 * What an action of a feature does: something for the user alone (`self`) or
 * for a creature the user picks (`target`), healing of the user or of a
 * creature, healing out of a pool (the uses are its points), damage without a
 * roll, a saving throw of the targets, an attack roll, or standard actions
 * taken at this cost (`acts`)
 */
export const GRANT_ACTION_KINDS = ['self', 'target', 'heal-self', 'heal', 'heal-pool', 'damage', 'save', 'attack', 'acts'] as const;
export type GrantActionKind = (typeof GRANT_ACTION_KINDS)[number];
/** Standard actions a feature may offer; Help picks a creature of its own */
export const GRANT_ACTS = /* @__PURE__ */ ACT_ACTIONS.filter((action) => !ACT_TARGETED.includes(action));
/** Kinds that roll dice or give a number */
export const GRANT_ACTION_ROLLS: readonly GrantActionKind[] = ['heal-self', 'heal', 'damage', 'save', 'attack'];

/**
 * An action a feature, trait or feat gives (plan 20261222_plan_assistant_gaps.md,
 * section 4): used from the sheet and in the fight whatever it comes from.
 * It spends `spend` (default 1) of a `uses` grant of the same list (`use`,
 * its key) or of a class counter (`counter`), or nothing. The number is
 * `dice` (more from the levels in `higher` on) plus `bonus`, whose ability
 * modifiers count as they are unless `minimum` is set.
 */
export interface ActionGrant {
  type: 'action';
  name: LocalizedText;
  cost: (typeof GRANT_ACTION_COSTS)[number];
  does: GrantActionKind;
  use?: string;
  counter?: string;
  spend?: number;
  dice?: string;
  higher?: readonly { level: number; dice: string }[];
  bonus?: Amount;
  damageType?: DamageType;
  /** The targets save with `ability` against 8 + Proficiency Bonus + the modifier of `dc` */
  save?: { ability: Ability; dc: Ability; half: boolean };
  /** Condition on a failed save */
  condition?: ActionCondition;
  /** Attack roll: Proficiency Bonus + the ability's modifier */
  attack?: { ability: Ability; ranged?: boolean };
  acts?: readonly ActAction[];
}
/** Exhaustion has levels, so no action gives it as a condition */
export type ActionCondition = Exclude<Condition, 'exhaustion'>;
export const ACTION_CONDITIONS = /* @__PURE__ */ CONDITIONS.filter((condition): condition is ActionCondition => condition !== 'exhaustion');

/**
 * Grants without a choice; `at` limits them to character levels (homebrew
 * feats that give something from a level on, SRD uses that change with the level).
 */
type FixedGrant = (
  | {
      type: 'proficiency';
      skills?: readonly Skill[];
      tools?: readonly string[];
      armor?: readonly ArmorTraining[];
      weapons?: readonly WeaponCategory[];
      languages?: readonly string[];
    }
  /** Base AC 10 + Dex + the listed abilities while not wearing armor */
  | { type: 'unarmored-defense'; abilities: readonly Ability[]; allowShield: boolean }
  /**
   * Extra hit points: `perLevel` per character level (Dwarven Toughness),
   * or an `amount` (homebrew); exactly one of the two
   */
  | { type: 'hit-points'; perLevel?: number; amount?: Amount }
  /** Add the Proficiency Bonus to Initiative (Alert) */
  | { type: 'initiative-proficiency' }
  | { type: 'resistance'; damageTypes: readonly DamageType[] }
  /** Flat AC bonus; `requiresArmor`: only while wearing armor (Defense) */
  | { type: 'armor-class'; bonus: number; requiresArmor: boolean }
  /** Speed bonus from a class counter while wearing neither armor nor a Shield */
  | { type: 'unarmored-speed'; counter: string }
  /**
   * Speed bonus and movement modes equal to the Speed (Fast Movement, Roving,
   * Second-Story Work); `noHeavyArmor`: only while not wearing Heavy armor
   */
  | { type: 'speed'; bonus: number; equalModes: readonly SpeedMode[]; noHeavyArmor: boolean }
  /** Bonus to checks with these skills equal to an ability modifier (Thaumaturge) */
  | { type: 'skill-bonus'; skills: readonly Skill[]; ability: Ability; minimum: number }
  /** Half the Proficiency Bonus on ability checks without proficiency */
  | { type: 'jack-of-all-trades' }
  /**
   * Spells that are always prepared from a class level on (subclass spell
   * lists, Druidic, Favored Enemy); `free`: casts without a spell slot per
   * Long Rest
   */
  | { type: 'prepared-spells'; spells: readonly FeatureSpell[] }
  /**
   * Spells a feature lets the character cast without preparing them (Wild
   * Companion, Dragon Companion, a species cantrip), with spell slots or the
   * free casts
   */
  | { type: 'cast-spells'; spells: readonly FeatureSpell[] }
  /** A counter of uses the entry's features spend, regained on rests like class counters */
  | { type: 'uses'; key: string; name: LocalizedText; amount: Amount; recharge: CounterRecharge }
  /** Advantage or Disadvantage on rolls; `skills` for skill checks, `abilities` or `against` (conditions) for saves */
  | {
      type: 'roll-mode';
      mode: RollModeKind;
      on: RollTarget;
      skills?: readonly Skill[];
      abilities?: readonly Ability[];
      against?: readonly Condition[];
    }
  | { type: 'save-proficiency'; abilities: readonly Ability[] }
  | { type: 'sense'; sense: Sense; range: number }
  /**
   * Temporary hit points the character gains after a rest (`rest`) or by
   * spending one use of a `uses` grant of the same list (`use`, its key);
   * exactly one of the two
   */
  | { type: 'temp-hit-points'; amount: Amount; rest?: (typeof TEMP_HP_RESTS)[number]; use?: string }
  /** A drawback that has no mechanic of its own, shown as a marked line on the sheet */
  | { type: 'drawback'; text: LocalizedText }
  /** A save DC of the entry's features: 8 + Proficiency Bonus + the ability's modifier, shown under its name */
  | { type: 'save-dc'; name: LocalizedText; ability: Ability }
  /** Extra damage the character may add (a smite, a sneak strike): dice, type, when it applies, once per turn or not */
  | { type: 'extra-damage'; name: LocalizedText; dice: string; damageType: DamageType; when?: LocalizedText; oncePerTurn?: boolean }
  /**
   * Coins, items or experience points the character receives (plan
   * 20261215_plan_homebrew_mechanics_and_reserve.md, A4, phase M6): once at
   * the first level of `at` (default level 1), or with `each` at every level
   * of it. Never applied by the engine: the owner's browser books what is
   * owed (`owedGifts`) and a DM browser confirms it against the build.
   */
  | { type: 'gift'; key: string; name: LocalizedText; each?: boolean; coins?: Readonly<Record<string, number>>; items?: readonly { ref: string; quantity: number }[]; xp?: number }
  /** Extra spell slots of a level, regained on a Long Rest like the class slots */
  | { type: 'spell-slots'; level: number; count: number }
  /**
   * Re-rolls of a homebrew feature (plan M9): by spending one use of a
   * `uses` grant of the same list (`use`, its key), the character re-rolls
   * one of its own rolls, or makes a creature re-roll an attack against it
   */
  | { type: 'reroll'; name: LocalizedText; rolls: readonly RerollRoll[]; whose: (typeof REROLL_WHOSE)[number]; use: string; keep: (typeof REROLL_KEEPS)[number] }
  /**
   * Fixed ability score increases (plan 20261222_plan_assistant_reading_and_book_content.md):
   * points per ability, never above `maximum` (default 20). On a species they
   * replace the increases of the background (`startingIncreases` in abilities.ts).
   */
  | { type: 'ability-bonus'; abilities: Readonly<Partial<Record<Ability, number>>>; maximum?: number }
  | ActionGrant
) & { at?: LevelScope };

/**
 * Mechanical building blocks of features, traits and feats. Fixed grants
 * apply directly; `choice` grants become choices the player makes in the
 * character wizard.
 */
export type Grant = FixedGrant | ChoiceGrant;

/** A choice the player makes in the character wizard */
export interface ChoiceGrant {
  type: 'choice';
  key: string;
  choose: ChoiceKind;
  count: number;
  /** Count comes from a class counter (Weapon Mastery column) */
  countFromCounter?: string;
  from?: readonly string[];
  featCategory?: FeatCategory;
  spellList?: string;
  spellListFromVariant?: boolean;
  spellLevel?: number;
  /** Spell choices: the picked spells are always prepared and cast this often per Long Rest without a spell slot (Magic Initiate) */
  freeCasts?: number;
  /** The rest that gives `freeCasts` back; a Long Rest when missing */
  recharge?: RestKind;
  /** weapon-mastery: only melee weapons, only proficient weapons */
  weaponRange?: 'melee' | 'ranged';
  proficientOnly?: boolean;
  options?: readonly GrantOption[];
  /** ability-increase: points one ability may receive and the score limit */
  perAbility?: number;
  maximum?: number;
}

/**
 * Casts without a spell slot per rest (`recharge`, a Long Rest when missing): a number, the Proficiency Bonus,
 * or the uses of a class counter (Favored Enemy, Wild Shape)
 */
export type FreeCasts = number | 'proficiency' | { counter: string };

/** A spell from a feature, trait or species option, from a level on (class level for class features, character level otherwise) */
export interface FeatureSpell {
  level: number;
  spell: string;
  free?: FreeCasts;
  /** The rest that gives `free` back; a counter keeps its own */
  recharge?: RestKind;
  /** A cantrip the character may replace after a Long Rest with another cantrip of this spell list (High Elf) */
  restSwap?: string;
}

/** Choose `count` entries from `from` */
export interface Choice<T extends string> {
  count: number;
  from: readonly T[];
}

/** Tool proficiencies: fixed tools (item slugs) plus choices from groups */
export interface ToolProficiencies {
  fixed: readonly string[];
  choices: readonly { count: number; groups: readonly ItemGroup[] }[];
}

/** One line of starting equipment */
export type EquipmentEntry =
  | { item: string; quantity: number; note?: LocalizedText }
  /** Any item of these groups; `matchesToolChoice` reuses the tool picked as a proficiency */
  | { groups: readonly ItemGroup[]; quantity: number; matchesToolChoice?: boolean };

/** One starting equipment option ("(A) ... or (B) 50 GP") */
export interface EquipmentOption {
  key: string;
  items: readonly EquipmentEntry[];
  /** Coins in copper pieces */
  coins: number;
}

// ---------------------------------------------------------------------------
// Data per kind
// ---------------------------------------------------------------------------

/**
 * How expended uses of a counter come back: `short` all on a Short or Long
 * Rest, `short-one` one on a Short Rest and all on a Long Rest, `long` all
 * on a Long Rest. Counters without `recharge` are values, not uses.
 */
export const COUNTER_RECHARGES = ['short', 'short-one', 'long'] as const;
export type CounterRecharge = (typeof COUNTER_RECHARGES)[number];

export interface ClassCounter {
  key: string;
  name: LocalizedText;
  recharge?: CounterRecharge;
}

export interface ClassLevel {
  level: number;
  proficiencyBonus: number;
  /** Feature keys gained or improved at this level; a feature can appear again later (Ability Score Improvement) */
  features: readonly string[];
  cantrips?: number;
  preparedSpells?: number;
  /** Spell slots per spell level, index 0 = level 1 */
  spellSlots?: readonly number[];
  /** Warlock Pact Magic */
  pactSlots?: { count: number; level: number };
  /** Values of the class counters (dice like `1d6` or numbers) */
  counters?: Readonly<Record<string, number | string>>;
}

/** One option of a class option list (an Eldritch Invocation, a Metamagic option) */
export interface ClassOption {
  key: string;
  name: LocalizedText;
  description: LocalizedText;
  /** Minimum class level and another option of the same list that must be taken first */
  prerequisite?: { level?: number; option?: string; text: LocalizedText };
  /** Resource cost (Sorcery Points for Metamagic) */
  cost?: number;
  /** Can be taken more than once (with different choices) */
  repeatable?: boolean;
  grants?: readonly Grant[];
}

/**
 * Options a class feature lets the player pick from. The number of options
 * comes from the class counter of the same key (Eldritch Invocations) or,
 * without one, `count` each time the feature appears in the class table
 * (Metamagic: two at levels 2, 10 and 17).
 */
export interface ClassOptionList {
  key: string;
  /** Feature that grants the options */
  feature: string;
  count?: number;
  name: LocalizedText;
  description: LocalizedText;
  options: readonly ClassOption[];
}

/**
 * What a class grants when it is not the character's first class (SRD 5.2.1
 * "As a Multiclass Character", phase 14), besides the Hit Point Die and the
 * level 1 features. Saving throws never carry over.
 */
export interface MulticlassTraits {
  armor: readonly ArmorTraining[];
  weapons: readonly WeaponCategory[];
  tools: ToolProficiencies;
  /** Skills to pick; without `from` any skill */
  skills?: { count: number; from?: readonly Skill[] };
}

/** How levels of a class count toward the Multiclass Spellcaster table */
export const SPELLCASTING_PROGRESSIONS = ['full', 'half'] as const;

export interface SpellbookRule {
  initial: number;
  perLevel: number;
}
export type SpellcastingProgression = (typeof SPELLCASTING_PROGRESSIONS)[number];

export interface ClassData {
  hitDie: number;
  /** `all`: every listed ability is primary; `any`: one of them */
  primaryAbilities: { mode: 'all' | 'any'; abilities: readonly Ability[] };
  savingThrows: readonly Ability[];
  skills: Choice<Skill>;
  weapons: { categories: readonly WeaponCategory[]; martialWithAnyProperty?: readonly WeaponProperty[] };
  armor: readonly ArmorTraining[];
  tools: ToolProficiencies;
  startingEquipment: readonly EquipmentOption[];
  /** Suggested standard array assignment */
  standardArray: Readonly<Record<Ability, number>>;
  spellcasting?: {
    ability: Ability;
    kind: 'prepared' | 'pact';
    focus?: ItemGroup;
    progression?: SpellcastingProgression;
    /**
     * Prepared spells come from a spellbook (Wizard): `initial` spells at
     * class level 1, `perLevel` more with every further class level
     */
    spellbook?: SpellbookRule;
  };
  /** Missing on older campaign classes: then only the Hit Point Die carries over */
  multiclass?: MulticlassTraits;
  subclassLevel: number;
  /** Class levels that grant subclass features, starting with `subclassLevel` */
  subclassFeatureLevels: readonly number[];
  counters: readonly ClassCounter[];
  levels: readonly ClassLevel[];
  features: readonly Feature[];
  optionLists?: readonly ClassOptionList[];
  /**
   * Picks the character may replace when it gains a level of this class
   * (SRD 5.2.1: "Whenever you gain a ... level, you can replace one ...").
   * One replacement per rule and new level.
   */
  levelUpSwaps?: readonly LevelUpSwapRule[];
  /** Picks the character may replace whenever it finishes a Long Rest (prepared spells, weapon mastery) */
  restSwaps?: readonly RestSwapRule[];
}

/**
 * A choice slot whose picks may be replaced after a Long Rest, relative to
 * the prefix of the class (`spells`, `feature.<feature key>.<grant key>`) or
 * of the subclass features (`feature.<feature key>.<grant key>`). Without
 * `count`, any number of picks may change; otherwise at most `count` per
 * Long Rest (SRD 5.2.1: "replace one spell on your list").
 */
export interface RestSwapRule {
  slot: string;
  count?: number;
  /** The rest after which the picks may change (default `long`; Memorize Spell: `short`) */
  rest?: RestKind;
  /** Class level from which the rule applies (default 1) */
  level?: number;
}

export const REST_KINDS = ['short', 'long'] as const;
export type RestKind = (typeof REST_KINDS)[number];

/**
 * A choice slot whose picks may be replaced on a level up, relative to the
 * prefix of the class (`cantrips`, `spells`, `options.<list key>`,
 * `feature.<feature key>.<grant key>`) or of the feat (`<grant key>`).
 */
export interface LevelUpSwapRule {
  slot: string;
  /** Rules with the same group share one replacement per level (Magic Initiate: "one of the spells") */
  group?: string;
}

/** A choice inside a species trait (Draconic Ancestry, Elven Lineage, ...) */
export interface SpeciesOption {
  key: string;
  name: LocalizedText;
  description?: LocalizedText;
  damageType?: DamageType;
  resistance?: DamageType;
  darkvision?: number;
  speed?: number;
  /** Spells by character level: `{ level: 1, spell: 'dancing-lights' }` */
  spells?: readonly FeatureSpell[];
  /** Homebrew mechanics of the option (plan 20261215_plan_homebrew_mechanics_and_reserve.md, D) */
  grants?: readonly Grant[];
}

export interface SpeciesData {
  /** Set only on SRD 5.1 species (slug `srd51-*`); absent means SRD 5.2.1 or campaign content */
  edition?: SrdEdition;
  creatureType: CreatureType;
  sizes: readonly Size[];
  /** Typical height, display only */
  height: LocalizedText;
  speed: number;
  darkvision?: number;
  traits: readonly Feature[];
  /** Trait key -> options to choose from */
  options?: Readonly<Record<string, readonly SpeciesOption[]>>;
  /** Traits whose option the character may change after a Long Rest (keys of `options`) */
  restOptions?: readonly string[];
  /** Spellcasting ability can be chosen from these for trait spells */
  spellcastingAbilities?: readonly Ability[];
  /**
   * The species brings its own ability score increases, so the background's
   * don't apply. Needed only where the increases are a choice; fixed ones
   * (`ability-bonus`) replace them anyway.
   */
  ownAbilityIncreases?: true;
}

/**
 * A background's feat choice (plan 20261215_plan_homebrew_mechanics_and_reserve.md, C):
 * the listed feats and, with a category, every feat of it
 */
export interface BackgroundFeatChoice {
  feats?: readonly string[];
  category?: FeatCategory;
}

export interface BackgroundData {
  abilityScores: readonly Ability[];
  /** A fixed feat; campaign backgrounds may offer a choice instead (exactly one of the two) */
  feat?: { feat: string; variant?: string };
  featChoice?: BackgroundFeatChoice;
  skills: readonly Skill[];
  tools: ToolProficiencies;
  startingEquipment: readonly EquipmentOption[];
  /** Homebrew mechanics of campaign backgrounds (plan 20261215_plan_homebrew_mechanics_and_reserve.md, M3 open point) */
  grants?: readonly Grant[];
}

export interface FeatData {
  /** Campaign feats only; SRD feats keep their category in the table column */
  category?: FeatCategory;
  repeatable: boolean;
  prerequisite?: { level?: number; abilities?: readonly Ability[]; minimumScore?: number; feature?: string };
  /** Variants of a feat (Magic Initiate: cleric, druid, wizard) */
  variants?: readonly { key: string; name: LocalizedText }[];
  benefits: readonly Feature[];
  grants?: readonly Grant[];
  /** Picks of this feat the character may replace whenever it gains a level (any class) */
  levelUpSwaps?: readonly LevelUpSwapRule[];
}

export interface LanguageData {
  rarity: 'standard' | 'rare';
  /** 1d12 range on the Standard Languages table */
  roll?: readonly [number, number];
  /** Dialects that understand each other (Primordial) */
  dialects?: readonly LocalizedText[];
  /** How it is written (campaign languages, plan M7) */
  script?: LocalizedText;
}

/** Paper doll slots of the inventory tab (src/lib/play/equipment.ts) */
/** A spell an item casts (campaign magic items) */
export interface ItemSpell {
  /** SRD slug or campaign reference */
  spell: string;
  atWill?: boolean;
  /** Charges one cast spends */
  charges?: number;
  level?: number;
}

/** Grades of repair materials: plain mends mundane and common items, fine uncommon and rare ones, masterwork the rest */
export const MATERIAL_GRADES = ['plain', 'fine', 'masterwork'] as const;
export type MaterialGrade = (typeof MATERIAL_GRADES)[number];

export const ITEM_SLOTS = ['head', 'cloak', 'neck', 'chest', 'hands', 'belt', 'ringLeft', 'ringRight', 'wrists', 'mainHand', 'offHand', 'feet'] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];
export const ITEM_USE_CATEGORIES = ['weapon', 'armor', 'clothing', 'focus', 'light', 'consumable', 'container', 'ammunition', 'tool', 'gear'] as const;
export const CONSUME_VERBS = ['eat', 'drink', 'apply', 'throw', 'scatter'] as const;
export type ConsumeVerb = (typeof CONSUME_VERBS)[number];

/**
 * How an item is used on the sheet (src/lib/items/use.ts): SRD items get it
 * from a table, campaign items may set it. Without slots and without
 * `consume` an item is a roleplay item.
 */
export interface ItemUse {
  category?: (typeof ITEM_USE_CATEGORIES)[number];
  /** Slots it can be worn in or held */
  slots?: readonly ItemSlot[];
  /** Used up when eaten, drunk, applied, thrown or scattered; `heal` rolls and heals */
  /**
   * `doses`: one item holds several (dice rolled when the first is used,
   * Restorative Ointment 1d4 + 1); `cures`: conditions a use ends
   */
  consume?: { verb: ConsumeVerb; heal?: string; doses?: string; cures?: CurableCondition[] };
  /** A light source: hours of light, and the item it burns (refilled by dropping it on the slot) */
  light?: { hours: number; fuel?: string };
  /** Fuel for these items (Oil for lamps and lanterns) */
  fuelFor?: readonly string[];
  /** Holds other items, up to this many pounds */
  container?: { capacity: number };
  /** Eating or drinking it feeds: food in pounds, water in gallons (a Ration is a day's food) */
  nourish?: { food?: number; water?: number };
  /** Liquid in pints: a vessel that can be filled (`capacity`) or an item that is a liquid (`contains`) */
  liquid?: { capacity?: number; contains?: number };
  /** Length in feet of one item (Rope); shown instead of a count */
  length?: number;
}

export interface ItemData {
  /** Set only on SRD 5.1 items (slug `srd51-*`); absent means SRD 5.2.1 or campaign content */
  edition?: SrdEdition;
  /** How it is used on the sheet; SRD items use the table in src/lib/items/use.ts */
  use?: ItemUse;
  /** Price in copper pieces */
  cost?: number;
  /** Weight in pounds */
  weight?: number;
  /** Groups the item belongs to (a Lute is a `musical-instrument`) */
  groups?: readonly ItemGroup[];
  weapon?: {
    category: WeaponCategory;
    range: 'melee' | 'ranged';
    damage: { dice: string; type: DamageType };
    properties: readonly WeaponProperty[];
    versatileDice?: string;
    /** Normal and long range in feet */
    distance?: readonly [number, number];
    ammunition?: string;
    mastery: WeaponMastery;
    /** Lance: Two-Handed unless mounted */
    note?: LocalizedText;
  };
  armor?: {
    training: ArmorTraining;
    baseArmorClass: number;
    /** Dex modifier: `full`, `max2`, `none` */
    dexterity: 'full' | 'max2' | 'none';
    strength?: number;
    stealthDisadvantage: boolean;
  };
  tool?: { ability: Ability };
  /**
   * The mundane weapon or armor a magic item is (SRD slug or campaign
   * reference): its `weapon` / `armor` data are copied into the item, and
   * Weapon Mastery chosen for the base counts for the item (plan
   * 20261217_plan_srd_magic_items.md, M2)
   */
  base?: string;
  /**
   * Magic bonus while held or worn (and attuned, when it requires
   * Attunement): `weapon` to attack and damage rolls made with it (a magic
   * weapon without weapon data keeps it for a variant with a base),
   * `armorClass` to Armor Class (`unarmored`: only without armor and
   * Shield, Bracers of Defense), `saves` to saving throws, `spellAttack` and
   * `spellDc` to the wearer's spell attacks and save DC, `unarmoredBase` as
   * base Armor Class without armor (Robe of the Archmagi: 15 + Dexterity)
   */
  bonus?: { weapon?: number; armorClass?: number; unarmored?: boolean; saves?: number; spellAttack?: number; spellDc?: number; unarmoredBase?: number };
  /** Contents of packs */
  contents?: readonly { item: string; quantity: number }[];
  /** Ammunition: amount per purchase and storage item */
  bundle?: { quantity: number; storage?: string };
  /**
   * Item condition house rule (phase L): uses per stage before the item
   * loses a stage (default by category, see durability.ts), indestructible
   * items never wear, and the material that decides the repair tool.
   */
  durability?: { uses?: number; indestructible?: boolean; material?: 'metal' | 'leather' | 'wood' | 'cloth' | 'mechanism' };
  /**
   * Repair material (material rule of the item condition house rule): mends
   * items of `material` up to the rarity of `grade`, `points` uses of
   * durability per piece; a repair uses whole pieces, at least one.
   */
  repairs?: { material: 'metal' | 'leather' | 'wood' | 'cloth' | 'mechanism'; grade: (typeof MATERIAL_GRADES)[number]; points: number };
  /**
   * Spells the item lets its wearer (or carrier, for items without a slot)
   * cast: at will (no slot, no charge) or for charges; `level` is the
   * spell level it casts at (default the spell's own level).
   */
  spells?: readonly ItemSpell[];
  /** Save DC of the spells cast from it (Wand of Fireballs: 15); absent: the user's own (plan 20261217_plan_srd_magic_items.md, M2) */
  spellSaveDc?: number;
  /**
   * Charges, regained on a rest (Staff, Wand); `regain` rolls how many come
   * back ("1d6+1", "1"), all of them without it. SRD items regain theirs
   * "daily at dawn", which the sheet counts at the Long Rest.
   */
  charges?: { max: number; recharge: CounterRecharge; regain?: string };
  /** Magic items: SRD 5.2.1 "Magic Items A–Z" (plan 20261217_plan_srd_magic_items.md) and campaign homebrew */
  magic?: {
    rarity: ItemRarity;
    /** Requires attunement; `attunementNote` names who can attune ("by a Wizard") */
    attunement: boolean;
    attunementNote?: LocalizedText;
    /** Category of the SRD's Magic Item Categories table */
    kind?: MagicItemKind;
    /** Item type as the SRD prints it before the rarity ("Armor (Plate Armor)", "Wondrous Item"), shown before rarity and attunement */
    type?: LocalizedText;
  };
}

/**
 * A spell. Casting time, range and duration stay rules text (localized, as
 * printed); the flags the rules need (ritual, concentration, components)
 * are separate. The description holds the spell text with tables as GFM
 * Markdown.
 */
export interface SpellData {
  /** 0 = cantrip */
  level: number;
  school: SpellSchool;
  /** Spell lists of these classes (SRD class slugs or campaign class references) */
  classes: readonly string[];
  castingTime: LocalizedText;
  ritual: boolean;
  range: LocalizedText;
  components: readonly SpellComponent[];
  /** Material component as printed, when `components` contains M */
  material?: LocalizedText;
  concentration: boolean;
  duration: LocalizedText;
  /**
   * Repair power of a campaign spell (house rule item conditions, plan
   * 20261215_plan_play_streams_and_casting.md, phase R); SRD spells have
   * none (Mending's power is fixed in src/lib/items/care.ts)
   */
  repair?: SpellRepair;
  /**
   * Numbers of a campaign spell's card (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
   * E): preferred over the facts read from the English rules text, so spells
   * written in other languages get numbers too
   */
  facts?: SpellFactsData;
}

/** Dice of stored spell facts: `2d6` (count required) */
export const SPELL_DICE = /^[1-9][0-9]?d(4|6|8|10|12|20)$/;

export interface SpellFactsData {
  attack?: 'melee' | 'ranged';
  /** `half`: half damage on a successful save */
  save?: { ability: Ability; half: boolean };
  /** One or two damage parts */
  damage?: readonly { dice: string; type: DamageType }[];
  /** Healing dice, plus the spellcasting ability modifier */
  heal?: { dice: string; modifier: boolean };
  conditions?: readonly Condition[];
  /** More dice per spell slot level above the spell's level */
  higher?: { dice: string; target: 'damage' | 'healing' };
}

/** How far a spell repairs an item */
export interface SpellRepair {
  /** Stages one cast moves the item up */
  stages: number;
  /** May raise items above the campaign's default stage (always a Dungeon Master's decision) */
  aboveDefault: boolean;
  /** Repairs unusable (broken) items too */
  broken: boolean;
}

/** Most stages one spell may repair */
export const SPELL_REPAIR_STAGES_MAX = 5;

export interface SubclassData {
  /** Slug of the class this subclass belongs to */
  class: string;
  /** Features by class level; their levels match the class's subclass levels */
  features: readonly Feature[];
  /** Picks of subclass features the character may replace after a Long Rest (Circle of the Land) */
  restSwaps?: readonly RestSwapRule[];
}

export interface MonsterEntry {
  name: LocalizedText;
  /** Rules text as printed (Markdown) */
  text: LocalizedText;
}

export interface MonsterSectionData {
  /** Text before the first entry, e.g. the uses of legendary actions */
  intro?: LocalizedText;
  entries: readonly MonsterEntry[];
}

/**
 * A stat block (SRD monsters, and campaign creatures with the same schema).
 * The numbers the rules and the encounter tools need are structured; lines
 * that stay rules text (skills, senses, languages, ...) are kept as printed.
 * Ability modifiers are derived from the scores; saves are stored because
 * they include proficiency.
 */
export interface MonsterDefenses {
  resistances?: readonly DamageType[];
  vulnerabilities?: readonly DamageType[];
  immunities?: readonly DamageType[];
  conditionImmunities?: readonly Condition[];
}

/** Lists of a stat block's languages and gear */
export const MAX_MONSTER_REFS = 40;

/** SRD editions an entry can come from besides 5.2.1 (S6: 5.1 creatures; plan 20261217_plan_srd_magic_items.md, M4: Half-Elf and Half-Orc) */
export const SRD_EDITIONS = ['5.1'] as const;
export type SrdEdition = (typeof SRD_EDITIONS)[number];

export interface MonsterData {
  /** Set only on SRD 5.1 creatures (slug `srd51-*`); absent means SRD 5.2.1 or campaign content */
  edition?: SrdEdition;
  /** One size, or two for "Medium or Small" */
  sizes: readonly Size[];
  creatureType: CreatureType;
  /** Size of the members of a swarm ("Medium Swarm of Tiny Beasts") */
  swarmOf?: Size;
  alignment: Alignment;
  /** The type line as printed, with tags such as "(Devil)" */
  typeLine: LocalizedText;
  armorClass: number;
  initiative: number;
  hitPoints: { average: number; formula: string };
  speed: { walk: number; hover?: boolean } & Partial<Record<SpeedMode, number>>;
  /** The speed line as printed (forms, conditions) */
  speedText: LocalizedText;
  abilities: Record<Ability, { score: number; save: number }>;
  details: Partial<Record<MonsterDetail, LocalizedText>>;
  /**
   * Structured values behind the detail lines (phase F7), for modules that
   * work with the keys (combat, dice). The printed lines in `details` stay
   * what the stat block shows; they may say more ("plus two other
   * languages").
   */
  defenses?: MonsterDefenses;
  /** Languages as SRD slugs or campaign references */
  languages?: readonly string[];
  /** Gear as SRD item slugs or campaign references */
  gear?: readonly string[];
  passivePerception: number;
  /** 0, 0.125, 0.25, 0.5 or 1..30 */
  challengeRating: number;
  xp: number;
  /** XP when fought in its lair */
  xpLair?: number;
  proficiencyBonus: number;
  sections: Partial<Record<MonsterSection, MonsterSectionData>>;
}

/**
 * A campaign commoner is two rows of kind `commoner` with the same lineage
 * (plan section 7.1): the profile the party may learn (`part: 'profile'`,
 * visibility party once revealed, gm before) and the DM part (`part: 'gm'`,
 * always visibility gm) with motives, secrets and an optional stat block.
 * The DM part names its profile, so revealing the profile never reveals
 * anything else.
 */
export interface CommonerProfileData {
  part: 'profile';
  /** Role or title as the party knows it ("Innkeeper of the Gilded Goose") */
  role?: LocalizedText;
  appearance?: LocalizedText;
}

export interface CommonerGmData {
  part: 'gm';
  /** campaign_content id of the profile */
  profile: string;
  motives?: LocalizedText;
  secrets?: LocalizedText;
  /** Combat statistics, the same schema as monsters */
  statBlock?: MonsterData;
  /**
   * Class levels instead of a stat block: the build format of player
   * characters (plan section 7.2). Checked strictly by the payload parser
   * with `parseCharacterBuild`; here only its shape.
   */
  build?: Record<string, unknown>;
}

export type CommonerData = CommonerProfileData | CommonerGmData;

export interface ContentDataByKind {
  class: ClassData;
  subclass: SubclassData;
  species: SpeciesData;
  background: BackgroundData;
  feat: FeatData;
  spell: SpellData;
  item: ItemData;
  language: LanguageData;
  monster: MonsterData;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

type Problems = string[];
type Unknown = Record<string, unknown>;

const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** `1d6`, `2d6`, `d6` (a die without count, e.g. Bardic Inspiration) or a flat `1` */
const DICE = /^([1-9][0-9]?)?d(4|6|8|10|12|20)$|^1$/;

/** Limits of a gift grant: coins per kind, items per line, lines, experience points */
export const GIFT_LIMITS = { coins: 100_000, quantity: 100, lines: 10, xp: 400_000 } as const;
/** Most points a fixed ability bonus gives one ability */
export const ABILITY_BONUS_MAX = 10;
/** `<currency id>:<coin id>`, as in the campaign's currency book */
const COIN_KEY = /^[a-z0-9-]{1,40}:[a-z0-9-]{1,40}$/;

/** Dice of an extra damage grant: `2d6`, `d8` (no flat number) */
export const isDamageDice = (value: unknown): value is string => typeof value === 'string' && value !== '1' && DICE.test(value);

class Checker {
  readonly problems: Problems = [];
  private readonly languages: readonly string[];
  private readonly emptyDescriptions: boolean;

  constructor(languages: readonly string[], emptyDescriptions = false) {
    this.languages = languages;
    this.emptyDescriptions = emptyDescriptions;
  }

  fail(path: string, message: string) {
    this.problems.push(`${path}: ${message}`);
  }

  text(path: string, value: unknown) {
    const text = parseLocalizedText(value);
    if (!text) return this.fail(path, 'not a localized text');
    for (const lang of this.languages) {
      if (!text[lang]?.trim()) this.fail(path, `missing language ${lang}`);
    }
  }

  optionalText(path: string, value: unknown) {
    if (value !== undefined) this.text(path, value);
  }

  slug(path: string, value: unknown) {
    if (!isSlug(value)) this.fail(path, 'not a slug');
  }

  /** An SRD slug or a reference to campaign content (`campaign:<id>@<revision>`) */
  ref(path: string, value: unknown) {
    if (!isSlug(value) && parseContentRef(value)?.source !== 'campaign') this.fail(path, 'not a slug or campaign reference');
  }

  int(path: string, value: unknown, min: number, max: number) {
    if (!isInt(value, min, max)) this.fail(path, `not an integer in ${min}..${max}`);
  }

  oneOf<T extends string>(path: string, list: readonly T[], value: unknown) {
    if (!oneOf(list, value)) this.fail(path, `not one of ${list.join(', ')}`);
  }

  listOf<T extends string>(path: string, list: readonly T[], value: unknown, { min = 0 } = {}) {
    if (!Array.isArray(value) || value.length < min) return this.fail(path, `not a list (min ${min})`);
    if (new Set(value).size !== value.length) this.fail(path, 'duplicate entries');
    value.forEach((entry, i) => this.oneOf(`${path}[${i}]`, list, entry));
  }

  array(path: string, value: unknown, each: (path: string, entry: unknown) => void, { min = 0 } = {}) {
    if (!Array.isArray(value) || value.length < min) return this.fail(path, `not a list (min ${min})`);
    value.forEach((entry, i) => each(`${path}[${i}]`, entry));
  }

  object(path: string, value: unknown, each: (value: Unknown) => void) {
    if (!isObject(value)) return this.fail(path, 'not an object');
    each(value);
  }

  uniqueKeys(path: string, value: unknown) {
    if (!Array.isArray(value)) return;
    const keys = value.map((entry) => (isObject(entry) ? entry.key : undefined));
    if (new Set(keys).size !== keys.length) this.fail(path, 'duplicate keys');
  }

  feature(path: string, value: unknown) {
    this.object(path, value, (f) => {
      this.slug(`${path}.key`, f.key);
      this.int(`${path}.level`, f.level, 1, 20);
      this.text(`${path}.name`, f.name);
      if (!this.emptyDescriptions) this.text(`${path}.description`, f.description);
      else if (!parseLocalizedText(f.description)) this.fail(`${path}.description`, 'not a localized text');
      if (f.grants !== undefined) this.grants(`${path}.grants`, f.grants);
    });
  }

  grants(path: string, value: unknown, depth = 0) {
    if (depth > 3) return this.fail(path, 'grants nested too deeply');
    this.array(path, value, (p, g) => this.object(p, g, (grant) => this.grant(p, grant, depth)));
    if (Array.isArray(value)) {
      const keys = value.filter((g) => isObject(g) && g.type === 'choice').map((g) => (g as Unknown).key);
      if (new Set(keys).size !== keys.length) this.fail(path, 'duplicate choice keys');
      // Uses are spent by key: keys are unique, and what spends one names a counter of the same list
      const uses = value.filter((g) => isObject(g) && g.type === 'uses').map((g) => (g as Unknown).key);
      if (new Set(uses).size !== uses.length) this.fail(path, 'duplicate uses keys');
      // Gifts are booked by key and level
      const gifts = value.filter((g) => isObject(g) && g.type === 'gift').map((g) => (g as Unknown).key);
      if (new Set(gifts).size !== gifts.length) this.fail(path, 'duplicate gift keys');
      value.forEach((g, index) => {
        if (isObject(g) && (g.type === 'temp-hit-points' || g.type === 'reroll' || g.type === 'action') && g.use !== undefined && !uses.includes(g.use)) this.fail(`${path}[${index}].use`, 'no uses grant with this key');
      });
    }
  }

  /** Rejects keys a grant type doesn't know (`at` is allowed on every grant but choices) */
  private keys(p: string, g: Unknown, known: readonly string[]) {
    for (const key of Object.keys(g)) if (key !== 'type' && !known.includes(key) && !(key === 'at' && g.type !== 'choice')) this.fail(`${p}.${key}`, 'unknown key');
  }

  amount(path: string, value: unknown) {
    if (value === 'proficiency' || isInt(value, 1, 100)) return;
    if (isObject(value) && Object.keys(value).length === 1 && value.perLevel !== undefined) return this.int(`${path}.perLevel`, value.perLevel, 1, 10);
    if (isObject(value) && value.ability !== undefined) {
      this.oneOf(`${path}.ability`, ABILITIES, value.ability);
      if (value.minimum !== undefined) this.int(`${path}.minimum`, value.minimum, 0, 10);
      if (Object.keys(value).some((key) => key !== 'ability' && key !== 'minimum')) this.fail(path, 'unknown key');
      return;
    }
    this.fail(path, 'not an amount');
  }

  levelScope(path: string, value: unknown) {
    if (value === undefined) return;
    if (!isObject(value) || Object.keys(value).length === 0 || Object.keys(value).some((key) => key !== 'from' && key !== 'to')) return this.fail(path, 'not a level scope');
    if (value.from !== undefined) this.int(`${path}.from`, value.from, 1, 20);
    if (value.to !== undefined) this.int(`${path}.to`, value.to, 1, 20);
    if (isInt(value.from, 1, 20) && isInt(value.to, 1, 20) && value.from > value.to) this.fail(path, 'from after to');
  }

  private actionGrant(p: string, g: Unknown) {
    this.keys(p, g, ['name', 'cost', 'does', 'use', 'counter', 'spend', 'dice', 'higher', 'bonus', 'damageType', 'save', 'condition', 'attack', 'acts']);
    this.text(`${p}.name`, g.name);
    this.oneOf(`${p}.cost`, GRANT_ACTION_COSTS, g.cost);
    this.oneOf(`${p}.does`, GRANT_ACTION_KINDS, g.does);
    if (g.use !== undefined) this.slug(`${p}.use`, g.use);
    if (g.counter !== undefined) this.slug(`${p}.counter`, g.counter);
    if (g.use !== undefined && g.counter !== undefined) this.fail(p, 'spends either use or counter');
    if (g.spend !== undefined) {
      this.int(`${p}.spend`, g.spend, 1, 20);
      if (g.use === undefined && g.counter === undefined) this.fail(`${p}.spend`, 'only together with use or counter');
    }
    if (g.does === 'heal-pool' && ((g.use === undefined && g.counter === undefined) || g.spend !== undefined)) this.fail(p, 'a pool needs use or counter and no spend');
    // Numbers only where the kind has one
    if (!GRANT_ACTION_ROLLS.some((kind) => kind === g.does)) {
      for (const key of ['dice', 'higher', 'bonus', 'damageType']) if (g[key] !== undefined) this.fail(`${p}.${key}`, `not for ${String(g.does)}`);
    } else if (g.does !== 'save' && g.does !== 'attack' && g.dice === undefined && g.bonus === undefined) this.fail(`${p}.dice`, 'needs dice or bonus');
    if (g.dice !== undefined && !isDamageDice(g.dice)) this.fail(`${p}.dice`, 'not dice');
    if (g.higher !== undefined) {
      if (g.dice === undefined) this.fail(`${p}.higher`, 'only together with dice');
      this.array(`${p}.higher`, g.higher, (hp, entry) =>
        this.object(hp, entry, (step) => {
          if (!hasOnly(step, ['level', 'dice'])) this.fail(hp, 'unknown keys');
          this.int(`${hp}.level`, step.level, 2, 20);
          if (!isDamageDice(step.dice)) this.fail(`${hp}.dice`, 'not dice');
        }), { min: 1 });
    }
    if (g.bonus !== undefined) this.amount(`${p}.bonus`, g.bonus);
    if (g.damageType !== undefined) {
      this.oneOf(`${p}.damageType`, DAMAGE_TYPES, g.damageType);
      if (g.does === 'heal' || g.does === 'heal-self') this.fail(`${p}.damageType`, 'healing has no damage type');
    }
    if ((g.does === 'save') !== (g.save !== undefined)) this.fail(`${p}.save`, g.save === undefined ? 'required for save' : 'only for save');
    else if (g.save !== undefined) {
      this.object(`${p}.save`, g.save, (save) => {
        if (!hasOnly(save, ['ability', 'dc', 'half'])) this.fail(`${p}.save`, 'unknown keys');
        this.oneOf(`${p}.save.ability`, ABILITIES, save.ability);
        this.oneOf(`${p}.save.dc`, ABILITIES, save.dc);
        if (typeof save.half !== 'boolean') this.fail(`${p}.save.half`, 'not a boolean');
      });
    }
    if (g.condition !== undefined) {
      this.oneOf(`${p}.condition`, ACTION_CONDITIONS, g.condition);
      if (g.does !== 'save') this.fail(`${p}.condition`, 'only for save');
    }
    if ((g.does === 'attack') !== (g.attack !== undefined)) this.fail(`${p}.attack`, g.attack === undefined ? 'required for attack' : 'only for attack');
    else if (g.attack !== undefined) {
      this.object(`${p}.attack`, g.attack, (attack) => {
        if (!hasOnly(attack, ['ability', 'ranged'])) this.fail(`${p}.attack`, 'unknown keys');
        this.oneOf(`${p}.attack.ability`, ABILITIES, attack.ability);
        if (attack.ranged !== undefined && typeof attack.ranged !== 'boolean') this.fail(`${p}.attack.ranged`, 'not a boolean');
      });
    }
    if ((g.does === 'acts') !== (g.acts !== undefined)) this.fail(`${p}.acts`, g.acts === undefined ? 'required for acts' : 'only for acts');
    else if (g.acts !== undefined) {
      this.listOf(`${p}.acts`, GRANT_ACTS, g.acts, { min: 1 });
      if (g.cost === 'reaction') this.fail(`${p}.cost`, 'standard actions cost an action or a Bonus Action');
    }
  }

  private grant(p: string, g: Unknown, depth: number) {
    if (g.type !== 'choice') this.levelScope(`${p}.at`, g.at);
    else if (g.at !== undefined) this.fail(`${p}.at`, 'choices have no level scope');
    switch (g.type) {
      case 'proficiency':
        if (g.skills !== undefined) this.listOf(`${p}.skills`, SKILLS, g.skills, { min: 1 });
        if (g.armor !== undefined) this.listOf(`${p}.armor`, ARMOR_TRAINING, g.armor, { min: 1 });
        if (g.weapons !== undefined) this.listOf(`${p}.weapons`, WEAPON_CATEGORIES, g.weapons, { min: 1 });
        for (const key of ['tools', 'languages'] as const) {
          if (g[key] !== undefined) this.array(`${p}.${key}`, g[key], (sp, ref) => this.ref(sp, ref), { min: 1 });
        }
        return;
      case 'choice': {
        this.slug(`${p}.key`, g.key);
        this.oneOf(`${p}.choose`, CHOICE_KINDS, g.choose);
        this.int(`${p}.count`, g.count, 1, 20);
        if (g.countFromCounter !== undefined) this.slug(`${p}.countFromCounter`, g.countFromCounter);
        if (g.from !== undefined) {
          if (g.choose === 'skill' || g.choose === 'expertise') this.listOf(`${p}.from`, SKILLS, g.from, { min: 1 });
          else if (g.choose === 'ability' || g.choose === 'ability-increase') this.listOf(`${p}.from`, ABILITIES, g.from, { min: 1 });
          else this.array(`${p}.from`, g.from, (sp, ref) => this.ref(sp, ref), { min: 1 });
        }
        if (g.choose === 'feat') this.oneOf(`${p}.featCategory`, FEAT_CATEGORIES, g.featCategory);
        if (g.choose === 'ability' && g.from === undefined) this.fail(`${p}.from`, 'required for ability choices');
        if (g.choose === 'cantrip' || g.choose === 'spell') {
          if (g.spellList !== undefined) this.ref(`${p}.spellList`, g.spellList);
          else if (g.spellListFromVariant !== true) this.fail(`${p}.spellList`, 'required for spell choices');
          if (g.choose === 'spell') this.int(`${p}.spellLevel`, g.spellLevel, 1, 9);
        }
        if (g.freeCasts !== undefined) {
          if (g.choose !== 'spell') this.fail(`${p}.freeCasts`, 'only for spell choices');
          else this.int(`${p}.freeCasts`, g.freeCasts, 1, 10);
        }
        if (g.recharge !== undefined) {
          if (g.freeCasts === undefined) this.fail(`${p}.recharge`, 'only together with freeCasts');
          this.oneOf(`${p}.recharge`, REST_KINDS, g.recharge);
        }
        if (g.choose === 'ability-increase') {
          this.int(`${p}.perAbility`, g.perAbility, 1, 20);
          this.int(`${p}.maximum`, g.maximum, 1, 30);
        } else if (g.perAbility !== undefined || g.maximum !== undefined) this.fail(`${p}.perAbility`, 'only for ability-increase choices');
        if (g.weaponRange !== undefined) this.oneOf(`${p}.weaponRange`, ['melee', 'ranged'], g.weaponRange);
        if (g.proficientOnly !== undefined && typeof g.proficientOnly !== 'boolean') this.fail(`${p}.proficientOnly`, 'not a boolean');
        if (g.choose === 'option') {
          this.array(
            `${p}.options`,
            g.options,
            (op, o) =>
              this.object(op, o, (option) => {
                this.slug(`${op}.key`, option.key);
                this.text(`${op}.name`, option.name);
                this.grants(`${op}.grants`, option.grants, depth + 1);
              }),
            { min: 2 },
          );
          this.uniqueKeys(`${p}.options`, g.options);
          if (g.count !== 1) this.fail(`${p}.count`, 'option choices pick exactly one');
        } else if (g.options !== undefined) this.fail(`${p}.options`, 'only for option choices');
        return;
      }
      case 'unarmored-defense':
        this.listOf(`${p}.abilities`, ABILITIES, g.abilities, { min: 1 });
        if (typeof g.allowShield !== 'boolean') this.fail(`${p}.allowShield`, 'not a boolean');
        return;
      case 'hit-points':
        if ((g.perLevel === undefined) === (g.amount === undefined)) return this.fail(p, 'needs perLevel or amount');
        if (g.perLevel !== undefined) this.int(`${p}.perLevel`, g.perLevel, 1, 10);
        else this.amount(`${p}.amount`, g.amount);
        return;
      case 'uses':
        this.keys(p, g, ['key', 'name', 'amount', 'recharge']);
        this.slug(`${p}.key`, g.key);
        this.text(`${p}.name`, g.name);
        this.amount(`${p}.amount`, g.amount);
        this.oneOf(`${p}.recharge`, COUNTER_RECHARGES, g.recharge);
        return;
      case 'roll-mode':
        this.keys(p, g, ['mode', 'on', 'skills', 'abilities', 'against']);
        this.oneOf(`${p}.mode`, ROLL_MODE_KINDS, g.mode);
        this.oneOf(`${p}.on`, ROLL_TARGETS, g.on);
        if (g.on === 'skill') this.listOf(`${p}.skills`, SKILLS, g.skills, { min: 1 });
        else if (g.skills !== undefined) this.fail(`${p}.skills`, 'only for skill checks');
        if (g.on === 'save') {
          if (g.abilities !== undefined) this.listOf(`${p}.abilities`, ABILITIES, g.abilities, { min: 1 });
          if (g.against !== undefined) this.listOf(`${p}.against`, CONDITIONS, g.against, { min: 1 });
          if ((g.abilities === undefined) === (g.against === undefined)) this.fail(p, 'saves need abilities or conditions');
        } else if (g.abilities !== undefined || g.against !== undefined) this.fail(`${p}.abilities`, 'only for saves');
        return;
      case 'save-proficiency':
        this.keys(p, g, ['abilities']);
        this.listOf(`${p}.abilities`, ABILITIES, g.abilities, { min: 1 });
        return;
      case 'sense':
        this.keys(p, g, ['sense', 'range']);
        this.oneOf(`${p}.sense`, SENSES, g.sense);
        this.int(`${p}.range`, g.range, 5, 300);
        if (isInt(g.range, 5, 300) && g.range % 5 !== 0) this.fail(`${p}.range`, 'not a multiple of 5 feet');
        return;
      case 'temp-hit-points':
        this.keys(p, g, ['amount', 'rest', 'use']);
        this.amount(`${p}.amount`, g.amount);
        if ((g.rest === undefined) === (g.use === undefined)) return this.fail(p, 'needs rest or use');
        if (g.rest !== undefined) this.oneOf(`${p}.rest`, TEMP_HP_RESTS, g.rest);
        else this.slug(`${p}.use`, g.use);
        return;
      case 'reroll':
        this.keys(p, g, ['name', 'rolls', 'whose', 'use', 'keep']);
        this.text(`${p}.name`, g.name);
        this.listOf(`${p}.rolls`, REROLL_ROLLS, g.rolls, { min: 1 });
        this.oneOf(`${p}.whose`, REROLL_WHOSE, g.whose);
        this.oneOf(`${p}.keep`, REROLL_KEEPS, g.keep);
        this.slug(`${p}.use`, g.use);
        // Others' rolls against the character: attacks only
        if (g.whose === 'against' && Array.isArray(g.rolls) && g.rolls.some((roll) => roll !== 'attack')) this.fail(`${p}.rolls`, 'rolls against the character are attacks');
        return;
      case 'drawback':
        this.keys(p, g, ['text']);
        this.text(`${p}.text`, g.text);
        return;
      case 'extra-damage':
        this.keys(p, g, ['name', 'dice', 'damageType', 'when', 'oncePerTurn']);
        this.text(`${p}.name`, g.name);
        if (!isDamageDice(g.dice)) this.fail(`${p}.dice`, 'not dice');
        this.oneOf(`${p}.damageType`, DAMAGE_TYPES, g.damageType);
        this.optionalText(`${p}.when`, g.when);
        if (g.oncePerTurn !== undefined && typeof g.oncePerTurn !== 'boolean') this.fail(`${p}.oncePerTurn`, 'not a boolean');
        return;
      case 'gift': {
        this.keys(p, g, ['key', 'name', 'each', 'coins', 'items', 'xp']);
        this.slug(`${p}.key`, g.key);
        this.text(`${p}.name`, g.name);
        if (g.each !== undefined && typeof g.each !== 'boolean') this.fail(`${p}.each`, 'not a boolean');
        if (g.coins === undefined && g.items === undefined && g.xp === undefined) this.fail(p, 'gives nothing');
        if (g.coins !== undefined) {
          const coins = isObject(g.coins) ? Object.entries(g.coins) : [];
          if (coins.length === 0 || coins.length > GIFT_LIMITS.lines) this.fail(`${p}.coins`, 'not a coin list');
          for (const [key, count] of coins) {
            if (!COIN_KEY.test(key)) this.fail(`${p}.coins`, 'not a coin key');
            this.int(`${p}.coins.${key}`, count, 1, GIFT_LIMITS.coins);
          }
        }
        if (g.items !== undefined) {
          this.array(`${p}.items`, g.items, (ip, item) =>
            this.object(ip, item, (line) => {
              if (!hasOnly(line, ['ref', 'quantity'])) this.fail(ip, 'unknown keys');
              this.ref(`${ip}.ref`, line.ref);
              this.int(`${ip}.quantity`, line.quantity, 1, GIFT_LIMITS.quantity);
            }), { min: 1 });
          if (Array.isArray(g.items) && g.items.length > GIFT_LIMITS.lines) this.fail(`${p}.items`, 'too many lines');
        }
        if (g.xp !== undefined) this.int(`${p}.xp`, g.xp, 1, GIFT_LIMITS.xp);
        return;
      }
      case 'action':
        return this.actionGrant(p, g);
      case 'spell-slots':
        this.keys(p, g, ['level', 'count']);
        this.int(`${p}.level`, g.level, 1, 9);
        this.int(`${p}.count`, g.count, 1, 4);
        return;
      case 'save-dc':
        this.keys(p, g, ['name', 'ability']);
        this.text(`${p}.name`, g.name);
        this.oneOf(`${p}.ability`, ABILITIES, g.ability);
        return;
      case 'ability-bonus': {
        this.keys(p, g, ['abilities', 'maximum']);
        const bonuses = isObject(g.abilities) ? Object.entries(g.abilities) : [];
        if (bonuses.length === 0) this.fail(`${p}.abilities`, 'raises nothing');
        for (const [ability, points] of bonuses) {
          this.oneOf(`${p}.abilities`, ABILITIES, ability);
          this.int(`${p}.abilities.${ability}`, points, 1, ABILITY_BONUS_MAX);
        }
        if (g.maximum !== undefined) this.int(`${p}.maximum`, g.maximum, 1, 30);
        return;
      }
      case 'resistance':
        this.listOf(`${p}.damageTypes`, DAMAGE_TYPES, g.damageTypes, { min: 1 });
        return;
      case 'armor-class':
        this.int(`${p}.bonus`, g.bonus, 1, 10);
        if (typeof g.requiresArmor !== 'boolean') this.fail(`${p}.requiresArmor`, 'not a boolean');
        return;
      case 'unarmored-speed':
        this.slug(`${p}.counter`, g.counter);
        return;
      case 'speed':
        this.int(`${p}.bonus`, g.bonus, 0, 60);
        this.listOf(`${p}.equalModes`, SPEED_MODES, g.equalModes);
        if (typeof g.noHeavyArmor !== 'boolean') this.fail(`${p}.noHeavyArmor`, 'not a boolean');
        if (g.bonus === 0 && Array.isArray(g.equalModes) && g.equalModes.length === 0) this.fail(p, 'changes nothing');
        return;
      case 'skill-bonus':
        this.listOf(`${p}.skills`, SKILLS, g.skills, { min: 1 });
        this.oneOf(`${p}.ability`, ABILITIES, g.ability);
        this.int(`${p}.minimum`, g.minimum, 0, 10);
        return;
      case 'initiative-proficiency':
      case 'jack-of-all-trades':
        return;
      case 'prepared-spells':
      case 'cast-spells':
        this.array(`${p}.spells`, g.spells, (sp, entry) => this.featureSpell(sp, entry), { min: 1 });
        return;
      default:
        this.fail(`${p}.type`, `unknown grant type ${String(g.type)}`);
    }
  }

  featureSpell(path: string, value: unknown) {
    this.object(path, value, (e) => {
      this.int(`${path}.level`, e.level, 1, 20);
      this.ref(`${path}.spell`, e.spell);
      if (e.free !== undefined) this.freeCasts(`${path}.free`, e.free);
      if (e.recharge !== undefined) {
        if (e.free === undefined || isObject(e.free)) this.fail(`${path}.recharge`, 'only together with a number of free casts');
        this.oneOf(`${path}.recharge`, REST_KINDS, e.recharge);
      }
      if (e.restSwap !== undefined) this.ref(`${path}.restSwap`, e.restSwap);
    });
  }

  spellFacts(path: string, value: unknown) {
    this.object(path, value, (f) => {
      if (!hasOnly(f, ['attack', 'save', 'damage', 'heal', 'conditions', 'higher']) || Object.keys(f).length === 0) this.fail(path, 'unknown or no keys');
      if (f.attack !== undefined) this.oneOf(`${path}.attack`, ['melee', 'ranged'] as const, f.attack);
      if (f.save !== undefined) {
        this.object(`${path}.save`, f.save, (save) => {
          if (!hasOnly(save, ['ability', 'half'])) this.fail(`${path}.save`, 'unknown keys');
          this.oneOf(`${path}.save.ability`, ABILITIES, save.ability);
          if (typeof save.half !== 'boolean') this.fail(`${path}.save.half`, 'not a boolean');
        });
      }
      const dice = (p: string, v: unknown) => {
        if (typeof v !== 'string' || !SPELL_DICE.test(v)) this.fail(p, 'not dice');
      };
      if (f.damage !== undefined) {
        this.array(`${path}.damage`, f.damage, (p, part) =>
          this.object(p, part, (entry) => {
            if (!hasOnly(entry, ['dice', 'type'])) this.fail(p, 'unknown keys');
            dice(`${p}.dice`, entry.dice);
            this.oneOf(`${p}.type`, DAMAGE_TYPES, entry.type);
          }), { min: 1 });
        if (Array.isArray(f.damage) && f.damage.length > 2) this.fail(`${path}.damage`, 'more than two parts');
      }
      if (f.heal !== undefined) {
        this.object(`${path}.heal`, f.heal, (heal) => {
          if (!hasOnly(heal, ['dice', 'modifier'])) this.fail(`${path}.heal`, 'unknown keys');
          dice(`${path}.heal.dice`, heal.dice);
          if (typeof heal.modifier !== 'boolean') this.fail(`${path}.heal.modifier`, 'not a boolean');
        });
      }
      if (f.conditions !== undefined) this.listOf(`${path}.conditions`, CONDITIONS, f.conditions, { min: 1 });
      if (f.higher !== undefined) {
        this.object(`${path}.higher`, f.higher, (higher) => {
          if (!hasOnly(higher, ['dice', 'target'])) this.fail(`${path}.higher`, 'unknown keys');
          dice(`${path}.higher.dice`, higher.dice);
          this.oneOf(`${path}.higher.target`, ['damage', 'healing'] as const, higher.target);
        });
      }
    });
  }

  restSwaps(path: string, value: unknown) {
    if (value === undefined) return;
    this.array(path, value, (p, rule) =>
      this.object(p, rule, (r) => {
        if (typeof r.slot !== 'string' || !/^(?:spells|cantrips|feature\.[a-z0-9-]+\.[a-z0-9-]+)$/.test(r.slot)) this.fail(`${p}.slot`, 'not a slot of the class');
        if (r.count !== undefined) this.int(`${p}.count`, r.count, 1, 20);
        if (r.rest !== undefined) this.oneOf(`${p}.rest`, REST_KINDS, r.rest);
        if (r.level !== undefined) this.int(`${p}.level`, r.level, 1, 20);
      }),
    );
    // One rule per slot and rest
    if (Array.isArray(value)) {
      const seen = new Set<string>();
      value.forEach((rule, index) => {
        const key = `${(rule as RestSwapRule)?.slot}|${(rule as RestSwapRule)?.rest ?? 'long'}`;
        if (seen.has(key)) this.fail(`${path}.${index}`, 'second rule for the same slot and rest');
        seen.add(key);
      });
    }
  }

  freeCasts(path: string, value: unknown) {
    if (value === 'proficiency') return;
    if (typeof value === 'number') {
      this.int(path, value, 1, 10);
      return;
    }
    this.object(path, value, (v) => {
      if (Object.keys(v).length !== 1) this.fail(path, 'only a counter');
      this.slug(`${path}.counter`, v.counter);
    });
  }

  features(path: string, value: unknown) {
    this.array(path, value, (p, f) => this.feature(p, f));
    this.uniqueKeys(path, value);
  }

  tools(path: string, value: unknown) {
    this.object(path, value, (t) => {
      this.array(`${path}.fixed`, t.fixed, (p, ref) => this.ref(p, ref));
      this.array(`${path}.choices`, t.choices, (p, c) =>
        this.object(p, c, (choice) => {
          this.int(`${p}.count`, choice.count, 1, 10);
          this.listOf(`${p}.groups`, ITEM_GROUPS, choice.groups, { min: 1 });
        }),
      );
    });
  }

  equipment(path: string, value: unknown) {
    this.array(
      path,
      value,
      (p, o) =>
        this.object(p, o, (option) => {
          this.slug(`${p}.key`, option.key);
          this.int(`${p}.coins`, option.coins, 0, 10_000_000);
          this.array(`${p}.items`, option.items, (ip, e) =>
            this.object(ip, e, (entry) => {
              this.int(`${ip}.quantity`, entry.quantity, 1, 100);
              if ('item' in entry) {
                this.ref(`${ip}.item`, entry.item);
                this.optionalText(`${ip}.note`, entry.note);
              } else {
                this.listOf(`${ip}.groups`, ITEM_GROUPS, entry.groups, { min: 1 });
                if (entry.matchesToolChoice !== undefined && typeof entry.matchesToolChoice !== 'boolean') {
                  this.fail(`${ip}.matchesToolChoice`, 'not a boolean');
                }
              }
            }),
          );
        }),
      { min: 1 },
    );
    this.uniqueKeys(path, value);
  }
}

function checkClass(c: Checker, d: Unknown) {
  c.restSwaps('restSwaps', d.restSwaps);
  c.int('hitDie', d.hitDie, 4, 12);
  c.object('primaryAbilities', d.primaryAbilities, (p) => {
    c.oneOf('primaryAbilities.mode', ['all', 'any'], p.mode);
    c.listOf('primaryAbilities.abilities', ABILITIES, p.abilities, { min: 1 });
  });
  c.listOf('savingThrows', ABILITIES, d.savingThrows, { min: 1 });
  c.object('skills', d.skills, (s) => {
    c.listOf('skills.from', SKILLS, s.from, { min: 1 });
    c.int('skills.count', s.count, 0, Array.isArray(s.from) ? s.from.length : 0);
  });
  c.object('weapons', d.weapons, (w) => {
    c.listOf('weapons.categories', WEAPON_CATEGORIES, w.categories);
    if (w.martialWithAnyProperty !== undefined) {
      c.listOf('weapons.martialWithAnyProperty', WEAPON_PROPERTIES, w.martialWithAnyProperty, { min: 1 });
    }
  });
  c.listOf('armor', ARMOR_TRAINING, d.armor);
  c.tools('tools', d.tools);
  c.equipment('startingEquipment', d.startingEquipment);
  c.object('standardArray', d.standardArray, (a) => {
    for (const ability of ABILITIES) c.int(`standardArray.${ability}`, a[ability], 3, 20);
    const values = ABILITIES.map((ability) => a[ability]).sort();
    if (values.join() !== [8, 10, 12, 13, 14, 15].sort().join()) c.fail('standardArray', 'not the standard array');
  });
  if (d.spellcasting !== undefined) {
    c.object('spellcasting', d.spellcasting, (s) => {
      c.oneOf('spellcasting.ability', ABILITIES, s.ability);
      c.oneOf('spellcasting.kind', ['prepared', 'pact'], s.kind);
      if (s.focus !== undefined) c.oneOf('spellcasting.focus', ITEM_GROUPS, s.focus);
      if (s.progression !== undefined) c.oneOf('spellcasting.progression', SPELLCASTING_PROGRESSIONS, s.progression);
      if (s.spellbook !== undefined) {
        c.object('spellcasting.spellbook', s.spellbook, (b) => {
          c.int('spellcasting.spellbook.initial', b.initial, 1, 20);
          c.int('spellcasting.spellbook.perLevel', b.perLevel, 0, 10);
        });
      }
    });
  }
  if (d.multiclass !== undefined) {
    c.object('multiclass', d.multiclass, (m) => {
      c.listOf('multiclass.armor', ARMOR_TRAINING, m.armor);
      c.listOf('multiclass.weapons', WEAPON_CATEGORIES, m.weapons);
      c.tools('multiclass.tools', m.tools);
      if (m.skills !== undefined) {
        c.object('multiclass.skills', m.skills, (k) => {
          if (k.from !== undefined) c.listOf('multiclass.skills.from', SKILLS, k.from, { min: 1 });
          c.int('multiclass.skills.count', k.count, 1, Array.isArray(k.from) ? k.from.length : SKILLS.length);
        });
      }
    });
  }
  c.int('subclassLevel', d.subclassLevel, 1, 20);
  c.array('subclassFeatureLevels', d.subclassFeatureLevels, (p, n) => c.int(p, n, 1, 20), { min: 1 });
  if (Array.isArray(d.subclassFeatureLevels)) {
    const levels = d.subclassFeatureLevels;
    if (levels[0] !== d.subclassLevel) c.fail('subclassFeatureLevels', 'must start with subclassLevel');
    if (levels.some((n, i) => i > 0 && !(Number(n) > Number(levels[i - 1])))) c.fail('subclassFeatureLevels', 'must ascend');
  }
  c.array('counters', d.counters, (p, k) =>
    c.object(p, k, (counter) => {
      c.slug(`${p}.key`, counter.key);
      c.text(`${p}.name`, counter.name);
      if (counter.recharge !== undefined) c.oneOf(`${p}.recharge`, COUNTER_RECHARGES, counter.recharge);
    }),
  );
  c.uniqueKeys('counters', d.counters);
  c.features('features', d.features);

  const featureKeys = new Set(Array.isArray(d.features) ? d.features.map((f) => (isObject(f) ? f.key : '')) : []);
  if (d.optionLists !== undefined) {
    c.array('optionLists', d.optionLists, (p, l) =>
      c.object(p, l, (list) => {
        c.slug(`${p}.key`, list.key);
        if (!featureKeys.has(list.feature)) c.fail(`${p}.feature`, `unknown feature ${String(list.feature)}`);
        if (list.count !== undefined) c.int(`${p}.count`, list.count, 1, 20);
        c.text(`${p}.name`, list.name);
        c.text(`${p}.description`, list.description);
        const optionKeys = new Set(Array.isArray(list.options) ? list.options.map((o) => (isObject(o) ? o.key : '')) : []);
        c.array(
          `${p}.options`,
          list.options,
          (op, o) =>
            c.object(op, o, (option) => {
              c.slug(`${op}.key`, option.key);
              c.text(`${op}.name`, option.name);
              c.text(`${op}.description`, option.description);
              if (option.prerequisite !== undefined) {
                c.object(`${op}.prerequisite`, option.prerequisite, (pre) => {
                  if (pre.level !== undefined) c.int(`${op}.prerequisite.level`, pre.level, 1, 20);
                  if (pre.option !== undefined && !optionKeys.has(pre.option)) c.fail(`${op}.prerequisite.option`, 'unknown option');
                  c.text(`${op}.prerequisite.text`, pre.text);
                });
              }
              if (option.cost !== undefined) c.int(`${op}.cost`, option.cost, 0, 20);
              if (option.repeatable !== undefined && typeof option.repeatable !== 'boolean') c.fail(`${op}.repeatable`, 'not a boolean');
              if (option.grants !== undefined) c.grants(`${op}.grants`, option.grants);
            }),
          { min: 1 },
        );
        c.uniqueKeys(`${p}.options`, list.options);
      }),
    );
    c.uniqueKeys('optionLists', d.optionLists);
  }
  const counterKeys = new Set(Array.isArray(d.counters) ? d.counters.map((k) => (isObject(k) ? k.key : '')) : []);
  const usesKeys = new Set(Array.isArray(d.counters) ? d.counters.flatMap((k) => (isObject(k) && k.recharge !== undefined ? [k.key] : [])) : []);
  c.array(
    'levels',
    d.levels,
    (p, l) =>
      c.object(p, l, (level) => {
        c.int(`${p}.level`, level.level, 1, 20);
        c.int(`${p}.proficiencyBonus`, level.proficiencyBonus, 2, 6);
        c.array(`${p}.features`, level.features, (fp, key) => {
          if (!featureKeys.has(key)) c.fail(fp, `unknown feature ${String(key)}`);
        });
        if (level.cantrips !== undefined) c.int(`${p}.cantrips`, level.cantrips, 0, 10);
        if (level.preparedSpells !== undefined) c.int(`${p}.preparedSpells`, level.preparedSpells, 0, 30);
        if (level.spellSlots !== undefined) {
          c.array(`${p}.spellSlots`, level.spellSlots, (sp, n) => c.int(sp, n, 0, 4), { min: 1 });
        }
        if (level.pactSlots !== undefined) {
          c.object(`${p}.pactSlots`, level.pactSlots, (s) => {
            c.int(`${p}.pactSlots.count`, s.count, 1, 4);
            c.int(`${p}.pactSlots.level`, s.level, 1, 5);
          });
        }
        if (level.counters !== undefined) {
          c.object(`${p}.counters`, level.counters, (counters) => {
            for (const [key, value] of Object.entries(counters)) {
              if (!counterKeys.has(key)) c.fail(`${p}.counters.${key}`, 'unknown counter');
              if (!(isInt(value, 0, 100) || (typeof value === 'string' && DICE.test(value)))) {
                c.fail(`${p}.counters.${key}`, 'not a number or dice');
              }
              if (usesKeys.has(key) && !isInt(value, 0, 100)) c.fail(`${p}.counters.${key}`, 'uses must be a number');
            }
          });
        }
      }),
    { min: 1 },
  );
  if (Array.isArray(d.levels)) {
    d.levels.forEach((l, i) => {
      if (isObject(l) && l.level !== i + 1) c.fail(`levels[${i}]`, 'levels must be consecutive from 1');
    });
    // every feature appears at a level
    const listed = d.levels.flatMap((l) => (isObject(l) && Array.isArray(l.features) ? l.features : []));
    for (const key of featureKeys) {
      if (!listed.includes(key)) c.fail('levels', `feature ${String(key)} is not gained at any level`);
    }
  }
}

function checkSubclass(c: Checker, d: Unknown) {
  c.ref('class', d.class);
  c.features('features', d.features);
  c.restSwaps('restSwaps', d.restSwaps);
  if (Array.isArray(d.features) && d.features.length === 0) c.fail('features', 'at least one feature');
}

function checkSpecies(c: Checker, d: Unknown) {
  if (d.edition !== undefined) c.oneOf('edition', SRD_EDITIONS, d.edition);
  c.oneOf('creatureType', CREATURE_TYPES, d.creatureType);
  c.listOf('sizes', SIZES, d.sizes, { min: 1 });
  c.text('height', d.height);
  c.int('speed', d.speed, 0, 120);
  if (d.darkvision !== undefined) c.int('darkvision', d.darkvision, 0, 300);
  c.features('traits', d.traits);
  const traitKeys = new Set(Array.isArray(d.traits) ? d.traits.map((t) => (isObject(t) ? t.key : '')) : []);
  if (d.options !== undefined) {
    c.object('options', d.options, (options) => {
      for (const [trait, list] of Object.entries(options)) {
        const path = `options.${trait}`;
        if (!traitKeys.has(trait)) c.fail(path, 'unknown trait');
        c.array(
          path,
          list,
          (p, o) =>
            c.object(p, o, (option) => {
              c.slug(`${p}.key`, option.key);
              c.text(`${p}.name`, option.name);
              c.optionalText(`${p}.description`, option.description);
              if (option.damageType !== undefined) c.oneOf(`${p}.damageType`, DAMAGE_TYPES, option.damageType);
              if (option.resistance !== undefined) c.oneOf(`${p}.resistance`, DAMAGE_TYPES, option.resistance);
              if (option.darkvision !== undefined) c.int(`${p}.darkvision`, option.darkvision, 0, 300);
              if (option.speed !== undefined) c.int(`${p}.speed`, option.speed, 0, 120);
              if (option.spells !== undefined) {
                c.array(`${p}.spells`, option.spells, (sp, s) => c.featureSpell(sp, s));
              }
              if (option.grants !== undefined) c.grants(`${p}.grants`, option.grants);
            }),
          { min: 2 },
        );
        c.uniqueKeys(path, list);
      }
    });
  }
  if (d.spellcastingAbilities !== undefined) c.listOf('spellcastingAbilities', ABILITIES, d.spellcastingAbilities, { min: 1 });
  if (d.ownAbilityIncreases !== undefined && d.ownAbilityIncreases !== true) c.fail('ownAbilityIncreases', 'not true');
  if (d.restOptions !== undefined) {
    const optionKeys = isObject(d.options) ? Object.keys(d.options) : [];
    c.array('restOptions', d.restOptions, (p, trait) => {
      if (typeof trait !== 'string' || !optionKeys.includes(trait)) c.fail(p, 'not a trait with options');
    }, { min: 1 });
    if (Array.isArray(d.restOptions) && new Set(d.restOptions).size !== d.restOptions.length) c.fail('restOptions', 'duplicate entries');
  }
}

function checkBackground(c: Checker, d: Unknown) {
  c.listOf('abilityScores', ABILITIES, d.abilityScores, { min: 3 });
  if ((d.feat === undefined) === (d.featChoice === undefined)) c.fail('feat', 'needs a fixed feat or a feat choice');
  if (d.feat !== undefined) {
    c.object('feat', d.feat, (f) => {
      c.ref('feat.feat', f.feat);
      if (f.variant !== undefined) c.slug('feat.variant', f.variant);
    });
  }
  if (d.featChoice !== undefined) {
    c.object('featChoice', d.featChoice, (f) => {
      if (Object.keys(f).some((key) => key !== 'feats' && key !== 'category')) c.fail('featChoice', 'unknown key');
      if (f.feats === undefined && f.category === undefined) c.fail('featChoice', 'needs feats or a category');
      if (f.feats !== undefined) {
        c.array('featChoice.feats', f.feats, (path, ref) => c.ref(path, ref), { min: 1 });
        if (Array.isArray(f.feats) && new Set(f.feats).size !== f.feats.length) c.fail('featChoice.feats', 'duplicate entries');
      }
      if (f.category !== undefined) c.oneOf('featChoice.category', FEAT_CATEGORIES, f.category);
    });
  }
  c.listOf('skills', SKILLS, d.skills, { min: 1 });
  c.tools('tools', d.tools);
  c.equipment('startingEquipment', d.startingEquipment);
  if (d.grants !== undefined) c.grants('grants', d.grants);
}

function checkFeat(c: Checker, d: Unknown) {
  if (d.category !== undefined) c.oneOf('category', FEAT_CATEGORIES, d.category);
  if (typeof d.repeatable !== 'boolean') c.fail('repeatable', 'not a boolean');
  if (d.prerequisite !== undefined) {
    c.object('prerequisite', d.prerequisite, (p) => {
      if (p.level !== undefined) c.int('prerequisite.level', p.level, 1, 20);
      if (p.abilities !== undefined) c.listOf('prerequisite.abilities', ABILITIES, p.abilities, { min: 1 });
      if (p.minimumScore !== undefined) c.int('prerequisite.minimumScore', p.minimumScore, 1, 30);
      if (p.feature !== undefined) c.slug('prerequisite.feature', p.feature);
    });
  }
  if (d.variants !== undefined) {
    c.array(
      'variants',
      d.variants,
      (p, v) =>
        c.object(p, v, (variant) => {
          c.slug(`${p}.key`, variant.key);
          c.text(`${p}.name`, variant.name);
        }),
      { min: 2 },
    );
    c.uniqueKeys('variants', d.variants);
  }
  c.features('benefits', d.benefits);
  if (d.grants !== undefined) c.grants('grants', d.grants);
}

function checkLanguage(c: Checker, d: Unknown) {
  if (!hasOnly(d, ['rarity', 'roll', 'dialects', 'script'])) c.fail('', 'unknown keys');
  c.oneOf('rarity', ['standard', 'rare'], d.rarity);
  if (d.roll !== undefined) {
    if (!Array.isArray(d.roll) || d.roll.length !== 2 || !isInt(d.roll[0], 1, 12) || !isInt(d.roll[1], d.roll[0], 12)) {
      c.fail('roll', 'not a 1d12 range');
    }
  }
  if (d.dialects !== undefined) c.array('dialects', d.dialects, (p, t) => c.text(p, t), { min: 1 });
  if (d.script !== undefined) c.text('script', d.script);
}

function checkSpell(c: Checker, d: Unknown) {
  c.int('level', d.level, 0, 9);
  c.oneOf('school', SPELL_SCHOOLS, d.school);
  if (!Array.isArray(d.classes) || d.classes.length < 1) c.fail('classes', 'not a list (min 1)');
  else {
    d.classes.forEach((slug, i) => c.ref(`classes[${i}]`, slug));
    if (new Set(d.classes).size !== d.classes.length) c.fail('classes', 'duplicate entries');
  }
  c.text('castingTime', d.castingTime);
  c.text('range', d.range);
  c.text('duration', d.duration);
  for (const flag of ['ritual', 'concentration'] as const) {
    if (typeof d[flag] !== 'boolean') c.fail(flag, 'not a boolean');
  }
  c.listOf('components', SPELL_COMPONENTS, d.components, { min: 1 });
  const material = Array.isArray(d.components) && d.components.includes('M');
  if (material) c.text('material', d.material);
  else if (d.material !== undefined) c.fail('material', 'only with the M component');
  if (d.facts !== undefined) c.spellFacts('facts', d.facts);
  if (d.repair !== undefined) {
    c.object('repair', d.repair, (r) => {
      if (!hasOnly(r, ['stages', 'aboveDefault', 'broken'])) c.fail('repair', 'unknown keys');
      c.int('repair.stages', r.stages, 1, SPELL_REPAIR_STAGES_MAX);
      if (typeof r.aboveDefault !== 'boolean') c.fail('repair.aboveDefault', 'not a boolean');
      if (typeof r.broken !== 'boolean') c.fail('repair.broken', 'not a boolean');
    });
  }
}

/** Healing of a consumable: `2d4+2`, `10d4+20` */
const HEAL_DICE = /^([1-9][0-9]?)d(4|6|8|10|12|20)([+-][1-9][0-9]{0,2})?$/;
/** Charges an item regains: dice with a modifier (`1d6+1`, `1d3`) or a number (`1`) */
export const isRegain = (value: unknown): value is string => typeof value === 'string' && /^([1-9][0-9]?d(3|4|6|8|10|12|20)([+-][1-9][0-9]?)?|[1-9][0-9]?)$/.test(value);

/** The sheet use of an item (`ItemUse`): known keys only, slots without repeats, sane amounts */
function checkItemUse(c: Checker, value: unknown) {
  c.object('use', value, (u) => {
    if (!hasOnly(u, ['category', 'slots', 'consume', 'light', 'fuelFor', 'container', 'nourish', 'liquid', 'length'])) c.fail('use', 'unknown keys');
    if (u.category !== undefined) c.oneOf('use.category', ITEM_USE_CATEGORIES, u.category);
    if (u.slots !== undefined) c.listOf('use.slots', ITEM_SLOTS, u.slots, { min: 1 });
    if (u.consume !== undefined) {
      c.object('use.consume', u.consume, (k) => {
        if (!hasOnly(k, ['verb', 'heal', 'doses', 'cures'])) c.fail('use.consume', 'unknown keys');
        if (k.doses !== undefined && (typeof k.doses !== 'string' || !HEAL_DICE.test(k.doses))) c.fail('use.consume.doses', 'not dice');
        // Exhaustion has levels: a use doesn't simply end it
        if (k.cures !== undefined) c.listOf('use.consume.cures', CURABLE_CONDITIONS, k.cures, { min: 1 });
        c.oneOf('use.consume.verb', CONSUME_VERBS, k.verb);
        if (k.heal !== undefined && (typeof k.heal !== 'string' || !HEAL_DICE.test(k.heal))) c.fail('use.consume.heal', 'not dice');
      });
    }
    if (u.light !== undefined) {
      c.object('use.light', u.light, (l) => {
        if (!hasOnly(l, ['hours', 'fuel'])) c.fail('use.light', 'unknown keys');
        if (!isNumber(l.hours, 0.1, 10_000)) c.fail('use.light.hours', 'not hours');
        if (l.fuel !== undefined && !parseContentRef(l.fuel)) c.fail('use.light.fuel', 'not an item reference');
      });
    }
    if (u.fuelFor !== undefined) c.array('use.fuelFor', u.fuelFor, (p, e) => (parseContentRef(e) ? undefined : c.fail(p, 'not an item reference')), { min: 1 });
    if (u.container !== undefined) {
      c.object('use.container', u.container, (k) => {
        if (!hasOnly(k, ['capacity'])) c.fail('use.container', 'unknown keys');
        if (!isNumber(k.capacity, 0.1, 100_000)) c.fail('use.container.capacity', 'not a weight');
      });
    }
    if (u.nourish !== undefined) {
      c.object('use.nourish', u.nourish, (n) => {
        if (!hasOnly(n, ['food', 'water']) || (n.food === undefined && n.water === undefined)) c.fail('use.nourish', 'unknown or no keys');
        if (n.food !== undefined && !isNumber(n.food, 0.01, 100)) c.fail('use.nourish.food', 'not an amount');
        if (n.water !== undefined && !isNumber(n.water, 0.01, 100)) c.fail('use.nourish.water', 'not an amount');
      });
    }
    if (u.liquid !== undefined) {
      c.object('use.liquid', u.liquid, (l) => {
        if (!hasOnly(l, ['capacity', 'contains']) || (l.capacity === undefined && l.contains === undefined)) c.fail('use.liquid', 'unknown or no keys');
        if (l.capacity !== undefined && !isNumber(l.capacity, 0.01, 100_000)) c.fail('use.liquid.capacity', 'not pints');
        if (l.contains !== undefined && !isNumber(l.contains, 0.01, 100_000)) c.fail('use.liquid.contains', 'not pints');
      });
    }
    if (u.length !== undefined && !isNumber(u.length, 0.1, 10_000)) c.fail('use.length', 'not a length');
  });
}

function checkItem(c: Checker, d: Unknown) {
  if (d.edition !== undefined) c.oneOf('edition', SRD_EDITIONS, d.edition);
  if (d.cost !== undefined) c.int('cost', d.cost, 0, 100_000_000);
  if (d.weight !== undefined && !isNumber(d.weight, 0, 10_000)) c.fail('weight', 'not a weight');
  if (d.groups !== undefined) c.listOf('groups', ITEM_GROUPS, d.groups, { min: 1 });
  if (d.weapon !== undefined) {
    c.object('weapon', d.weapon, (w) => {
      c.oneOf('weapon.category', WEAPON_CATEGORIES, w.category);
      c.oneOf('weapon.range', ['melee', 'ranged'], w.range);
      c.object('weapon.damage', w.damage, (dmg) => {
        if (typeof dmg.dice !== 'string' || !DICE.test(dmg.dice)) c.fail('weapon.damage.dice', 'not dice');
        c.oneOf('weapon.damage.type', DAMAGE_TYPES, dmg.type);
      });
      c.listOf('weapon.properties', WEAPON_PROPERTIES, w.properties);
      const properties = Array.isArray(w.properties) ? w.properties : [];
      if (properties.includes('versatile') !== (typeof w.versatileDice === 'string' && DICE.test(w.versatileDice))) {
        c.fail('weapon.versatileDice', 'required exactly for Versatile weapons');
      }
      const ranged = properties.includes('thrown') || properties.includes('ammunition');
      if (ranged) {
        if (!Array.isArray(w.distance) || !isInt(w.distance[0], 5, 1000) || !isInt(w.distance[1], w.distance[0], 2000)) {
          c.fail('weapon.distance', 'required for Thrown and Ammunition weapons');
        }
      } else if (w.distance !== undefined) c.fail('weapon.distance', 'only for Thrown and Ammunition weapons');
      if (properties.includes('ammunition') !== (w.ammunition !== undefined)) {
        c.fail('weapon.ammunition', 'required exactly for Ammunition weapons');
      }
      if (w.ammunition !== undefined) c.slug('weapon.ammunition', w.ammunition);
      c.oneOf('weapon.mastery', WEAPON_MASTERIES, w.mastery);
      c.optionalText('weapon.note', w.note);
    });
  }
  if (d.armor !== undefined) {
    c.object('armor', d.armor, (a) => {
      c.oneOf('armor.training', ARMOR_TRAINING, a.training);
      c.int('armor.baseArmorClass', a.baseArmorClass, 1, 30);
      c.oneOf('armor.dexterity', ['full', 'max2', 'none'], a.dexterity);
      if (a.strength !== undefined) c.int('armor.strength', a.strength, 1, 30);
      if (typeof a.stealthDisadvantage !== 'boolean') c.fail('armor.stealthDisadvantage', 'not a boolean');
    });
  }
  if (d.tool !== undefined) c.object('tool', d.tool, (t) => c.oneOf('tool.ability', ABILITIES, t.ability));
  if (d.use !== undefined) checkItemUse(c, d.use);
  if (d.base !== undefined) {
    c.ref('base', d.base);
    if (d.weapon === undefined && d.armor === undefined) c.fail('base', 'only with weapon or armor data');
  }
  if (d.bonus !== undefined) {
    c.object('bonus', d.bonus, (b) => {
      const amounts = ['weapon', 'armorClass', 'saves', 'spellAttack', 'spellDc'] as const;
      if (!hasOnly(b, [...amounts, 'unarmored', 'unarmoredBase']) || (amounts.every((key) => b[key] === undefined) && b.unarmoredBase === undefined)) c.fail('bonus', 'unknown or no keys');
      for (const key of amounts) if (b[key] !== undefined) c.int(`bonus.${key}`, b[key], 1, 5);
      // A magic weapon of several possible kinds (Weapon, +1) keeps its bonus for variants with a base
      if (b.weapon !== undefined && d.weapon === undefined && !(isObject(d.magic) && d.magic.kind === 'weapon')) c.fail('bonus.weapon', 'only with weapon data or for magic weapons');
      if (b.unarmored !== undefined && (b.unarmored !== true || b.armorClass === undefined)) c.fail('bonus.unarmored', 'only true, with armorClass');
      if (b.unarmoredBase !== undefined) c.int('bonus.unarmoredBase', b.unarmoredBase, 11, 20);
    });
  }
  if (d.contents !== undefined) {
    c.array(
      'contents',
      d.contents,
      (p, e) =>
        c.object(p, e, (entry) => {
          c.slug(`${p}.item`, entry.item);
          c.int(`${p}.quantity`, entry.quantity, 1, 100);
        }),
      { min: 1 },
    );
  }
  if (d.bundle !== undefined) {
    c.object('bundle', d.bundle, (b) => {
      c.int('bundle.quantity', b.quantity, 1, 100);
      if (b.storage !== undefined) c.slug('bundle.storage', b.storage);
    });
  }
  if (d.durability !== undefined) {
    c.object('durability', d.durability, (u) => {
      if (u.uses !== undefined) c.int('durability.uses', u.uses, 1, 10_000);
      if (u.indestructible !== undefined && typeof u.indestructible !== 'boolean') c.fail('durability.indestructible', 'not a boolean');
      if (u.material !== undefined) c.oneOf('durability.material', ['metal', 'leather', 'wood', 'cloth', 'mechanism'], u.material);
    });
  }
  if (d.repairs !== undefined) {
    c.object('repairs', d.repairs, (r) => {
      c.oneOf('repairs.material', ['metal', 'leather', 'wood', 'cloth', 'mechanism'], r.material);
      c.oneOf('repairs.grade', MATERIAL_GRADES, r.grade);
      c.int('repairs.points', r.points, 1, 10_000);
    });
  }
  if (d.spells !== undefined) {
    c.array(
      'spells',
      d.spells,
      (p, e) =>
        c.object(p, e, (entry) => {
          if (!hasOnly(entry, ['spell', 'atWill', 'charges', 'level'])) c.fail(p, 'unknown keys');
          c.ref(`${p}.spell`, entry.spell);
          if (entry.atWill !== undefined && typeof entry.atWill !== 'boolean') c.fail(`${p}.atWill`, 'not a boolean');
          if (entry.charges !== undefined) c.int(`${p}.charges`, entry.charges, 1, 100);
          if (entry.level !== undefined) c.int(`${p}.level`, entry.level, 0, 9);
        }),
      { min: 1 },
    );
  }
  if (d.spellSaveDc !== undefined) {
    c.int('spellSaveDc', d.spellSaveDc, 8, 30);
    if (d.spells === undefined) c.fail('spellSaveDc', 'only with spells');
  }
  if (d.charges !== undefined) {
    c.object('charges', d.charges, (h) => {
      if (!hasOnly(h, ['max', 'recharge', 'regain'])) c.fail('charges', 'unknown keys');
      c.int('charges.max', h.max, 1, 100);
      c.oneOf('charges.recharge', COUNTER_RECHARGES, h.recharge);
      if (h.regain !== undefined && !isRegain(h.regain)) c.fail('charges.regain', 'not dice or a number');
    });
  }
  if (d.magic !== undefined) {
    c.object('magic', d.magic, (m) => {
      if (!hasOnly(m, ['rarity', 'attunement', 'attunementNote', 'kind', 'type'])) c.fail('magic', 'unknown keys');
      c.oneOf('magic.rarity', ITEM_RARITIES, m.rarity);
      if (typeof m.attunement !== 'boolean') c.fail('magic.attunement', 'not a boolean');
      if (m.attunementNote !== undefined) {
        if (m.attunement !== true) c.fail('magic.attunementNote', 'only with attunement');
        c.text('magic.attunementNote', m.attunementNote);
      }
      if (m.kind !== undefined) c.oneOf('magic.kind', MAGIC_ITEM_KINDS, m.kind);
      if (m.type !== undefined) c.text('magic.type', m.type);
    });
  }
}

const CHALLENGE_RATINGS = /* @__PURE__ */ [0, 0.125, 0.25, 0.5].concat(/* @__PURE__ */ Array.from({ length: 30 }, (_, i) => i + 1));
/** Hit dice of a stat block: "18d12+126", "2d8", "1d4-1" */
const HIT_DICE = /^([1-9][0-9]?)d(4|6|8|10|12|20)([+-][1-9][0-9]{0,2})?$/;
const MAX_MONSTER_ENTRIES = 40;

function checkMonster(c: Checker, d: Unknown) {
  if (d.edition !== undefined) c.oneOf('edition', SRD_EDITIONS, d.edition);
  c.listOf('sizes', SIZES, d.sizes, { min: 1 });
  if (Array.isArray(d.sizes) && d.sizes.length > 2) c.fail('sizes', 'at most two sizes');
  c.oneOf('creatureType', CREATURE_TYPES, d.creatureType);
  if (d.swarmOf !== undefined) c.oneOf('swarmOf', SIZES, d.swarmOf);
  c.oneOf('alignment', ALIGNMENTS, d.alignment);
  c.text('typeLine', d.typeLine);
  c.int('armorClass', d.armorClass, 1, 40);
  c.int('initiative', d.initiative, -10, 30);
  c.object('hitPoints', d.hitPoints, (hp) => {
    c.int('hitPoints.average', hp.average, 1, 10_000);
    if (typeof hp.formula !== 'string' || !HIT_DICE.test(hp.formula)) c.fail('hitPoints.formula', 'not hit dice');
  });
  c.object('speed', d.speed, (speed) => {
    c.int('speed.walk', speed.walk, 0, 1000);
    for (const mode of SPEED_MODES) if (speed[mode] !== undefined) c.int(`speed.${mode}`, speed[mode], 0, 1000);
    if (speed.hover !== undefined && speed.hover !== true) c.fail('speed.hover', 'only true');
    if (speed.hover && speed.fly === undefined) c.fail('speed.hover', 'only with a fly speed');
    for (const key of Object.keys(speed)) if (!['walk', 'hover', ...SPEED_MODES].includes(key)) c.fail(`speed.${key}`, 'unknown mode');
  });
  c.text('speedText', d.speedText);
  c.object('abilities', d.abilities, (abilities) => {
    for (const ability of ABILITIES) {
      c.object(`abilities.${ability}`, abilities[ability], (a) => {
        c.int(`abilities.${ability}.score`, a.score, 1, 30);
        c.int(`abilities.${ability}.save`, a.save, -5, 30);
      });
    }
    if (Object.keys(abilities).length !== ABILITIES.length) c.fail('abilities', 'unknown ability');
  });
  c.object('details', d.details, (details) => {
    for (const [key, value] of Object.entries(details)) {
      if (!oneOf(MONSTER_DETAILS, key)) c.fail(`details.${key}`, 'unknown detail');
      else c.text(`details.${key}`, value);
    }
  });
  if (d.defenses !== undefined) {
    c.object('defenses', d.defenses, (defenses) => {
      for (const [key, value] of Object.entries(defenses)) {
        if (key === 'conditionImmunities') c.listOf(`defenses.${key}`, CONDITIONS, value, { min: 1 });
        else if (key === 'resistances' || key === 'vulnerabilities' || key === 'immunities') c.listOf(`defenses.${key}`, DAMAGE_TYPES, value, { min: 1 });
        else c.fail(`defenses.${key}`, 'unknown defense');
      }
    });
  }
  for (const key of ['languages', 'gear'] as const) {
    const refs = d[key];
    if (refs === undefined) continue;
    c.array(key, refs, (p, ref) => c.ref(p, ref), { min: 1 });
    if (Array.isArray(refs) && (refs.length > MAX_MONSTER_REFS || new Set(refs).size !== refs.length)) c.fail(key, 'too many or duplicate entries');
  }
  c.int('passivePerception', d.passivePerception, 0, 50);
  if (!CHALLENGE_RATINGS.includes(d.challengeRating as number)) c.fail('challengeRating', 'not a challenge rating');
  c.int('xp', d.xp, 0, 1_000_000);
  if (d.xpLair !== undefined) c.int('xpLair', d.xpLair, 0, 1_000_000);
  c.int('proficiencyBonus', d.proficiencyBonus, 2, 9);
  c.object('sections', d.sections, (sections) => {
    for (const [key, value] of Object.entries(sections)) {
      if (!oneOf(MONSTER_SECTIONS, key)) {
        c.fail(`sections.${key}`, 'unknown section');
        continue;
      }
      c.object(`sections.${key}`, value, (section) => {
        c.optionalText(`sections.${key}.intro`, section.intro);
        c.array(
          `sections.${key}.entries`,
          section.entries,
          (p, e) =>
            c.object(p, e, (entry) => {
              c.text(`${p}.name`, entry.name);
              c.text(`${p}.text`, entry.text);
            }),
          { min: 1 },
        );
        if (Array.isArray(section.entries) && section.entries.length > MAX_MONSTER_ENTRIES) c.fail(`sections.${key}.entries`, 'too many entries');
      });
    }
  });
}

const CHECKS: Partial<Record<ContentKind, (c: Checker, data: Unknown) => void>> = {
  class: checkClass,
  subclass: checkSubclass,
  species: checkSpecies,
  background: checkBackground,
  feat: checkFeat,
  language: checkLanguage,
  item: checkItem,
  spell: checkSpell,
  monster: checkMonster,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Checks the `data` of a campaign commoner row (CommonerData); returns the problems found */
export function validateCommonerData(data: unknown, languages: readonly string[] = ['en']): string[] {
  if (!isObject(data)) return ['data: not an object'];
  const c = new Checker(languages);
  const allowed = data.part === 'profile' ? ['part', 'role', 'appearance'] : ['part', 'profile', 'motives', 'secrets', 'statBlock', 'build'];
  for (const key of Object.keys(data)) if (!allowed.includes(key)) c.fail(key, 'unknown field');
  if (data.part === 'profile') {
    c.optionalText('role', data.role);
    c.optionalText('appearance', data.appearance);
  } else if (data.part === 'gm') {
    if (typeof data.profile !== 'string' || !UUID_PATTERN.test(data.profile)) c.fail('profile', 'not a content id');
    c.optionalText('motives', data.motives);
    c.optionalText('secrets', data.secrets);
    if (data.statBlock !== undefined) {
      if (!isObject(data.statBlock)) c.fail('statBlock', 'not an object');
      else {
        const inner = new Checker(languages);
        checkMonster(inner, data.statBlock);
        for (const problem of inner.problems) c.problems.push(`statBlock.${problem}`);
      }
    }
    if (data.build !== undefined && !isObject(data.build)) c.fail('build', 'not an object');
    if (data.build !== undefined && data.statBlock !== undefined) c.fail('build', 'a stat block or class levels, not both');
  } else c.fail('part', 'not profile or gm');
  return c.problems;
}

/**
 * The fields named by problems of `validateContentData` (the part before ": "), without
 * repeats. The problem texts are English developer texts; screens show only the fields
 * inside a translated sentence (audit fix plan WP-10, F-A6-6).
 */
export function problemFields(problems: readonly string[], limit = 5): string {
  const fields = [...new Set(problems.map((problem) => problem.split(': ')[0]))];
  return fields.slice(0, limit).join(', ');
}

/**
 * Checks the `data` of a content entry. `languages` lists the languages every
 * text must contain (the SRD import requires `['en', 'de']`; campaign content
 * passes its own languages). Campaign content may leave the descriptions of
 * traits, features and benefits empty (`emptyDescriptions`): then the sheet
 * shows their name and effect. Returns the problems found; empty means valid.
 */
export function validateContentData(kind: ContentKind, data: unknown, languages: readonly string[] = ['en'], options: { emptyDescriptions?: boolean } = {}): string[] {
  if (!oneOf(CONTENT_KINDS, kind)) return [`unknown kind ${String(kind)}`];
  if (!isObject(data)) return ['data: not an object'];
  const checker = new Checker(languages, options.emptyDescriptions);
  CHECKS[kind]?.(checker, data);
  return checker.problems;
}

/**
 * Typed rules data of a kind, or null when it fails `validateContentData`
 * (audit fix plan WP-21, F-A5-12). The one place that narrows checked data
 * to its kind's type; callers never cast `data` themselves. `languages`
 * names the languages every text must carry (none for display reads).
 */
export function parseContentData<K extends keyof ContentDataByKind>(kind: K, data: unknown, languages: readonly string[] = []): ContentDataByKind[K] | null {
  if (validateContentData(kind, data, languages).length > 0) return null;
  // Checked field by field above; the checks are the type's strict parser
  return data as ContentDataByKind[K];
}

/**
 * Content references found in `data`, as `[kind, slug]` pairs, so the import
 * check can verify that every referenced entry exists.
 */
export function referencedSlugs(kind: ContentKind, data: unknown): [ContentKind, string][] {
  if (!isObject(data)) return [];
  const refs: [ContentKind, string][] = [];
  const equipment = (options: unknown) => {
    if (!Array.isArray(options)) return;
    for (const option of options) {
      if (!isObject(option) || !Array.isArray(option.items)) continue;
      for (const entry of option.items) if (isObject(entry) && typeof entry.item === 'string') refs.push(['item', entry.item]);
    }
  };
  const tools = (value: unknown) => {
    if (isObject(value) && Array.isArray(value.fixed)) for (const slug of value.fixed) refs.push(['item', String(slug)]);
  };
  if (kind === 'class' || kind === 'background') {
    equipment(data.startingEquipment);
    tools(data.tools);
  }
  if (kind === 'background' && isObject(data.feat)) refs.push(['feat', String(data.feat.feat)]);
  if (kind === 'background' && isObject(data.featChoice) && Array.isArray(data.featChoice.feats)) for (const feat of data.featChoice.feats) refs.push(['feat', String(feat)]);
  if (kind === 'species' && isObject(data.options)) {
    for (const list of Object.values(data.options)) {
      if (!Array.isArray(list)) continue;
      for (const option of list) {
        if (isObject(option) && Array.isArray(option.spells)) {
          for (const s of option.spells) {
            if (!isObject(s)) continue;
            refs.push(['spell', String(s.spell)]);
            // spell lists are named after classes
            if (typeof s.restSwap === 'string') refs.push(['class', s.restSwap]);
          }
        }
      }
    }
  }
  const grants = (value: unknown) => {
    if (!Array.isArray(value)) return;
    for (const g of value) {
      if (!isObject(g)) continue;
      if (g.type === 'proficiency') {
        for (const slug of Array.isArray(g.tools) ? g.tools : []) refs.push(['item', String(slug)]);
        for (const slug of Array.isArray(g.languages) ? g.languages : []) refs.push(['language', String(slug)]);
      }
      if (g.type === 'choice') {
        const fromKind = g.choose === 'language' ? 'language' : g.choose === 'weapon-mastery' ? 'item' : null;
        if (fromKind && Array.isArray(g.from)) for (const slug of g.from) refs.push([fromKind, String(slug)]);
        // spell lists are named after classes
        if (typeof g.spellList === 'string') refs.push(['class', g.spellList]);
        if (Array.isArray(g.options)) for (const o of g.options) if (isObject(o)) grants(o.grants);
      }
      if ((g.type === 'prepared-spells' || g.type === 'cast-spells') && Array.isArray(g.spells)) {
        for (const s of g.spells) if (isObject(s)) refs.push(['spell', String(s.spell)]);
      }
    }
  };
  const featureGrants = (list: unknown) => {
    if (Array.isArray(list)) for (const f of list) if (isObject(f)) grants(f.grants);
  };
  if (kind === 'class') featureGrants(data.features);
  if (kind === 'subclass') {
    if (typeof data.class === 'string') refs.push(['class', data.class]);
    featureGrants(data.features);
  }
  if (kind === 'species') featureGrants(data.traits);
  if (kind === 'feat') {
    featureGrants(data.benefits);
    grants(data.grants);
  }
  if (kind === 'spell' && Array.isArray(data.classes)) for (const slug of data.classes) refs.push(['class', String(slug)]);
  if (kind === 'item') {
    if (Array.isArray(data.contents)) for (const e of data.contents) if (isObject(e)) refs.push(['item', String(e.item)]);
    if (isObject(data.weapon) && typeof data.weapon.ammunition === 'string') refs.push(['item', data.weapon.ammunition]);
    if (isObject(data.bundle) && typeof data.bundle.storage === 'string') refs.push(['item', data.bundle.storage]);
    if (Array.isArray(data.spells)) for (const e of data.spells) if (isObject(e)) refs.push(['spell', String(e.spell)]);
  }
  return refs;
}
