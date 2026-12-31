/**
 * Types of the SRD 5.2.1 rules engine.
 *
 * A character is stored as its decisions (`CharacterBuild`); every value on
 * the character sheet is derived from the decisions and the rules content.
 * The engine runs only in clients (characters are end-to-end encrypted), so
 * it is pure TypeScript without UI or database access.
 */
import type { WornArmor } from '../../play/equipment.ts';
import type { ContentKind, LocalizedText } from '../../srd/content.ts';
import { ABILITIES, ARMOR_TRAINING, SKILLS, WEAPON_CATEGORIES } from '../../srd/vocabulary.ts';
import type { Ability, ChoiceKind, DamageType, ContentDataByKind, MonsterDetail, RerollRoll, RestKind, Sense, Size, Skill, SpeedMode } from '../../srd/schema.ts';
import type { GrantUse, TraitAction, TraitRollMode } from './grantEffects.ts';
import type { ConditionStage } from '../../items/conditions.ts';
import type { AiStage } from '../../campaignContent/aiMark.ts';

export const BUILD_VERSION = 1;

/** `manual`: scores typed in freely (characters brought from elsewhere) */
export const ABILITY_METHODS = ['standard-array', 'point-buy', 'rolled', 'manual'] as const;
export type AbilityMethod = (typeof ABILITY_METHODS)[number];

/** How a campaign advances characters (advancement.ts): XP, levels granted by the DM, or free */
export const ADVANCEMENTS = ['xp', 'milestone', 'free'] as const;
export type Advancement = (typeof ADVANCEMENTS)[number];

export const HIT_POINT_METHODS = ['average', 'rolled'] as const;
export type HitPointMethod = (typeof HIT_POINT_METHODS)[number];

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
] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

export type AbilityScores = Record<Ability, number>;

/** A further class of a multiclass character and its class level (phase 14) */
export interface MulticlassLevel {
  class: string;
  level: number;
}

/**
 * Proficiencies a Dungeon Master added to a character, beyond what class,
 * species, background and feats give (plan 20261222_plan_assistant_gaps.md,
 * step 2 and section 4): every kind of proficiency the sheet knows. Single
 * weapons, tools and languages are references, the others words of the rules
 * (`TRAINING_WORDS`). The player confirms them as a proposal, and the sheet
 * marks them. Expertise counts only with proficiency in the skill.
 */
export const TRAINING_REF_KINDS = ['weapons', 'tools', 'languages'] as const;
export const TRAINING_WORDS = {
  weaponCategories: WEAPON_CATEGORIES,
  armor: ARMOR_TRAINING,
  skills: SKILLS,
  expertise: SKILLS,
  saves: ABILITIES,
} as const;
export type TrainingRefKind = (typeof TRAINING_REF_KINDS)[number];
export type TrainingWordKind = keyof typeof TRAINING_WORDS;
export type TrainingListKind = TrainingRefKind | TrainingWordKind;
export type ExtraTraining = { [K in TrainingRefKind]?: string[] } & { [K in TrainingWordKind]?: (typeof TRAINING_WORDS)[K][number][] };
export const TRAINING_KINDS = ['weapons', 'weaponCategories', 'armor', 'tools', 'languages', 'skills', 'expertise', 'saves'] as const satisfies readonly TrainingListKind[];
export const isTrainingRefKind = (kind: TrainingListKind): kind is TrainingRefKind => (TRAINING_REF_KINDS as readonly string[]).includes(kind);

