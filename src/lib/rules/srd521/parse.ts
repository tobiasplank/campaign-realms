/**
 * Strict parsers for decrypted character sections (plan section 6.6).
 *
 * Decrypted data comes from other clients and is untrusted: a section is
 * accepted completely or not at all. The parsers check types, number ranges,
 * string and list lengths, known keys and the format of content references.
 * Whether a reference exists in the rules content is checked by
 * `validateCharacterBuild`, because a removed SRD entry or a withdrawn unlock
 * is a rules conflict the DM resolves, not damaged data.
 */
import { parseContentRef, type ContentKind } from '../../srd/content.ts';
import { ABILITIES } from '../../srd/schema.ts';
import { SCORE_MAX, SCORE_MIN } from './abilities.ts';
import { MAX_PURCHASE_QUANTITY } from './equipment.ts';
import {
  ABILITY_METHODS,
  ALIGNMENTS,
  BUILD_VERSION,
  isTrainingRefKind,
  TRAINING_KINDS,
  TRAINING_WORDS,
  HIT_POINT_METHODS,
  type AbilityScores,
  type CharacterBuild,
  type ExtraTraining,
} from './types.ts';
import { MAX_LEVEL, MIN_LEVEL } from './validate.ts';
import { readAiMark, type AiStage } from '../../campaignContent/aiMark.ts';
import { isObject } from '../../validate.ts';
import { MAX_MULTICLASSES } from './multiclass.ts';
import { isFormerRef, MAX_REFERENCES, type CharacterReferences } from './references.ts';
import { parsePortraitRef, type PortraitRef } from './portrait.ts';
import { parseCompanions, type Companion } from './companions.ts';

export const SECTION_VERSION = 1;

export const LIMITS = {
  choices: 200,
  choiceId: 200,
  /**
   * Picks of one stored choice. The largest slot is a spellbook: 44 spells
   * for an SRD Wizard at level 20, up to 20 + 10 x 19 = 210 for homebrew
   * classes (src/lib/srd/schema.ts). A lower limit makes stored sheets
   * unreadable after a level up.
   */
  picksPerChoice: 256,
  purchases: 100,
  /** Entries per list of proficiencies a Dungeon Master added */
  training: 40,
  /** Hit die rolls are 1 to 12 for every class */
  hitDieMax: 12,
  name: 80,
  label: 80,
  notes: 20_000,
  storyField: 20_000,
  profileField: 120,
  portraitArt: 40,
} as const;

type Unknown = Record<string, unknown>;

const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** Every key of `value` is in `allowed` and every key of `required` is present */
function hasKeys(value: Unknown, allowed: readonly string[], required: readonly string[] = allowed): boolean {
  return Object.keys(value).every((key) => allowed.includes(key)) && required.every((key) => Object.hasOwn(value, key));
}

/** Text without control characters except line breaks and tabs (when `multiline`) */
function isText(value: unknown, max: number, multiline = false): value is string {
  if (typeof value !== 'string' || value.length > max) return false;
  // eslint-disable-next-line no-control-regex -- rejects control characters on purpose
  const control = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
  return !control.test(value);
}

const PICK_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Slot ids; a feature repeated at a later class level adds `@<level>` (`class.feature.ability-score-improvement@8.increase`) */
const CHOICE_ID = /^[a-z0-9]+([.-][a-z0-9]+|@[0-9]{1,2})*$/;

/** A content reference, or a choice from a previous campaign (`former:<lineageId>`) */
function isRef(value: unknown, kind?: ContentKind): value is string {
  if (isFormerRef(value)) return true;
  const ref = parseContentRef(value);
  return ref !== null && (!kind || ref.source === 'campaign' || ref.kind === kind);
}

/** A value a choice slot may hold: a plain key or a reference */
export const isPickValue = (value: unknown): value is string =>
  (typeof value === 'string' && value.length <= 64 && PICK_KEY.test(value)) || isRef(value);

/** A choice slot id */
export const isChoiceId = (value: unknown): value is string => typeof value === 'string' && value.length <= LIMITS.choiceId && CHOICE_ID.test(value);

export { isRef as isBuildRef };

const isRefOrNull = (value: unknown, kind: ContentKind): value is string | null => value === null || isRef(value, kind);

