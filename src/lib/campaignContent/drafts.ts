/**
 * Form state of the content wizards (phase 10.4) and its conversion to and
 * from payloads. A wizard edits content in one language: the user's, or
 * for existing content the language it was written in. Texts are plain
 * strings in the form and become `{ [lang]: text }` in the payload; blank
 * optional texts are left out, because the schema requires every text to
 * carry the payload's languages.
 */
import { localize, type LocalizedText } from '../srd/content';
import {
  ABILITIES,
  MONSTER_DETAILS,
  MONSTER_SECTIONS,
  SPEED_MODES,
  type Ability,
  type Alignment,
  type ArmorTraining,
  type Condition,
  type CreatureType,
  type DamageType,
  type ItemData,
  type ItemRarity,
  type MonsterData,
  type MonsterDetail,
  type MonsterSection,
  type CommonerGmData,
  type CommonerProfileData,
  type Size,
  type SpeedMode,
  type SpellComponent,
  type SpellData,
  type SpellSchool,
  type WeaponCategory,
  type WeaponMastery,
  type WeaponProperty,
} from '../srd/schema';
import type { EntryPayload } from './payload';
import {
  defenseLine,
  parseDefenseLine,
  parseReferenceLine,
  referenceLine,
  typeLineOf,
  typeLineTags,
  type DefenseLine,
  type ReferenceLine,
} from '../srd/statBlockText';
import { parseCharacterBuild } from '../rules/srd521/parse';
import type { CharacterBuild } from '../rules/srd521/types';
import type { RepairMaterial } from '../rules/srd521/repair';

// ---------------------------------------------------------------------------
// Rules tables
// ---------------------------------------------------------------------------

/** Challenge ratings in order, as stored (fractions as decimals) */
export const CHALLENGE_RATINGS = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)] as const;

const XP_BY_CR: Record<number, number> = {
  0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900,
  11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000,
  22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000,
};

/** XP and proficiency bonus of a challenge rating (SRD 5.2.1, "Monsters") */
export function challengeDefaults(cr: number): { xp: number; proficiencyBonus: number } {
  return { xp: XP_BY_CR[cr] ?? 0, proficiencyBonus: cr < 5 ? 2 : Math.min(9, Math.floor((cr - 1) / 4) + 2) };
}

export const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);

/** "18d12+126": average of the dice plus the modifier, rounded down; null if not hit dice */
export function averageOfDice(formula: string): number | null {
  const match = formula.replace(/\s+/g, '').match(/^([1-9][0-9]?)d(4|6|8|10|12|20)([+-][0-9]{1,3})?$/);
  if (!match) return null;
  const [, count, sides, modifier] = match;
  return Math.max(1, Math.floor((Number(count) * (Number(sides) + 1)) / 2) + Number(modifier ?? 0));
}

/** Speed words per language; other languages use English */
const SPEED_WORDS: Record<string, { unit: (feet: number) => string; modes: Record<SpeedMode, string>; hover: string }> = {
  en: { unit: (feet) => `${feet} ft.`, modes: { burrow: 'Burrow', climb: 'Climb', fly: 'Fly', swim: 'Swim' }, hover: 'hover' },
  // The German SRD converts 5 feet to 1.5 metres
  de: {
    unit: (feet) => `${String(Math.round(feet * 3) / 10).replace('.', ',')} m`,
    modes: { burrow: 'Graben', climb: 'Klettern', fly: 'Fliegen', swim: 'Schwimmen' },
    hover: 'Schweben',
  },
};

