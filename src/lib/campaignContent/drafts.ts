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
  SPELL_DICE,
  type Ability,
  type Alignment,
  type ArmorTraining,
  type Condition,
  type CreatureType,
  type DamageType,
  type ItemData,
  type ItemWearers,
  type ItemRarity,
  type ItemSlot,
  type ConsumeVerb,
  type CurableCondition,
  CURABLE_CONDITIONS,
  type MonsterData,
  type NpcBlock,
  type EntryUse,
  type SrdEdition,
  type MonsterDetail,
  type MonsterSection,
  type CommonerGmData,
  type CommonerProfileData,
  type Size,
  type SpeedMode,
  type SpellComponent,
  type SpellData,
  type SpellFactsData,
  type SpellRepair,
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
import type { SpellFacts } from '../rules/srd521/spellFacts';
import type { RepairMaterial } from '../rules/srd521/repair';
import type { CounterRecharge, MagicItemKind, MaterialGrade } from '../srd/schema';
import { averageOfDice, challengeDefaults } from '../rules/srd521/monsters';
import { recordOf } from '../validate';
import { BUNDLES, pieceOf } from '../items/bundles';

// ---------------------------------------------------------------------------
// Rules tables
// ---------------------------------------------------------------------------

/** Challenge ratings in order, as stored (fractions as decimals) */
export const CHALLENGE_RATINGS = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)] as const;

export { averageOfDice, challengeDefaults };
export { abilityModifier } from '../rules/srd521/abilities';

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
  /** Kept from the stat block, see attackLink */
  item?: string;
  crumbles?: true;
  /** Only in stat blocks of NPCs */
  use?: EntryUse;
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
  /** Kept from an SRD 5.1 stat block, so the copy still names its edition (S6); not editable */
  edition: SrdEdition | null;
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
    edition: null,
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

/** What an attack is made with; no field shows it yet, editing keeps it (plan 20261229_plan_npc_like_characters.md) */
const attackLink = ({ item, crumbles, use }: Pick<EntryForm, 'item' | 'crumbles' | 'use'>): Pick<EntryForm, 'item' | 'crumbles' | 'use'> => ({ ...(item ? { item } : {}), ...(crumbles ? { crumbles } : {}), ...(use ? { use } : {}) });