/** All rules decisions of a character (part of the encrypted `sheet` section) */
export interface CharacterBuild {
  version: typeof BUILD_VERSION;
  /** Character level: the sum of all class levels */
  level: number;
  /** First class; content references (`srd:class:fighter`, `campaign:<id>@<rev>`) */
  class: string | null;
  /**
   * Further classes in the order taken (multiclass.ts); the first class has
   * the remaining levels. Missing on single-class builds.
   */
  multiclass?: MulticlassLevel[];
  /**
   * Class (reference) of every character level from level 2 on, in the
   * order the levels were gained (advancement.ts). Set by the level-up
   * wizard; missing or not matching the class levels means the default
   * order: the first class's levels, then each further class.
   */
  levelOrder?: string[];
  background: string | null;
  species: string | null;
  abilities: {
    method: AbilityMethod;
    /** Scores before the background bonus */
    base: AbilityScores;
    /** `rolled`: six rolls of four d6 each */
    rolls?: number[][];
    /**
     * `manual` only: `base` already holds the increases of the background and
     * the species, so neither is added or asked for; feats still add theirs
     */
    final?: true;
  } | null;
  /** Background ability increases: +2/+1 or +1/+1/+1 */
  backgroundBonus: Partial<Record<Ability, number>>;
  /** Picks per choice slot id (see choices.ts) */
  choices: Record<string, string[]>;
  /** Hit points for levels 2 and up */
  hitPoints: { method: HitPointMethod; rolls: number[] };
  alignment: Alignment | null;
  /** Items bought with starting coins */
  purchases: { item: string; quantity: number }[];
  /** Added by a Dungeon Master; missing when nothing was added */
  training?: ExtraTraining;
}

/** A content entry with narrowed data, from the SRD tables or campaign content */
export interface ContentEntry<K extends ContentKind = ContentKind> {
  ref: string;
  kind: K;
  name: LocalizedText;
  description: LocalizedText;
  /** Feat and item category */
  category?: string;
  /** Campaign content the DM wants to approve explicitly (plan section 7.9) */
  requiresApproval?: boolean;
  /** The campaign disabled it: only those who hold it still use it */
  disabled?: true;
  /** Campaign content: lineage across campaigns and copies (plan section 7.9) */
  lineageId?: string;
  /** SRD entries a platform admin changed (audit WP-07) */
  modified?: true;
  /** Campaign content the assistant worked on (plan MCP server) */
  ai?: AiStage;
  /** SRD spells on pages without the English text: what the server read from it, parsed by `entryTextFacts` (srd/spellFactsWire.ts) */
  textFacts?: unknown;
  /** SRD spells and items with a picture, parsed by `entryImage` (srd/entryImage.ts) */
  image?: unknown;
  data: K extends keyof ContentDataByKind ? ContentDataByKind[K] : never;
}

/** What a choice slot picks; content kinds are stored as references */
export type SlotKind = ChoiceKind | 'tool' | 'item' | 'equipment-option' | 'size' | 'species-option' | 'subclass' | 'class-option' | 'spellbook' | 'spellbook-copy';

export interface ChoiceSlot {
  /** Stable id, the key in `build.choices` */
  id: string;
  kind: SlotKind;
  count: number;
  /** Allowed values; `null` while they depend on a decision not made yet (spell list of a feat variant) */
  options: string[] | null;
  /** Where the slot comes from, for grouping in the wizard */
  source: 'class' | 'background' | 'species' | 'languages';
  /** Name of the feature, trait or feat that asks for the choice */
  label?: LocalizedText;
  /** Names of `option` and `species-option` picks, keyed by option key */
  optionLabels?: Record<string, LocalizedText>;
  /** Spell choices: spell list (class slug) and exact level, or the highest level for class spells */
  spellList?: string;
  spellLevel?: number;
  maxSpellLevel?: number;
  /** How often a value may be picked (default once): repeatable class options, ability points */
  multiples?: Record<string, number>;
  /** ability-increase: score limit */
  maximum?: number;
  /** Weapon mastery: only weapons the character is proficient with */
  proficientOnly?: boolean;
  /** Spell choices: the picks are cast this often per rest (`recharge`, a Long Rest when missing) without a spell slot (Magic Initiate) */
  freeCasts?: number;
  recharge?: RestKind;
}

export type IssueSeverity = 'error' | 'incomplete' | 'warning';

/**
 * A rules problem. `code` is a stable identifier the UI translates; texts
 * never come from the engine.
 */
export interface Issue {
  severity: IssueSeverity;
  code: string;
  /** Build field or choice slot id the issue belongs to */
  path: string;
  params?: Record<string, string | number>;
}