/** The printed speed line ("30 ft., Fly 60 ft. (hover)", "9 m, Fliegen 18 m (Schweben)") */
export function speedLine(speed: MonsterData['speed'], lang: string): string {
  const words = SPEED_WORDS[lang] ?? SPEED_WORDS.en;
  const parts = [words.unit(speed.walk)];
  // Both PDFs sort the modes alphabetically in their own language
  const modes = [...SPEED_MODES].sort((a, b) => words.modes[a].localeCompare(words.modes[b], lang));
  for (const mode of modes) {
    const value = speed[mode];
    if (value === undefined) continue;
    parts.push(`${words.modes[mode]} ${words.unit(value)}${mode === 'fly' && speed.hover ? ` (${words.hover})` : ''}`);
  }
  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------

/** The text of `value` in `lang`, falling back to any language (templates) */
export const textIn = (value: LocalizedText | undefined, lang: string): string => (value ? localize(value, lang, ['en']) : '');

export const wrap = (text: string, lang: string): LocalizedText => ({ [lang]: text.trim() });

/** A localized text, or nothing when blank */
export const optional = (text: string, lang: string): LocalizedText | undefined => (text.trim() ? wrap(text, lang) : undefined);

/** The language an existing payload was written in */
export const payloadLanguage = (payload: Pick<EntryPayload, 'name'>, preferred: string): string =>
  Object.hasOwn(payload.name, preferred) ? preferred : (Object.keys(payload.name)[0] ?? preferred);

// ---------------------------------------------------------------------------
// Creatures (and commoner stat blocks)
// ---------------------------------------------------------------------------

export interface EntryForm {
  name: string;
  text: string;
}

/** Detail lines generated from structured values (phase F7) */
export const GENERATED_DETAILS = ['resistances', 'vulnerabilities', 'immunities', 'languages', 'gear'] as const satisfies readonly MonsterDetail[];
export type GeneratedDetail = (typeof GENERATED_DETAILS)[number];

export interface CreatureForm {
  sizes: Size[];
  creatureType: CreatureType;
  swarmOf: Size | null;
  alignment: Alignment;
  /** Tags in parentheses of the type line ("Devil") */
  typeTags: string;
  /** The printed type line; follows size, type, tags and alignment until the DM edits it */
  typeLine: string;
  typeLineEdited: boolean;
  armorClass: number;
  initiative: number;
  hitPointsFormula: string;
  hitPointsAverage: number;
  speed: { walk: number; hover: boolean } & Record<SpeedMode, number | null>;
  /** The printed speed line follows the numbers until the DM edits it */
  speedText: string;
  speedTextEdited: boolean;
  abilities: Record<Ability, { score: number; save: number }>;
  /** Printed detail lines; the generated ones follow the values below until the DM edits them */
  details: Record<MonsterDetail, string>;
  detailsEdited: Record<GeneratedDetail, boolean>;
  defenses: { resistances: DamageType[]; vulnerabilities: DamageType[]; immunities: DamageType[]; conditionImmunities: Condition[] };
  /** SRD slugs or campaign references */
  languages: string[];
  gear: string[];
  passivePerception: number;
  challengeRating: number;
  xp: number;
  xpLair: number | null;
  proficiencyBonus: number;
  sections: Record<MonsterSection, { intro: string; entries: EntryForm[] }>;
}

/**
 * Names of the languages and items a stat block references, in the
 * content's language, and the way back from a printed name (SRD templates
 * carry only the text).
 */
export interface StatBlockNames {
  name(ref: string): string | null;
  find(line: ReferenceLine, name: string): string | null;
}

export const NO_STAT_BLOCK_NAMES: StatBlockNames = { name: () => null, find: () => null };

const blankDefenses = (): CreatureForm['defenses'] => ({ resistances: [], vulnerabilities: [], immunities: [], conditionImmunities: [] });
const notEdited = (): CreatureForm['detailsEdited'] => Object.fromEntries(GENERATED_DETAILS.map((key) => [key, false])) as CreatureForm['detailsEdited'];

const isDefenseLine = (detail: GeneratedDetail): detail is DefenseLine => detail !== 'languages' && detail !== 'gear';

/** The generated text of a detail line */
export function generatedDetail(form: CreatureForm, detail: GeneratedDetail, lang: string, names: StatBlockNames): string {
  if (isDefenseLine(detail)) return defenseLine(detail, form.defenses, lang);
  return referenceLine(detail, form[detail], names.name, lang);
}

export const generatedTypeLine = (form: CreatureForm, lang: string): string =>
  typeLineOf({ sizes: form.sizes, creatureType: form.creatureType, swarmOf: form.swarmOf, tags: form.typeTags, alignment: form.alignment }, lang);

/** The form with every line the DM has not edited regenerated from its values */
export function syncCreature(form: CreatureForm, lang: string, names: StatBlockNames): CreatureForm {
  const details = { ...form.details };
  for (const detail of GENERATED_DETAILS) if (!form.detailsEdited[detail]) details[detail] = generatedDetail(form, detail, lang, names);
  return { ...form, typeLine: form.typeLineEdited ? form.typeLine : generatedTypeLine(form, lang), details };
}

const emptySections = (): CreatureForm['sections'] =>
  Object.fromEntries(MONSTER_SECTIONS.map((key) => [key, { intro: '', entries: [] }])) as unknown as CreatureForm['sections'];

export function blankCreature(lang: string): CreatureForm {
  const speed = { walk: 30, hover: false, burrow: null, climb: null, fly: null, swim: null };
  const form: CreatureForm = {
    sizes: ['medium'],
    creatureType: 'humanoid',
    swarmOf: null,
    alignment: 'neutral',
    typeTags: '',
    typeLine: '',
    typeLineEdited: false,
    armorClass: 10,
    initiative: 0,
    hitPointsFormula: '2d8',
    hitPointsAverage: 9,
    speed,
    speedText: speedLine({ walk: 30 }, lang),
    speedTextEdited: false,
    abilities: Object.fromEntries(ABILITIES.map((ability) => [ability, { score: 10, save: 0 }])) as CreatureForm['abilities'],
    details: Object.fromEntries(MONSTER_DETAILS.map((key) => [key, ''])) as CreatureForm['details'],
    detailsEdited: notEdited(),
    defenses: blankDefenses(),
    languages: [],
    gear: [],
    passivePerception: 10,
    challengeRating: 0,
    ...challengeDefaults(0),
    xpLair: null,
    sections: emptySections(),
  };
  return syncCreature(form, lang, NO_STAT_BLOCK_NAMES);
}

/**
 * Structured values of a stat block: stored ones, or read from the printed
 * lines of SRD templates and older content where every part names a known
 * key or entry.
 */
function structuredValues(data: MonsterData, lang: string, names: StatBlockNames) {
  let defenses = blankDefenses();
  if (data.defenses) {
    defenses = { ...defenses, ...Object.fromEntries(Object.entries(data.defenses).map(([key, list]) => [key, [...list]])) };
  } else {
    for (const line of ['resistances', 'vulnerabilities', 'immunities'] as const) {
      const text = textIn(data.details[line], lang);
      const parsed = text ? parseDefenseLine(line, text, lang) : null;
      if (parsed) defenses = { ...defenses, ...Object.fromEntries(Object.entries(parsed).map(([key, list]) => [key, [...list]])) };
    }
  }
  const refs = (line: ReferenceLine): string[] => {
    const stored = data[line];
    if (stored) return [...stored];
    const text = textIn(data.details[line], lang);
    return (text ? parseReferenceLine(line, text, (name) => names.find(line, name), lang) : null) ?? [];
  };
  return { defenses, languages: refs('languages'), gear: refs('gear') };
}

export function creatureFromMonster(data: MonsterData, lang: string, names: StatBlockNames = NO_STAT_BLOCK_NAMES): CreatureForm {
  const sections = emptySections();
  for (const key of MONSTER_SECTIONS) {
    const section = data.sections[key];
    if (!section) continue;
    sections[key] = {
      intro: textIn(section.intro, lang),
      entries: section.entries.map((entry) => ({ name: textIn(entry.name, lang), text: textIn(entry.text, lang) })),
    };
  }
  const speedText = textIn(data.speedText, lang);
  const typeLine = textIn(data.typeLine, lang);
  const typeTags = typeLineTags(typeLine);
  const generatedLine = typeLineOf({ sizes: data.sizes, creatureType: data.creatureType, swarmOf: data.swarmOf, tags: typeTags, alignment: data.alignment }, lang);
  const details = Object.fromEntries(MONSTER_DETAILS.map((key) => [key, textIn(data.details[key], lang)])) as CreatureForm['details'];
  const values = structuredValues(data, lang, names);
  const form: CreatureForm = {
    sizes: [...data.sizes],
    creatureType: data.creatureType,
    swarmOf: data.swarmOf ?? null,
    alignment: data.alignment,
    typeTags,
    typeLine,
    // Older content and some templates print more than the parts ("Medium Humanoid (Any Race)")
    typeLineEdited: typeLine !== generatedLine,
    armorClass: data.armorClass,
    initiative: data.initiative,
    hitPointsFormula: data.hitPoints.formula,
    hitPointsAverage: data.hitPoints.average,
    speed: {
      walk: data.speed.walk,
      hover: data.speed.hover === true,
      ...(Object.fromEntries(SPEED_MODES.map((mode) => [mode, data.speed[mode] ?? null])) as Record<SpeedMode, number | null>),
    },
    speedText,
    // A template's printed line may say more than the numbers ("bear form only")
    speedTextEdited: speedText !== speedLine(data.speed, lang),
    abilities: Object.fromEntries(ABILITIES.map((ability) => [ability, { ...data.abilities[ability] }])) as CreatureForm['abilities'],
    details,
    detailsEdited: notEdited(),
    ...values,
    passivePerception: data.passivePerception,
    challengeRating: data.challengeRating,
    xp: data.xp,
    xpLair: data.xpLair ?? null,
    proficiencyBonus: data.proficiencyBonus,
    sections,
  };
  // A printed line that says more than its values ("Charmed (with Mind Blank)") stays as written
  for (const detail of GENERATED_DETAILS) {
    const generated = generatedDetail(form, detail, lang, names);
    form.detailsEdited[detail] = details[detail] !== generated && !(details[detail] === '' && detail === 'languages' && form.languages.length === 0);
  }
  return form;
}

/** The structured speed of the form, without empty modes */
export function formSpeed(form: CreatureForm): MonsterData['speed'] {
  const speed: MonsterData['speed'] = { walk: form.speed.walk };
  for (const mode of SPEED_MODES) {
    const value = form.speed[mode];
    if (value !== null) speed[mode] = value;
  }
  if (form.speed.hover && speed.fly !== undefined) speed.hover = true;
  return speed;
}

export function creatureToMonster(form: CreatureForm, lang: string): MonsterData {
  const speed = formSpeed(form);
  const details: MonsterData['details'] = {};
  for (const key of MONSTER_DETAILS) {
    const text = optional(form.details[key], lang);
    if (text) details[key] = text;
  }
  const sections: MonsterData['sections'] = {};
  for (const key of MONSTER_SECTIONS) {
    const entries = form.sections[key].entries
      .filter((entry) => entry.name.trim() || entry.text.trim())
      .map((entry) => ({ name: wrap(entry.name, lang), text: wrap(entry.text, lang) }));
    if (entries.length === 0) continue;
    const intro = optional(form.sections[key].intro, lang);
    sections[key] = intro ? { intro, entries } : { entries };
  }
  const defenses: NonNullable<MonsterData['defenses']> = {};
  for (const key of ['resistances', 'vulnerabilities', 'immunities', 'conditionImmunities'] as const) {
    const list = form.defenses[key];
    if (list.length > 0) (defenses as Record<string, readonly string[]>)[key] = [...list];
  }
  const typeLine = form.typeLineEdited ? form.typeLine : generatedTypeLine(form, lang);
  return {
    sizes: [...form.sizes],
    creatureType: form.creatureType,
    ...(form.swarmOf ? { swarmOf: form.swarmOf } : {}),
    alignment: form.alignment,
    typeLine: wrap(typeLine, lang),
    armorClass: form.armorClass,
    initiative: form.initiative,
    hitPoints: { average: form.hitPointsAverage, formula: form.hitPointsFormula.replace(/\s+/g, '') },
    speed,
    speedText: wrap(form.speedTextEdited ? form.speedText : speedLine(speed, lang), lang),
    abilities: Object.fromEntries(ABILITIES.map((ability) => [ability, { ...form.abilities[ability] }])) as MonsterData['abilities'],
    details,
    ...(Object.keys(defenses).length > 0 ? { defenses } : {}),
    ...(form.languages.length > 0 ? { languages: [...new Set(form.languages)] } : {}),
    ...(form.gear.length > 0 ? { gear: [...new Set(form.gear)] } : {}),
    passivePerception: form.passivePerception,
    challengeRating: form.challengeRating,
    xp: form.xp,
    ...(form.xpLair !== null ? { xpLair: form.xpLair } : {}),
    proficiencyBonus: form.proficiencyBonus,
    sections,
  };
}

// ---------------------------------------------------------------------------
// Spells
// ---------------------------------------------------------------------------

export interface SpellForm {
  level: number;
  school: SpellSchool;
  classes: string[];
  castingTime: string;
  ritual: boolean;
  range: string;
  components: SpellComponent[];
  material: string;
  concentration: boolean;
  duration: string;
}

export const blankSpell = (): SpellForm => ({
  level: 1,
  school: 'evocation',
  classes: [],
  castingTime: '',
  ritual: false,
  range: '',
  components: ['V', 'S'],
  material: '',
  concentration: false,
  duration: '',
});

export const spellFromData = (data: SpellData, lang: string): SpellForm => ({
  level: data.level,
  school: data.school,
  classes: [...data.classes],
  castingTime: textIn(data.castingTime, lang),
  ritual: data.ritual,
  range: textIn(data.range, lang),
  components: [...data.components],
  material: textIn(data.material, lang),
  concentration: data.concentration,
  duration: textIn(data.duration, lang),
});

export function spellToData(form: SpellForm, lang: string): SpellData {
  const components = (['V', 'S', 'M'] as const).filter((component) => form.components.includes(component));
  return {
    level: form.level,
    school: form.school,
    classes: [...form.classes],
    castingTime: wrap(form.castingTime, lang),
    ritual: form.ritual,
    range: wrap(form.range, lang),
    components,
    ...(components.includes('M') ? { material: wrap(form.material, lang) } : {}),
    concentration: form.concentration,
    duration: wrap(form.duration, lang),
  };
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export const ITEM_FORM_KINDS = ['gear', 'weapon', 'armor'] as const;
export type ItemFormKind = (typeof ITEM_FORM_KINDS)[number];

/** Ammunition items of the SRD a weapon with the Ammunition property can use */
export const AMMUNITION_SLUGS = ['arrows', 'bolts', 'firearm-bullets', 'needles', 'sling-bullets'] as const;

export interface ItemForm {
  itemKind: ItemFormKind;
  /** In gold pieces; null when the item has no price */
  costGp: number | null;
  weight: number | null;
  weapon: {
    category: WeaponCategory;
    range: 'melee' | 'ranged';
    dice: string;
    damageType: DamageType;
    properties: WeaponProperty[];
    versatileDice: string;
    normalRange: number;
    longRange: number;
    ammunition: (typeof AMMUNITION_SLUGS)[number];
    mastery: WeaponMastery;
    /** Special rule as printed ("Two-Handed unless mounted") */
    note: string;
  };
  armor: {
    training: ArmorTraining;
    baseArmorClass: number;
    dexterity: 'full' | 'max2' | 'none';
    strength: number | null;
    stealthDisadvantage: boolean;
  };
  magic: boolean;
  rarity: ItemRarity;
  attunement: boolean;
  attunementNote: string;
  /** Item condition house rule (phase L): uses per stage (null: default by category), never wears, repair material */
  durabilityUses: number | null;
  indestructible: boolean;
  material: RepairMaterial | 'auto';
  /** Fields the wizard does not edit, kept from a template or the stored item */
  kept: Pick<ItemData, 'groups' | 'tool' | 'contents' | 'bundle'>;
}

export const blankItem = (): ItemForm => ({
  itemKind: 'gear',
  costGp: null,
  weight: null,
  weapon: {
    category: 'simple',
    range: 'melee',
    dice: '1d6',
    damageType: 'slashing',
    properties: [],
    versatileDice: '1d8',
    normalRange: 20,
    longRange: 60,
    ammunition: 'arrows',
    mastery: 'nick',
    note: '',
  },
  armor: { training: 'light', baseArmorClass: 11, dexterity: 'full', strength: null, stealthDisadvantage: false },
  magic: false,
  rarity: 'uncommon',
  attunement: false,
  attunementNote: '',
  durabilityUses: null,
  indestructible: false,
  material: 'auto',
  kept: {},
});

export function itemFromData(data: ItemData, lang: string): ItemForm {
  const form = blankItem();
  form.itemKind = data.weapon ? 'weapon' : data.armor ? 'armor' : 'gear';
  form.costGp = data.cost !== undefined ? data.cost / 100 : null;
  form.weight = data.weight ?? null;
  form.kept = {
    ...(data.groups ? { groups: [...data.groups] } : {}),
    ...(data.tool ? { tool: { ...data.tool } } : {}),
    ...(data.contents ? { contents: data.contents.map((entry) => ({ ...entry })) } : {}),
    ...(data.bundle ? { bundle: { ...data.bundle } } : {}),
  };
  if (data.weapon) {
    const w = data.weapon;
    form.weapon = {
      category: w.category,
      range: w.range,
      dice: w.damage.dice,
      damageType: w.damage.type,
      properties: [...w.properties],
      versatileDice: w.versatileDice ?? form.weapon.versatileDice,
      normalRange: w.distance?.[0] ?? form.weapon.normalRange,
      longRange: w.distance?.[1] ?? form.weapon.longRange,
      ammunition: (AMMUNITION_SLUGS as readonly string[]).includes(w.ammunition ?? '') ? (w.ammunition as ItemForm['weapon']['ammunition']) : 'arrows',
      mastery: w.mastery,
      note: textIn(w.note, lang),
    };
  }
  if (data.armor) form.armor = { ...data.armor, strength: data.armor.strength ?? null };
  if (data.durability) {
    form.durabilityUses = data.durability.uses ?? null;
    form.indestructible = data.durability.indestructible ?? false;
    form.material = data.durability.material ?? 'auto';
  }
  if (data.magic) {
    form.magic = true;
    form.rarity = data.magic.rarity;
    form.attunement = data.magic.attunement;
    form.attunementNote = textIn(data.magic.attunementNote, lang);
  }
  return form;
}

export function itemToData(form: ItemForm, lang: string): ItemData {
  const data: { -readonly [K in keyof ItemData]: ItemData[K] } = {};
  if (form.costGp !== null) data.cost = Math.round(form.costGp * 100);
  if (form.weight !== null) data.weight = form.weight;
  if (form.kept.groups) data.groups = form.kept.groups;
  if (form.itemKind === 'weapon') {
    const w = form.weapon;
    const ranged = w.properties.includes('thrown') || w.properties.includes('ammunition');
    data.weapon = {
      category: w.category,
      range: w.range,
      damage: { dice: w.dice.replace(/\s+/g, ''), type: w.damageType },
      properties: [...w.properties],
      ...(w.properties.includes('versatile') ? { versatileDice: w.versatileDice.replace(/\s+/g, '') } : {}),
      ...(ranged ? { distance: [w.normalRange, w.longRange] as const } : {}),
      ...(w.properties.includes('ammunition') ? { ammunition: w.ammunition } : {}),
      mastery: w.mastery,
      ...(w.note.trim() ? { note: wrap(w.note, lang) } : {}),
    };
  }
  if (form.itemKind === 'armor') {
    const a = form.armor;
    data.armor = {
      training: a.training,
      baseArmorClass: a.baseArmorClass,
      dexterity: a.dexterity,
      ...(a.strength !== null ? { strength: a.strength } : {}),
      stealthDisadvantage: a.stealthDisadvantage,
    };
  }
  if (form.kept.tool) data.tool = form.kept.tool;
  if (form.kept.contents) data.contents = form.kept.contents;
  if (form.kept.bundle) data.bundle = form.kept.bundle;
  // Wear and repair only apply to weapons and armor
  if (form.itemKind !== 'gear' && (form.durabilityUses !== null || form.indestructible || form.material !== 'auto')) {
    data.durability = {
      ...(form.durabilityUses !== null && !form.indestructible ? { uses: form.durabilityUses } : {}),
      ...(form.indestructible ? { indestructible: true } : {}),
      ...(form.material !== 'auto' ? { material: form.material } : {}),
    };
  }
  if (form.magic) {
    const note = form.attunement ? optional(form.attunementNote, lang) : undefined;
    data.magic = { rarity: form.rarity, attunement: form.attunement, ...(note ? { attunementNote: note } : {}) };
  }
  return data;
}

// ---------------------------------------------------------------------------
// Commoners
// ---------------------------------------------------------------------------

export interface CommonerForm {
  role: string;
  appearance: string;
  /** The profile is visible to the party (otherwise DM roles only) */
  revealed: boolean;
  motives: string;
  secrets: string;
  /** Private DM description */
  gmNotes: string;
  statBlock: CreatureForm | null;
  /** Class levels instead of a stat block (the build format of player characters) */
  build: CharacterBuild | null;
}

export const blankCommoner = (): CommonerForm => ({ role: '', appearance: '', revealed: false, motives: '', secrets: '', gmNotes: '', statBlock: null, build: null });

export function commonerProfileData(form: CommonerForm, lang: string): CommonerProfileData {
  const role = optional(form.role, lang);
  const appearance = optional(form.appearance, lang);
  return { part: 'profile', ...(role ? { role } : {}), ...(appearance ? { appearance } : {}) };
}

export function commonerGmData(form: CommonerForm, profileId: string, lang: string): CommonerGmData {
  const motives = optional(form.motives, lang);
  const secrets = optional(form.secrets, lang);
  return {
    part: 'gm',
    profile: profileId,
    ...(motives ? { motives } : {}),
    ...(secrets ? { secrets } : {}),
    ...(form.statBlock ? { statBlock: creatureToMonster(form.statBlock, lang) } : {}),
    ...(form.build && !form.statBlock ? { build: form.build as unknown as Record<string, unknown> } : {}),
  };
}

export function commonerFromData(
  profile: CommonerProfileData | null,
  gm: CommonerGmData | null,
  gmDescription: LocalizedText | null,
  lang: string,
  names: StatBlockNames = NO_STAT_BLOCK_NAMES,
): CommonerForm {
  return {
    role: textIn(profile?.role, lang),
    appearance: textIn(profile?.appearance, lang),
    revealed: false,
    motives: textIn(gm?.motives, lang),
    secrets: textIn(gm?.secrets, lang),
    gmNotes: textIn(gmDescription ?? undefined, lang),
    statBlock: gm?.statBlock ? creatureFromMonster(gm.statBlock, lang, names) : null,
    build: gm?.build ? parseCharacterBuild(gm.build) : null,
  };
}

/** Payload of an entry in the wizard's language */
export const entryPayload = (lineageId: string, name: string, description: string, data: object, lang: string): EntryPayload => ({
  v: 1,
  lineageId,
  name: wrap(name, lang),
  description: { [lang]: description.trim() },
  data: data as Record<string, unknown>,
});

/** Content kinds with a wizard (phases 10.4 and 10.5) */
export const WIZARD_KINDS = ['commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat'] as const;
export type WizardKind = (typeof WIZARD_KINDS)[number];

/** Kinds a DM can use for player characters (plan section 7.9) */
export const OPTION_WIZARD_KINDS = ['class', 'subclass', 'species', 'background', 'feat'] as const satisfies readonly WizardKind[];

/** SRD kind of a wizard kind's templates and variants (creatures start from monsters); null for commoners */
export const templateKindOf = (kind: WizardKind): Exclude<WizardKind, 'commoner' | 'creature'> | 'monster' | null =>
  kind === 'commoner' ? null : kind === 'creature' ? 'monster' : kind;