export function creatureFromMonster(data: NpcBlock, lang: string, names: StatBlockNames = NO_STAT_BLOCK_NAMES): CreatureForm {
  const sections = emptySections();
  for (const key of MONSTER_SECTIONS) {
    const section = data.sections[key];
    if (!section) continue;
    sections[key] = {
      intro: textIn(section.intro, lang),
      entries: section.entries.map((entry) => ({ name: textIn(entry.name, lang), text: textIn(entry.text, lang), ...attackLink(entry) })),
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
    edition: data.edition ?? null,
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

export function creatureToMonster(form: CreatureForm, lang: string): NpcBlock {
  const speed = formSpeed(form);
  const details: MonsterData['details'] = {};
  for (const key of MONSTER_DETAILS) {
    const text = optional(form.details[key], lang);
    if (text) details[key] = text;
  }
  const sections: NpcBlock['sections'] = {};
  for (const key of MONSTER_SECTIONS) {
    const entries = form.sections[key].entries
      .filter((entry) => entry.name.trim() || entry.text.trim())
      .map((entry) => ({ name: wrap(entry.name, lang), text: wrap(entry.text, lang), ...attackLink(entry) }));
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
    ...(form.edition !== null ? { edition: form.edition } : {}),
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
  /** Repair power (house rule item conditions); null for spells that don't repair */
  repair: SpellRepair | null;
  /** Numbers of the spell card; null: read from the spell's text */
  facts: SpellFactsForm | null;
}

/** Stored spell facts while editing: dice stay text until they are valid */
export interface SpellFactsForm {
  roll: 'none' | 'melee' | 'ranged' | 'save';
  saveAbility: Ability;
  half: boolean;
  damage: { dice: string; type: DamageType }[];
  heal: { dice: string; modifier: boolean } | null;
  conditions: Condition[];
  /** Empty: no change with higher slots */
  higherDice: string;
  higherTarget: 'damage' | 'healing';
}

export const blankSpellFacts = (): SpellFactsForm => ({ roll: 'save', saveAbility: 'dex', half: true, damage: [{ dice: '', type: 'fire' }], heal: null, conditions: [], higherDice: '', higherTarget: 'damage' });

export const spellFactsFromData = (facts: SpellFactsData): SpellFactsForm => ({
  roll: facts.attack ?? (facts.save ? 'save' : 'none'),
  saveAbility: facts.save?.ability ?? 'dex',
  half: facts.save?.half ?? false,
  damage: (facts.damage ?? []).map((part) => ({ ...part })),
  heal: facts.heal ? { ...facts.heal } : null,
  conditions: [...(facts.conditions ?? [])],
  higherDice: facts.higher?.dice ?? '',
  higherTarget: facts.higher?.target ?? 'damage',
});

/** What was read from a spell's text as a form to go on with; parts the form can't hold (a fixed amount, an added number) are left out */
export function spellFactsForm(read: SpellFacts): SpellFactsForm {
  const fits = (dice: string) => SPELL_DICE.test(dice);
  return {
    roll: read.attack ?? (read.save ? 'save' : 'none'),
    saveAbility: read.save ?? 'dex',
    half: read.half === true,
    damage: read.damage.filter((part) => fits(part.dice)).map((part) => ({ dice: part.dice, type: part.type ?? 'fire' })),
    heal: read.heal && fits(read.heal.dice) ? { ...read.heal } : null,
    conditions: [...read.conditions],
    higherDice: read.upcast?.kind === 'dice' && fits(read.upcast.dice) ? read.upcast.dice : '',
    higherTarget: read.upcast?.kind === 'dice' ? read.upcast.target : 'damage',
  };
}

/** Stored facts; damage rows without dice are left out */
export function spellFactsToData(form: SpellFactsForm): SpellFactsData {
  const damage = form.damage.filter((part) => part.dice.trim()).map((part) => ({ dice: part.dice.trim(), type: part.type }));
  return {
    ...(form.roll === 'melee' || form.roll === 'ranged' ? { attack: form.roll } : {}),
    ...(form.roll === 'save' ? { save: { ability: form.saveAbility, half: form.half } } : {}),
    ...(damage.length > 0 ? { damage } : {}),
    ...(form.heal ? { heal: { dice: form.heal.dice.trim(), modifier: form.heal.modifier } } : {}),
    ...(form.conditions.length > 0 ? { conditions: [...form.conditions] } : {}),
    ...(form.higherDice.trim() ? { higher: { dice: form.higherDice.trim(), target: form.higherTarget } } : {}),
  };
}

/** Why stored facts can't be saved: dice like 2d6, at least one number */
export function spellFactsProblem(form: SpellFactsForm): 'dice' | 'empty' | null {
  const dice = [...form.damage.map((part) => part.dice.trim()).filter(Boolean), ...(form.heal ? [form.heal.dice.trim()] : []), ...(form.higherDice.trim() ? [form.higherDice.trim()] : [])];
  if (dice.some((value) => !SPELL_DICE.test(value))) return 'dice';
  return Object.keys(spellFactsToData(form)).length === 0 ? 'empty' : null;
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
  repair: null,
  facts: null,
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
  repair: data.repair ? { ...data.repair } : null,
  facts: data.facts ? spellFactsFromData(data.facts) : null,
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
    ...(form.repair ? { repair: { ...form.repair } } : {}),
    ...(form.facts ? { facts: spellFactsToData(form.facts) } : {}),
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
  /** House rule "Only for" (src/lib/items/wearers.ts); null: everyone. Empty while nothing is chosen */
  wearers: ItemWearers | null;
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
  /** SRD magic item category and type words, kept unchanged when a variant of an SRD item is edited */
  magicKind?: MagicItemKind;
  magicType?: LocalizedText;
  /** Magic bonus (0: none): to attack and damage rolls of a magic weapon, to Armor Class while worn (plan 20261217_plan_srd_magic_items.md, M2) */
  bonusWeapon: number;
  bonusArmorClass: number;
  /** The Armor Class bonus counts only without armor and Shield (Bracers of Defense) */
  bonusUnarmored: boolean;
  /** Bonus to saving throws, spell attack rolls and spell save DC (0: none) */
  bonusSaves: number;
  bonusSpellAttack: number;
  bonusSpellDc: number;
  /** Base Armor Class without armor (Robe of the Archmagi: 15; 0: none) */
  unarmoredBase: number;
  /** Edition of an SRD 5.1 item, kept so a variant still names it */
  edition?: SrdEdition;
  /** Item condition house rule (phase L): uses per stage (null: default by category), never wears, repair material */
  durabilityUses: number | null;
  indestructible: boolean;
  material: RepairMaterial | 'auto';
  /** Magic items: charges (none: null) and the spells it casts, at will or for charges */
  chargesMax: number | null;
  chargesRecharge: CounterRecharge;
  /** Charges that come back on the rest ("1d6+1"); empty: all of them */
  chargesRegain: string;
  /** Fixed save DC of its spells; null: the user's own */
  spellSaveDc: number | null;
  itemSpells: { spell: string; atWill: boolean; charges: number; level: number | null }[];
  /** Gear that is a repair material (material rule): what it mends, up to which grade, uses per piece */
  repairsMaterial: RepairMaterial | 'none';
  repairsGrade: MaterialGrade;
  repairsPoints: number;
  /** How gear is used on the sheet (src/lib/items/use.ts): nothing (roleplay), used up, worn or held, or a container */
  useKind: ItemUseKind;
  /** Card category of a stored use, kept where the use kind allows it (a wand worn in the hands is a focus, magic ammunition stays ammunition) */
  useCategory?: ItemUseCategory;
  useVerb: ConsumeVerb;
  /** Healing dice when used up ("1d4"); empty for none */
  useHeal: string;
  /** Doses one item holds (dice, "1d4+1"); empty: used up at once */
  useDoses: string;
  /** Conditions a use ends */
  useCures: CurableCondition[];
  /** Food in pounds and water in gallons it gives when used up (0 for none) */
  useFood: number;
  useWater: number;
  useSlots: ItemSlot[];
  /** Container capacity in pounds */
  useCapacity: number;
  /** Light source: hours of light per item or per filling, and what it burns (none: burns itself, like a Torch) */
  useLightHours: number;
  useLightFuel: (typeof ITEM_LIGHT_FUELS)[number];
  /** Vessel: pints of water it holds */
  useLiquidCapacity: number;
  /** Any gear: pints of liquid the item is (0: none), length in feet (0: counted in pieces) */
  useContains: number;
  useLength: number;
  /** Fields the wizard does not edit, kept from a template or the stored item */
  kept: Pick<ItemData, 'groups' | 'tool' | 'contents' | 'bundle' | 'base'>;
}

export const ITEM_USE_KINDS = ['none', 'consume', 'wear', 'light', 'vessel', 'container'] as const;
/** Fuels a campaign light source can burn: nothing (used up like a Torch) or SRD Oil */
export const ITEM_LIGHT_FUELS = ['none', 'oil'] as const;
const OIL_REF = 'srd:item:oil';
export type ItemUseKind = (typeof ITEM_USE_KINDS)[number];
type ItemUseCategory = NonNullable<ItemData['use']>['category'];
/** Categories a worn item may keep, and the one an item without a use may keep */
const WORN_CATEGORIES: readonly ItemUseCategory[] = ['gear', 'focus', 'clothing'];

export const blankItem = (): ItemForm => ({
  wearers: null,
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
  bonusWeapon: 0,
  bonusArmorClass: 0,
  bonusUnarmored: false,
  bonusSaves: 0,
  bonusSpellAttack: 0,
  bonusSpellDc: 0,
  unarmoredBase: 0,
  durabilityUses: null,
  indestructible: false,
  material: 'auto',
  chargesMax: null,
  chargesRecharge: 'long',
  chargesRegain: '',
  spellSaveDc: null,
  itemSpells: [],
  repairsMaterial: 'none',
  repairsGrade: 'plain',
  repairsPoints: 10,
  useKind: 'none',
  useVerb: 'eat',
  useHeal: '',
  useDoses: '',
  useCures: [],
  useFood: 0,
  useWater: 0,
  useSlots: [],
  useCapacity: 30,
  useLightHours: 1,
  useLightFuel: 'none',
  useLiquidCapacity: 4,
  useContains: 0,
  useLength: 0,
  kept: {},
});

/**
 * Ammunition of the SRD as the template of a new item: weight and price of a
 * whole bundle become those of one piece, because a campaign's own items
 * count by the piece. A variant stands in for the SRD item and keeps the
 * bundle. Values changed by hand stay.
 */
export function itemInPieces(form: ItemForm, template: string, variant: boolean): ItemForm {
  const bundle = Object.hasOwn(BUNDLES, template) ? BUNDLES[template] : null;
  if (!bundle || variant === Boolean(form.kept.bundle)) return form;
  const [from, to] = variant ? [pieceOf(bundle), bundle] : [bundle, pieceOf(bundle)];
  const { bundle: _bundle, ...kept } = form.kept;
  return {
    ...form,
    weight: form.weight === from.weight ? to.weight : form.weight,
    costGp: form.costGp === from.cost / 100 ? to.cost / 100 : form.costGp,
    kept: variant ? { ...kept, bundle: { quantity: bundle.quantity, storage: bundle.storage } } : kept,
  };
}

export function itemFromData(data: ItemData, lang: string): ItemForm {
  const form = blankItem();
  form.itemKind = data.weapon ? 'weapon' : data.armor ? 'armor' : 'gear';
  form.costGp = data.cost !== undefined ? data.cost / 100 : null;
  form.weight = data.weight ?? null;
  if (data.edition) form.edition = data.edition;
  form.kept = {
    ...(data.groups ? { groups: [...data.groups] } : {}),
    ...(data.tool ? { tool: { ...data.tool } } : {}),
    ...(data.contents ? { contents: data.contents.map((entry) => ({ ...entry })) } : {}),
    ...(data.bundle ? { bundle: { ...data.bundle } } : {}),
    ...(data.base ? { base: data.base } : {}),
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
  form.wearers = data.wearers ?? null;
  if (data.durability) {
    form.durabilityUses = data.durability.uses ?? null;
    form.indestructible = data.durability.indestructible ?? false;
    form.material = data.durability.material ?? 'auto';
  }
  if (data.charges) {
    form.chargesMax = data.charges.max;
    form.chargesRecharge = data.charges.recharge;
    form.chargesRegain = data.charges.regain ?? '';
  }
  form.spellSaveDc = data.spellSaveDc ?? null;
  if (data.spells) form.itemSpells = data.spells.map((entry) => ({ spell: entry.spell, atWill: entry.atWill === true, charges: entry.charges ?? 1, level: entry.level ?? null }));
  if (data.repairs) {
    form.repairsMaterial = data.repairs.material;
    form.repairsGrade = data.repairs.grade;
    form.repairsPoints = data.repairs.points;
  }
  if (data.use) {
    const use = data.use;
    form.useKind = use.container ? 'container' : use.light ? 'light' : use.liquid?.capacity ? 'vessel' : use.consume ? 'consume' : use.slots?.length ? 'wear' : 'none';
    if (use.category) form.useCategory = use.category;
    form.useVerb = use.consume?.verb ?? 'eat';
    form.useHeal = use.consume?.heal ?? '';
    form.useDoses = use.consume?.doses ?? '';
    form.useCures = [...(use.consume?.cures ?? [])];
    form.useFood = use.nourish?.food ?? 0;
    form.useWater = use.nourish?.water ?? 0;
    form.useSlots = [...(use.slots ?? [])];
    form.useCapacity = use.container?.capacity ?? 30;
    form.useLightHours = use.light?.hours ?? 1;
    form.useLightFuel = use.light?.fuel === OIL_REF ? 'oil' : 'none';
    form.useLiquidCapacity = use.liquid?.capacity ?? 4;
    form.useContains = use.liquid?.contains ?? 0;
    form.useLength = use.length ?? 0;
  }
  if (data.magic) {
    form.magic = true;
    form.rarity = data.magic.rarity;
    form.attunement = data.magic.attunement;
    form.attunementNote = textIn(data.magic.attunementNote, lang);
    if (data.magic.kind) form.magicKind = data.magic.kind;
    if (data.magic.type) form.magicType = data.magic.type;
    form.bonusWeapon = data.bonus?.weapon ?? 0;
    form.bonusArmorClass = data.bonus?.armorClass ?? 0;
    form.bonusUnarmored = data.bonus?.unarmored === true;
    form.bonusSaves = data.bonus?.saves ?? 0;
    form.bonusSpellAttack = data.bonus?.spellAttack ?? 0;
    form.bonusSpellDc = data.bonus?.spellDc ?? 0;
    form.unarmoredBase = data.bonus?.unarmoredBase ?? 0;
  }
  return form;
}

/**
 * A magic weapon or armor on a mundane base (plan
 * 20261217_plan_srd_magic_items.md, M2): takes the base's weapon or armor
 * data and, when the form has none, its weight; `base` names it. Without a
 * base (`slug` null) the values stay and only the link goes.
 */
/** A weapon bonus fits weapons and magic weapons still without a base (Weapon, +1) */
export const itemTakesWeaponBonus = (form: Pick<ItemForm, 'itemKind' | 'magicKind'>): boolean => form.itemKind === 'weapon' || form.magicKind === 'weapon';

export function withItemBase(form: ItemForm, slug: string | null, data: ItemData | null, lang: string): ItemForm {
  if (!slug || !data || (!data.weapon && !data.armor)) {
    const kept = { ...form.kept };
    delete kept.base;
    return { ...form, kept };
  }
  const from = itemFromData(data, lang);
  return {
    ...form,
    itemKind: data.weapon ? 'weapon' : 'armor',
    weapon: data.weapon ? from.weapon : form.weapon,
    armor: data.armor ? from.armor : form.armor,
    weight: form.weight ?? from.weight,
    kept: { ...form.kept, base: slug },
  };
}

/** Whether an item is worn or held at all, so it can name who may */
export const itemIsWorn = (form: ItemForm): boolean => form.itemKind !== 'gear' || (itemToData({ ...form, wearers: null }, 'en').use?.slots?.length ?? 0) > 0;

export function itemToData(form: ItemForm, lang: string): ItemData {
  const data: { -readonly [K in keyof ItemData]: ItemData[K] } = {};
  if (form.edition) data.edition = form.edition;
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
  // The mundane base stays only while the item is still a weapon or armor
  if (form.kept.base && form.itemKind !== 'gear') data.base = form.kept.base;
  // Wear and repair only apply to weapons and armor
  if (form.itemKind !== 'gear' && (form.durabilityUses !== null || form.indestructible || form.material !== 'auto')) {
    data.durability = {
      ...(form.durabilityUses !== null && !form.indestructible ? { uses: form.durabilityUses } : {}),
      ...(form.indestructible ? { indestructible: true } : {}),
      ...(form.material !== 'auto' ? { material: form.material } : {}),
    };
  }
  // Weapons and armor get their use from the rules data
  if (form.itemKind === 'gear') {
    const heal = form.useHeal.replace(/\s+/g, '');
    const doses = form.useDoses.replace(/\s+/g, '');
    const nourish = { ...(form.useFood > 0 ? { food: form.useFood } : {}), ...(form.useWater > 0 ? { water: form.useWater } : {}) };
    if (form.useKind === 'consume')
      data.use = {
        category: 'consumable',
        consume: { verb: form.useVerb, ...(heal ? { heal } : {}), ...(doses ? { doses } : {}), ...(form.useCures.length > 0 ? { cures: CURABLE_CONDITIONS.filter((condition) => form.useCures.includes(condition)) } : {}) },
        ...(Object.keys(nourish).length > 0 ? { nourish } : {}),
        // Held before it is thrown (a Bead of Force)
        ...(form.useVerb === 'throw' && form.useSlots.length > 0 ? { slots: [...form.useSlots] } : {}),
      };
    if (form.useKind === 'wear' && form.useSlots.length > 0)
      data.use = { category: form.useCategory && WORN_CATEGORIES.includes(form.useCategory) ? form.useCategory : 'gear', slots: [...form.useSlots] };
    if (form.useKind === 'none' && form.useCategory === 'ammunition') data.use = { category: 'ammunition' };
    if (form.useKind === 'container') data.use = { category: 'container', container: { capacity: form.useCapacity }, ...(form.useSlots.length > 0 ? { slots: [...form.useSlots] } : {}) };
    if (form.useKind === 'light')
      data.use = { category: 'light', slots: form.useSlots.length > 0 ? [...form.useSlots] : ['mainHand', 'offHand'], light: { hours: form.useLightHours, ...(form.useLightFuel === 'oil' ? { fuel: OIL_REF } : {}) } };
    if (form.useKind === 'vessel') data.use = { category: 'container', liquid: { capacity: form.useLiquidCapacity }, ...(form.useSlots.length > 0 ? { slots: [...form.useSlots] } : {}) };
    // Measures for every gear item: the liquid it is (a flask of perfume) and its length (rope)
    if (form.useKind !== 'vessel' && form.useContains > 0) data.use = { ...data.use, liquid: { contains: form.useContains } };
    if (form.useLength > 0) data.use = { ...data.use, length: form.useLength };
    if (form.repairsMaterial !== 'none') data.repairs = { material: form.repairsMaterial, grade: form.repairsGrade, points: form.repairsPoints };
  }
  if (form.magic) {
    const note = form.attunement ? optional(form.attunementNote, lang) : undefined;
    data.magic = {
      rarity: form.rarity,
      attunement: form.attunement,
      ...(note ? { attunementNote: note } : {}),
      ...(form.magicKind ? { kind: form.magicKind } : {}),
      ...(form.magicType ? { type: form.magicType } : {}),
    };
    const bonus = {
      ...(itemTakesWeaponBonus(form) && form.bonusWeapon > 0 ? { weapon: form.bonusWeapon } : {}),
      ...(form.bonusArmorClass > 0 ? { armorClass: form.bonusArmorClass, ...(form.bonusUnarmored ? { unarmored: true } : {}) } : {}),
      ...(form.bonusSaves > 0 ? { saves: form.bonusSaves } : {}),
      ...(form.bonusSpellAttack > 0 ? { spellAttack: form.bonusSpellAttack } : {}),
      ...(form.bonusSpellDc > 0 ? { spellDc: form.bonusSpellDc } : {}),
      ...(form.unarmoredBase > 0 ? { unarmoredBase: form.unarmoredBase } : {}),
    };
    if (Object.keys(bonus).length > 0) data.bonus = bonus;
    const regain = form.chargesRegain.replace(/\s+/g, '');
    if (form.chargesMax !== null && form.chargesMax > 0) data.charges = { max: form.chargesMax, recharge: form.chargesRecharge, ...(regain ? { regain } : {}) };
    const spells = form.itemSpells.filter((entry) => entry.spell);
    if (spells.length > 0)
      data.spells = spells.map((entry) => ({
        spell: entry.spell,
        ...(entry.atWill ? { atWill: true } : data.charges ? { charges: Math.max(1, entry.charges) } : {}),
        ...(entry.level !== null ? { level: entry.level } : {}),
      }));
    if (spells.length > 0 && form.spellSaveDc !== null) data.spellSaveDc = form.spellSaveDc;
  }
  // Only what is worn or held can name who may; nothing chosen fits everyone
  if (form.wearers && Object.keys(form.wearers).length > 0 && (data.weapon || data.armor || data.use?.slots?.length)) data.wearers = form.wearers;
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
    ...(form.build && !form.statBlock ? { build: recordOf(form.build) } : {}),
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
  data: recordOf(data),
});

/** Content kinds with a wizard (phases 10.4 and 10.5) */
export const WIZARD_KINDS = ['commoner', 'creature', 'spell', 'item', 'class', 'subclass', 'species', 'background', 'feat', 'language'] as const;
export type WizardKind = (typeof WIZARD_KINDS)[number];

/** SRD kind of a wizard kind's templates and variants (creatures start from monsters); null for commoners */
export const templateKindOf = (kind: WizardKind): Exclude<WizardKind, 'commoner' | 'creature'> | 'monster' | null =>
  kind === 'commoner' ? null : kind === 'creature' ? 'monster' : kind;