export interface DerivedAbility {
  base: number;
  bonus: number;
  score: number;
  modifier: number;
  save: number;
  saveProficient: boolean;
}

export interface DerivedSkill {
  ability: Ability;
  proficient: boolean;
  expertise: boolean;
  bonus: number;
}

/** Item condition stages and the weapon penalty a sheet applies */
export interface SheetConditions {
  stages: readonly ConditionStage[];
  weaponPenalty: boolean;
}

export interface InventoryEntry {
  item: string;
  quantity: number;
  note?: LocalizedText;
  /** Stage of the item condition (phase L house rule); absent when conditions are off */
  condition?: string;
}

export interface DerivedFeature {
  source: 'class' | 'subclass' | 'species' | 'feat';
  /** Entry reference (class, subclass, species or feat) */
  ref: string;
  key: string;
  level: number;
  /** Species traits with options: key of the picked option */
  option?: string;
}

export interface SpellcastingInfo {
  /** Class (reference) the spellcasting belongs to */
  class: string;
  /** Slot prefix of the class's spell choices (`class`, `mc.<key>`) */
  prefix: string;
  ability: Ability;
  kind: 'prepared' | 'pact';
  saveDc: number;
  attackBonus: number;
  cantrips: number;
  preparedSpells: number;
  spellSlots: number[];
  pactSlots: { count: number; level: number } | null;
  /** Highest spell level the character can prepare for this class (its own class table) */
  maxSpellLevel: number;
  /** Picked cantrips and prepared spells (references) */
  knownCantrips: string[];
  preparedList: string[];
  /** Spells always prepared by features (subclass spell lists, Druidic), not counted against `preparedSpells` */
  alwaysPrepared: string[];
  /** Cantrips from features of the class (Thaumaturge, Magician, Blessed Warrior), not counted against `cantrips` */
  featureCantrips: string[];
  /** Spells features let the character cast without preparing them (Wild Companion) */
  featureSpells: string[];
  /** Spells in the spellbook (Wizard), prepared ones included; absent for classes without one */
  spellbook?: string[];
}

/**
 * Spells from a feat or the species, with their own spellcasting ability
 * (Magic Initiate, Elven Lineage, Fiendish Legacy)
 */
export interface SpellGroup {
  /** `species`, or the slot prefix of the feat */
  key: string;
  source: 'feat' | 'species';
  /** Reference of the feat or species */
  ref: string;
  /** Picked species option (lineage, legacy), if any */
  option?: LocalizedText;
  /** Chosen spellcasting ability; null until chosen */
  ability: Ability | null;
  saveDc: number | null;
  attackBonus: number | null;
  cantrips: string[];
  /** Spells of level 1 and higher, always prepared */
  spells: string[];
}

/**
 * Casts of a spell without a spell slot per rest. `counter`: the casts
 * spend uses of the class counter `key` (Favored Enemy, Wild Shape);
 * otherwise `key` is an own resource (`free-<spell slug>`).
 */
export interface FreeCast {
  spell: string;
  key: string;
  max: number;
  counter: boolean;
  /** The rest that gives an own resource back; a Long Rest when missing */
  recharge?: RestKind;
}

/** Walking Speed and further movement modes in feet */
export type Speeds = { walk: number } & Partial<Record<SpeedMode, number>>;

/** Everything the character sheet shows, derived from a build */
/** A class of the character with its class level */
export interface SheetClass {
  ref: string;
  level: number;
  subclass: string | null;
}