function parseScores(value: unknown): AbilityScores | null {
  if (!isObject(value) || !hasKeys(value, ABILITIES)) return null;
  return ABILITIES.every((ability) => isInt(value[ability], SCORE_MIN, SCORE_MAX)) ? (value as unknown as AbilityScores) : null;
}

function parseAbilities(value: unknown): CharacterBuild['abilities'] | undefined {
  if (value === null) return null;
  if (!isObject(value) || !hasKeys(value, ['method', 'base', 'rolls', 'final'], ['method', 'base'])) return undefined;
  if (!oneOf(ABILITY_METHODS, value.method)) return undefined;
  const base = parseScores(value.base);
  if (!base) return undefined;
  // Only typed scores can already hold every increase
  if (value.final !== undefined && (value.final !== true || value.method !== 'manual' || value.rolls !== undefined)) return undefined;
  if (value.rolls === undefined) return { method: value.method, base: { ...base }, ...(value.final ? { final: true } : {}) };
  const rolls = value.rolls;
  const validRolls =
    Array.isArray(rolls) &&
    rolls.length <= ABILITIES.length &&
    rolls.every((dice) => Array.isArray(dice) && dice.length === 4 && dice.every((die) => isInt(die, 1, 6)));
  if (!validRolls) return undefined;
  return { method: value.method, base: { ...base }, rolls: (rolls as number[][]).map((dice) => [...dice]) };
}

function parseBackgroundBonus(value: unknown): CharacterBuild['backgroundBonus'] | null {
  if (!isObject(value) || !hasKeys(value, ABILITIES, [])) return null;
  const bonus: CharacterBuild['backgroundBonus'] = {};
  for (const [ability, amount] of Object.entries(value)) {
    if (!isInt(amount, 0, 2)) return null;
    bonus[ability as keyof AbilityScores] = amount;
  }
  return bonus;
}

function parseChoices(value: unknown, max: number = LIMITS.choices): CharacterBuild['choices'] | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > max) return null;
  const choices: CharacterBuild['choices'] = {};
  for (const [id, picks] of entries) {
    if (id.length > LIMITS.choiceId || !CHOICE_ID.test(id)) return null;
    if (!Array.isArray(picks) || picks.length > LIMITS.picksPerChoice) return null;
    if (!picks.every((pick) => (typeof pick === 'string' && pick.length <= 64 && PICK_KEY.test(pick)) || isRef(pick))) return null;
    choices[id] = [...(picks as string[])];
  }
  return choices;
}

/** Most slots a play state overrides after Long Rests (src/lib/rules/srd521/restChoices.ts) */
export const REST_CHOICES_MAX = 20;

/** Strict parser of the Long Rest overrides in the play state: choice map, no empty entries; null when malformed */
export function parseRestChoices(value: unknown): CharacterBuild['choices'] | null {
  const choices = parseChoices(value, REST_CHOICES_MAX);
  if (!choices) return null;
  const entries = Object.values(choices);
  if (entries.length === 0 || entries.some((picks) => picks.length === 0 || new Set(picks).size !== picks.length)) return null;
  return choices;
}

/** What the sheet said of a slot when its override was chosen, and which revision of the sheet that was (absent for NPCs) */
export interface RestBase {
  picks: string[];
  sheet?: number;
}

/** Strict parser of the sheet's own picks behind the overrides; a slot the sheet left empty has none */
export function parseRestBase(value: unknown): Record<string, RestBase> | null {
  if (!isObject(value)) return null;
  const picks: Record<string, unknown> = {};
  const sheets: Record<string, number> = {};
  for (const [slot, entry] of Object.entries(value)) {
    if (!isObject(entry) || !Object.keys(entry).every((key) => key === 'picks' || key === 'sheet')) return null;
    picks[slot] = entry.picks;
    if (entry.sheet === undefined) continue;
    if (!isInt(entry.sheet, 1, Number.MAX_SAFE_INTEGER)) return null;
    sheets[slot] = entry.sheet;
  }
  const choices = parseChoices(picks, REST_CHOICES_MAX);
  if (!choices || Object.keys(choices).length === 0) return null;
  return Object.fromEntries(Object.entries(choices).map(([slot, list]) => [slot, { picks: list, ...(sheets[slot] === undefined ? {} : { sheet: sheets[slot] }) }]));
}

function parseHitPoints(value: unknown): CharacterBuild['hitPoints'] | null {
  if (!isObject(value) || !hasKeys(value, ['method', 'rolls'])) return null;
  if (!oneOf(HIT_POINT_METHODS, value.method)) return null;
  const rolls = value.rolls;
  if (!Array.isArray(rolls) || rolls.length > MAX_LEVEL - 1 || !rolls.every((roll) => isInt(roll, 1, LIMITS.hitDieMax))) return null;
  return { method: value.method, rolls: [...(rolls as number[])] };
}

function parsePurchases(value: unknown): CharacterBuild['purchases'] | null {
  if (!Array.isArray(value) || value.length > LIMITS.purchases) return null;
  const purchases: CharacterBuild['purchases'] = [];
  for (const entry of value) {
    if (!isObject(entry) || !hasKeys(entry, ['item', 'quantity'])) return null;
    if (!isRef(entry.item, 'item') || !isInt(entry.quantity, 1, MAX_PURCHASE_QUANTITY)) return null;
    purchases.push({ item: entry.item, quantity: entry.quantity });
  }
  return purchases;
}

/** Further classes of a multiclass build; levels are checked against the rules by validation */
function parseMulticlass(value: unknown): CharacterBuild['multiclass'] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MULTICLASSES) return null;
  const result: NonNullable<CharacterBuild['multiclass']> = [];
  for (const entry of value) {
    if (!isObject(entry) || !hasKeys(entry, ['class', 'level'])) return null;
    if (!isRef(entry.class, 'class') || !isInt(entry.level, 1, MAX_LEVEL - 1)) return null;
    result.push({ class: entry.class, level: entry.level });
  }
  return result;
}

/** Class of each level after the first; consistency with the class levels is checked by validation */
function parseLevelOrder(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LEVEL - 1) return null;
  return value.every((ref) => isRef(ref, 'class')) ? [...(value as string[])] : null;
}

/** Proficiencies a Dungeon Master added: at least one list, none empty */
export function parseTraining(value: unknown, empty = false): ExtraTraining | null {
  if (!isObject(value) || !hasKeys(value, TRAINING_KINDS, []) || Object.keys(value).length === 0) return null;
  const training: ExtraTraining = {};
  for (const kind of TRAINING_KINDS) {
    const refs = value[kind];
    if (refs === undefined) continue;
    if (!Array.isArray(refs) || refs.length > LIMITS.training || (refs.length === 0 && !empty) || new Set(refs).size !== refs.length) return null;
    if (isTrainingRefKind(kind) ? !refs.every((ref) => isRef(ref, kind === 'languages' ? 'language' : 'item')) : !refs.every((word) => (TRAINING_WORDS[kind] as readonly unknown[]).includes(word))) return null;
    Object.assign(training, { [kind]: [...refs] });
  }
  return training;
}

/** Keys a build may leave out: added after builds were first stored */
const OPTIONAL_BUILD_KEYS = ['multiclass', 'levelOrder', 'training'] as const;

const BUILD_KEYS = [
  'version',
  'level',
  'class',
  'multiclass',
  'levelOrder',
  'background',
  'species',
  'abilities',
  'backgroundBonus',
  'choices',
  'hitPoints',
  'alignment',
  'purchases',
  'training',
] as const;

export function parseCharacterBuild(value: unknown): CharacterBuild | null {
  // `multiclass` (phase 14) and `levelOrder` (level-up) are optional: older builds stay as they were
  const required = BUILD_KEYS.filter((key) => !(OPTIONAL_BUILD_KEYS as readonly string[]).includes(key));
  if (!isObject(value) || !hasKeys(value, BUILD_KEYS, required)) return null;
  if (value.version !== BUILD_VERSION || !isInt(value.level, MIN_LEVEL, MAX_LEVEL)) return null;
  if (!isRefOrNull(value.class, 'class') || !isRefOrNull(value.background, 'background') || !isRefOrNull(value.species, 'species')) {
    return null;
  }
  const abilities = parseAbilities(value.abilities);
  const backgroundBonus = parseBackgroundBonus(value.backgroundBonus);
  const choices = parseChoices(value.choices);
  const hitPoints = parseHitPoints(value.hitPoints);
  const purchases = parsePurchases(value.purchases);
  const alignment = value.alignment === null || oneOf(ALIGNMENTS, value.alignment) ? value.alignment : undefined;
  if (abilities === undefined || !backgroundBonus || !choices || !hitPoints || !purchases || alignment === undefined) return null;
  const multiclass = value.multiclass === undefined ? undefined : parseMulticlass(value.multiclass);
  if (multiclass === null) return null;
  const levelOrder = value.levelOrder === undefined ? undefined : parseLevelOrder(value.levelOrder);
  if (levelOrder === null) return null;
  const training = value.training === undefined ? undefined : parseTraining(value.training);
  if (training === null) return null;
  return {
    version: BUILD_VERSION,
    level: value.level,
    class: value.class,
    ...(multiclass ? { multiclass } : {}),
    ...(levelOrder ? { levelOrder } : {}),
    background: value.background,
    species: value.species,
    abilities,
    backgroundBonus,
    choices,
    hitPoints,
    alignment,
    purchases,
    ...(training ? { training } : {}),
  };
}