export interface CharacterSheet {
  level: number;
  /** First class first, then the further classes */
  classes: SheetClass[];
  proficiencyBonus: number;
  abilities: Record<Ability, DerivedAbility>;
  skills: Record<Skill, DerivedSkill>;
  passivePerception: number;
  /** 10 + Insight bonus */
  passiveInsight: number;
  /** 10 + Investigation bonus */
  passiveInvestigation: number;
  initiative: number;
  /** `hitDie` and `hitDice` of the first class and the total; `dice` per die type */
  hitPoints: { max: number; hitDie: number; hitDice: number; dice: { die: number; count: number }[] };
  armorClass: {
    value: number;
    armor: string | null;
    shield: string | null;
    unarmoredDefense: boolean;
    /** Conditions of the counted armor and shield (phase L house rule) */
    armorCondition?: string;
    shieldCondition?: string;
    /** Armor Class lost to their conditions */
    conditionLoss?: number;
    /** Armor Class the conditions of armor and Shield add (item condition house rule: excellent stages) */
    conditionBonus?: number;
  };
  /** Walking Speed (the same as `speeds.walk`) */
  speed: number;
  /** Speed per movement mode; modes the character lacks are absent */
  speeds: Speeds;
  size: Size | null;
  darkvision: number;
  /** The part of `proficiencies` a Dungeon Master added (build.training), as references that exist */
  extraTraining?: Required<ExtraTraining>;
  proficiencies: {
    armor: string[];
    weaponCategories: string[];
    /** Weapon items the character is proficient with (category or property rules applied) */
    weapons: string[];
    tools: string[];
    languages: string[];
  };
  resistances: string[];
  features: DerivedFeature[];
  feats: string[];
  counters: Record<string, number | string>;
  weaponMasteries: string[];
  /** Spellcasting of the first spellcasting class */
  spellcasting: SpellcastingInfo | null;
  /** Spellcasting of every class with Spellcasting or Pact Magic; spell slots are shared */
  spellcastingClasses: SpellcastingInfo[];
  /** Spells from feats and the species */
  spellGroups: SpellGroup[];
  /** Casts without a spell slot, per spell */
  freeCasts: FreeCast[];
  equipment: { items: InventoryEntry[]; coins: number };
  /**
   * What the character carries now (starting equipment plus the campaign's
   * inventory ledger), when known; Armor Class and attacks use it. Absent
   * outside a campaign: then the starting equipment counts.
   */
  carried?: InventoryEntry[];
  /** Armor and Shield put on in the paper doll (play state); absent: the best combination counts */
  worn?: WornArmor;
  /** Magic items the character is attuned to (play state); absent: not tracked, every item works */
  attuned?: string[];
  /** Item conditions in force for this sheet (phase L house rule) */
  itemConditions?: SheetConditions;
  /** What homebrew traits add (grantEffects.ts); absent when they add nothing */
  traits?: SheetTraits;
  /** Printed values of a stat block (src/lib/npcs/blockSheet.ts); absent on every sheet with class levels */
  creature?: SheetCreature;
}

/** What a stat block prints and a character's sheet has no place for */
export interface SheetCreature {
  speedText: LocalizedText;
  senses: SheetTraits['senses'];
  /** Resistances, immunities, vulnerabilities, languages, ... as printed: they may say more than their values */
  details: Partial<Record<MonsterDetail, LocalizedText>>;
}

/** Effects of homebrew grants on the sheet (plan 20261215_plan_homebrew_mechanics_and_reserve.md, A) */
export interface SheetTraits {
  uses: GrantUse[];
  rollModes: TraitRollMode[];
  senses: Partial<Record<Exclude<Sense, 'darkvision'>, number>>;
  restTempHp: { short: number; long: number };
  /** Temporary hit points by spending one use (play state key of the use) */
  useTempHp: { use: string; amount: number }[];
  drawbacks: LocalizedText[];
  /** Save DCs of homebrew features (optional: sheets stored before M4 lack it) */
  saveDcs?: { name: LocalizedText; ability: Ability; dc: number }[];
  /** Extra spell slots of homebrew grants by level (index 0 = level 1); in the casting classes' slots too */
  spellSlots?: number[];
  /** Extra damage of homebrew grants, rolled on its own in the Actions tab */
  extraDamage?: { name: LocalizedText; dice: string; damageType: DamageType; when?: LocalizedText; oncePerTurn?: boolean }[];
  /** Re-rolls of homebrew grants (plan M9), each spending one use */
  rerolls?: { name: LocalizedText; rolls: readonly RerollRoll[]; whose: 'own' | 'against'; use: string; keep: 'new' | 'better' | 'choose' }[];
  /** Actions of features, traits and feats, from the sheet and in the fight */
  actions?: TraitAction[];
}