// ---------------------------------------------------------------------------
// Sections (plan section 6.3)
// ---------------------------------------------------------------------------

/** `sheet`: the rules decisions and the player's notes on the sheet */
export interface CharacterSheetSection {
  version: typeof SECTION_VERSION;
  build: CharacterBuild;
  notes: string;
  /** Kind and name of the campaign content the build names, per lineage (plan section 7.9) */
  references?: CharacterReferences;
  /** Creatures the character owns (companions.ts); absent when none */
  companions?: Companion[];
}

export type { PortraitRef };

/** `card`: what every campaign member sees on the character card */
export interface CharacterCardSection {
  version: typeof SECTION_VERSION;
  name: string;
  portrait: PortraitRef | null;
  /**
   * A painted species portrait from the default artwork (`species-dwarf-2`, plan
   * 20261220 phase 8), shown while no own portrait is uploaded; optional, older
   * cards have none
   */
  art?: string;
  /** Display texts, so members without access to the sheet see class and species */
  classLabel: string;
  speciesLabel: string;
  level: number;
  /** The assistant's part in an NPC, as on campaign content (aiMark.ts); absent without one */
  ai?: AiStage;
}

export const STORY_FIELDS = ['appearance', 'personality', 'ideals', 'bonds', 'flaws', 'backstory', 'secrets'] as const;
export type StoryField = (typeof STORY_FIELDS)[number];

/** Lifestyles of the SRD 5.2.1 lifestyle expenses */
export const LIFESTYLES = ['wretched', 'squalid', 'poor', 'modest', 'comfortable', 'wealthy', 'aristocratic'] as const;
export type Lifestyle = (typeof LIFESTYLES)[number];
/** Short profile texts: physical characteristics and faith */
export const PROFILE_FIELDS = ['age', 'gender', 'height', 'weight', 'eyes', 'hair', 'skin', 'faith'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type CharacterProfile = { [K in ProfileField]?: string } & { lifestyle?: Lifestyle };

/** `story`: backstory and personality; missing fields are empty */
export interface CharacterStorySection {
  version: typeof SECTION_VERSION;
  fields: Record<StoryField, string>;
  /** Physical characteristics, lifestyle and faith; optional, older stories have none */
  profile?: CharacterProfile;
}

const REFERENCE_KIND_SET: ReadonlySet<string> = new Set(['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language']);
const LINEAGE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LANGUAGE = /^[a-z]{2}(-[A-Z]{2})?$/;

/** Kind, name (per language) and optional content id per lineage; null when malformed */
function parseReferences(value: unknown): CharacterReferences | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_REFERENCES) return null;
  const result: CharacterReferences = {};
  for (const [lineage, entry] of entries) {
    if (!LINEAGE.test(lineage) || !isObject(entry) || !hasKeys(entry, ['kind', 'name', 'contentId'], ['kind', 'name'])) return null;
    if (typeof entry.kind !== 'string' || !REFERENCE_KIND_SET.has(entry.kind)) return null;
    if (!isObject(entry.name)) return null;
    const names = Object.entries(entry.name);
    if (names.length > 10 || !names.every(([lang, text]) => LANGUAGE.test(lang) && isText(text, LIMITS.name))) return null;
    if (entry.contentId !== undefined && (typeof entry.contentId !== 'string' || !LINEAGE.test(entry.contentId))) return null;
    result[lineage] = {
      kind: entry.kind as ContentKind,
      name: Object.fromEntries(names) as Record<string, string>,
      ...(entry.contentId !== undefined ? { contentId: entry.contentId as string } : {}),
    };
  }
  return result;
}

/** The notes on the sheet; null when malformed */
export const parseNotes = (value: unknown): string | null => (isText(value, LIMITS.notes, true) ? value : null);

export function parseCharacterSheet(value: unknown): CharacterSheetSection | null {
  if (!isObject(value) || !hasKeys(value, ['version', 'build', 'notes', 'references', 'companions'], ['version', 'build', 'notes'])) return null;
  if (value.version !== SECTION_VERSION || !isText(value.notes, LIMITS.notes, true)) return null;
  const build = parseCharacterBuild(value.build);
  if (!build) return null;
  const references = value.references === undefined ? undefined : parseReferences(value.references);
  if (references === null) return null;
  // An empty list is stored as no list, so the approval hash doesn't depend on it
  const companions = value.companions === undefined ? undefined : parseCompanions(value.companions);
  if (companions === null || (companions !== undefined && companions.length === 0)) return null;
  return {
    version: SECTION_VERSION,
    build,
    notes: value.notes,
    ...(references ? { references } : {}),
    ...(companions ? { companions } : {}),
  };
}

/** Ids of painted species portraits: `species-<name>` with an optional variant number */
const PORTRAIT_ART = /^species-[a-z]+(-[a-z]+)?(-[23])?$/;

export function parseCharacterCard(value: unknown): CharacterCardSection | null {
  const keys = ['version', 'name', 'portrait', 'classLabel', 'speciesLabel', 'level'];
  if (!isObject(value) || !hasKeys(value, [...keys, 'art', 'ai'], keys)) return null;
  const mark = readAiMark(value.ai);
  if (!mark) return null;
  if (value.art !== undefined && (typeof value.art !== 'string' || value.art.length > LIMITS.portraitArt || !PORTRAIT_ART.test(value.art))) return null;
  if (value.version !== SECTION_VERSION || !isInt(value.level, MIN_LEVEL, MAX_LEVEL)) return null;
  if (!isText(value.name, LIMITS.name) || value.name.trim().length === 0) return null;
  if (!isText(value.classLabel, LIMITS.label) || !isText(value.speciesLabel, LIMITS.label)) return null;
  let portrait: CharacterCardSection['portrait'] = null;
  if (value.portrait !== null) {
    portrait = parsePortraitRef(value.portrait);
    if (!portrait) return null;
  }
  return {
    version: SECTION_VERSION,
    name: value.name,
    portrait,
    classLabel: value.classLabel,
    speciesLabel: value.speciesLabel,
    level: value.level,
    ...(typeof value.art === 'string' ? { art: value.art } : {}),
    ...mark,
  };
}

/** Profile with only non-empty texts; null when malformed */
export function parseCharacterProfile(value: unknown): CharacterProfile | null {
  if (!isObject(value) || !hasKeys(value, [...PROFILE_FIELDS, 'lifestyle'], [])) return null;
  const profile: CharacterProfile = {};
  if (value.lifestyle !== undefined) {
    if (!oneOf(LIFESTYLES, value.lifestyle)) return null;
    profile.lifestyle = value.lifestyle;
  }
  for (const field of PROFILE_FIELDS) {
    const text = value[field];
    if (text === undefined) continue;
    if (!isText(text, LIMITS.profileField)) return null;
    if (text.trim()) profile[field] = text;
  }
  return profile;
}

/** True when the profile holds no lifestyle and no text */
export const isEmptyProfile = (profile: CharacterProfile | undefined): boolean =>
  !profile || (!profile.lifestyle && PROFILE_FIELDS.every((field) => !profile[field]?.trim()));

export function parseCharacterStory(value: unknown): CharacterStorySection | null {
  if (!isObject(value) || !hasKeys(value, ['version', 'fields', 'profile'], ['version', 'fields'])) return null;
  if (value.version !== SECTION_VERSION || !isObject(value.fields) || !hasKeys(value.fields, STORY_FIELDS, [])) return null;
  const fields = {} as Record<StoryField, string>;
  for (const field of STORY_FIELDS) {
    const text = value.fields[field] ?? '';
    if (!isText(text, LIMITS.storyField, true)) return null;
    fields[field] = text;
  }
  if (value.profile === undefined) return { version: SECTION_VERSION, fields };
  const profile = parseCharacterProfile(value.profile);
  if (!profile) return null;
  return isEmptyProfile(profile) ? { version: SECTION_VERSION, fields } : { version: SECTION_VERSION, fields, profile };
}
