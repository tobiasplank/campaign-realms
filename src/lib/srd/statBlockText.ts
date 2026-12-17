/**
 * Printed lines of a stat block generated from its structured values
 * (phase F7): the type line ("Medium Undead (Wizard), Neutral Evil") and
 * the detail lines for defenses, languages and gear. Stat blocks are
 * printed in the language of their content, not the visitor's, so the
 * words follow the SRD PDFs per language (like the speed line in
 * `campaignContent/drafts.ts`); other languages use English.
 */
import { CONDITIONS, DAMAGE_TYPES, SIZES, type Alignment, type Condition, type CreatureType, type DamageType, type MonsterDefenses, type Size } from './schema';

// ---------------------------------------------------------------------------
// Type line
// ---------------------------------------------------------------------------

export interface TypeLineParts {
  sizes: readonly Size[];
  creatureType: CreatureType;
  swarmOf?: Size | null;
  /** Tags in parentheses, in the content's language ("Devil", "Wizard") */
  tags?: string;
  alignment: Alignment;
}

type Gender = 'm' | 'f' | 'n';

interface TypeWords {
  line: (parts: TypeLineParts) => string;
}

const titleCase = (text: string): string => text.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, letter: string) => `${gap === '-' ? ' ' : gap}${letter.toUpperCase()}`);
const capitalize = (text: string): string => (text ? text[0].toUpperCase() + text.slice(1) : text);

const EN_PLURALS: Record<CreatureType, string> = {
  aberration: 'Aberrations',
  beast: 'Beasts',
  celestial: 'Celestials',
  construct: 'Constructs',
  dragon: 'Dragons',
  elemental: 'Elementals',
  fey: 'Fey',
  fiend: 'Fiends',
  giant: 'Giants',
  humanoid: 'Humanoids',
  monstrosity: 'Monstrosities',
  ooze: 'Oozes',
  plant: 'Plants',
  undead: 'Undead',
};

const DE_SIZES: Record<Size, string> = { tiny: 'winzig', small: 'klein', medium: 'mittelgroß', large: 'groß', huge: 'riesig', gargantuan: 'gigantisch' };
const DE_ENDINGS: Record<Gender, string> = { m: 'er', f: 'e', n: 'es' };

/** Noun, its gender, and the genitive plural after "Schwarm winziger ..." */
const DE_TYPES: Record<CreatureType, { noun: string; gender: Gender; swarm: string }> = {
  aberration: { noun: 'Aberration', gender: 'f', swarm: 'Aberrationen' },
  beast: { noun: 'Tier', gender: 'n', swarm: 'Tiere' },
  celestial: { noun: 'celestisches Wesen', gender: 'n', swarm: 'celestischer Wesen' },
  construct: { noun: 'Konstrukt', gender: 'n', swarm: 'Konstrukte' },
  dragon: { noun: 'Drache', gender: 'm', swarm: 'Drachen' },
  elemental: { noun: 'Elementar', gender: 'm', swarm: 'Elementare' },
  fey: { noun: 'Feenwesen', gender: 'n', swarm: 'Feenwesen' },
  fiend: { noun: 'Unhold', gender: 'm', swarm: 'Unholde' },
  giant: { noun: 'Riese', gender: 'm', swarm: 'Riesen' },
  humanoid: { noun: 'Humanoide', gender: 'm', swarm: 'Humanoider' },
  monstrosity: { noun: 'Monstrosität', gender: 'f', swarm: 'Monstrositäten' },
  ooze: { noun: 'Schlick', gender: 'm', swarm: 'Schlicke' },
  plant: { noun: 'Pflanze', gender: 'f', swarm: 'Pflanzen' },
  undead: { noun: 'Untoter', gender: 'm', swarm: 'Untoter' },
};

const DE_ALIGNMENT_WORDS: Record<string, string> = {
  lawful: 'rechtschaffen',
  chaotic: 'chaotisch',
  neutral: 'neutral',
  good: 'gut',
  evil: 'böse',
};

/** Alignments whose printed words don't follow from their key */
const ALIGNMENT_PHRASES: Partial<Record<Alignment, { en: string; de: string }>> = {
  unaligned: { en: 'Unaligned', de: 'gesinnungslos' },
  any: { en: 'Any Alignment', de: 'beliebige Gesinnung' },
  'any-non-good': { en: 'Any Non-Good Alignment', de: 'beliebige nicht gute Gesinnung' },
};

const withTags = (text: string, tags: string | undefined) => (tags?.trim() ? `${text} (${tags.trim()})` : text);

const TYPE_WORDS: Record<string, TypeWords> = {
  en: {
    line: ({ sizes, creatureType, swarmOf, tags, alignment }) => {
      const size = sizes.map((entry) => capitalize(entry)).join(' or ');
      const type = swarmOf ? `Swarm of ${capitalize(swarmOf)} ${EN_PLURALS[creatureType]}` : capitalize(creatureType);
      return `${withTags(`${size} ${type}`, tags)}, ${ALIGNMENT_PHRASES[alignment]?.en ?? titleCase(alignment)}`;
    },
  },
  de: {
    line: ({ sizes, creatureType, swarmOf, tags, alignment }) => {
      const words = DE_TYPES[creatureType];
      const gender: Gender = swarmOf ? 'm' : words.gender;
      // The German SRD names the smaller size first ("Kleiner oder mittelgroßer")
      const ordered = [...sizes].sort((a, b) => SIZES.indexOf(a) - SIZES.indexOf(b));
      const size = ordered.map((entry) => `${DE_SIZES[entry]}${DE_ENDINGS[gender]}`).join(' oder ');
      const type = swarmOf ? `Schwarm ${DE_SIZES[swarmOf]}er ${words.swarm}` : words.noun;
      const aligned = ALIGNMENT_PHRASES[alignment]?.de ?? alignment.split('-').map((word) => DE_ALIGNMENT_WORDS[word] ?? word).join(' ');
      return `${capitalize(withTags(`${size} ${type}`, tags))}, ${aligned}`;
    },
  },
};

/** The printed type line ("Medium or Small Humanoid (Wizard), Neutral") */
export function typeLineOf(parts: TypeLineParts, lang: string): string {
  return (TYPE_WORDS[lang] ?? TYPE_WORDS.en).line(parts);
}

/** The tags of a printed type line ("Devil" from "Large Fiend (Devil), Lawful Evil") */
export function typeLineTags(line: string): string {
  return line.match(/\(([^)]*)\)/)?.[1]?.trim() ?? '';
}

// ---------------------------------------------------------------------------
// Damage types and conditions
// ---------------------------------------------------------------------------

const DE_DAMAGE: Record<DamageType, string> = {
  acid: 'Säure',
  bludgeoning: 'Wucht',
  cold: 'Kälte',
  fire: 'Feuer',
  force: 'Energie',
  lightning: 'Blitz',
  necrotic: 'Nekrotisch',
  piercing: 'Stich',
  poison: 'Gift',
  psychic: 'Psychisch',
  radiant: 'Gleißend',
  slashing: 'Hieb',
  thunder: 'Schall',
};

const DE_CONDITIONS: Record<Condition, string> = {
  blinded: 'Blind',
  charmed: 'Bezaubert',
  deafened: 'Taub',
  exhaustion: 'Erschöpft',
  frightened: 'Verängstigt',
  grappled: 'Gepackt',
  incapacitated: 'Kampfunfähig',
  invisible: 'Unsichtbar',
  paralyzed: 'Gelähmt',
  petrified: 'Versteinert',
  poisoned: 'Vergiftet',
  prone: 'Liegend',
  restrained: 'Festgesetzt',
  stunned: 'Betäubt',
  unconscious: 'Bewusstlos',
};

const english = <T extends string>(keys: readonly T[]) => Object.fromEntries(keys.map((key) => [key, capitalize(key)])) as Record<T, string>;

const DAMAGE_NAMES: Record<string, Record<DamageType, string>> = { en: english(DAMAGE_TYPES), de: DE_DAMAGE };
const CONDITION_NAMES: Record<string, Record<Condition, string>> = { en: english(CONDITIONS), de: DE_CONDITIONS };

/** Names joined in the alphabetical order of the language, as both PDFs print them */
export const sortedList = (names: readonly string[], lang: string): string => [...names].sort((a, b) => a.localeCompare(b, lang)).join(', ');

export const damageTypeName = (type: DamageType, lang: string): string => (DAMAGE_NAMES[lang] ?? DAMAGE_NAMES.en)[type];
export const conditionName = (condition: Condition, lang: string): string => (CONDITION_NAMES[lang] ?? CONDITION_NAMES.en)[condition];

export type DefenseLine = 'resistances' | 'vulnerabilities' | 'immunities';

/** The printed line of a defense ("Poison, Psychic; Charmed, Exhaustion"); empty without values */
export function defenseLine(line: DefenseLine, defenses: MonsterDefenses, lang: string): string {
  const damage = sortedList((defenses[line] ?? []).map((type) => damageTypeName(type, lang)), lang);
  if (line !== 'immunities') return damage;
  const conditions = sortedList((defenses.conditionImmunities ?? []).map((condition) => conditionName(condition, lang)), lang);
  return [damage, conditions].filter(Boolean).join('; ');
}

function keysOf<T extends string>(text: string, names: Record<T, string>): T[] | null {
  const byName = new Map(Object.entries<string>(names).map(([key, name]) => [name.toLowerCase(), key as T]));
  const keys = text
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .map((part) => byName.get(part));
  return keys.every((key) => key !== undefined) ? (keys as T[]) : null;
}

/**
 * The structured values of a printed defense line (SRD templates carry only
 * the text); null when the line says more than the keys ("from magic
 * weapons"), so the wizard keeps the text as written.
 */
export function parseDefenseLine(line: DefenseLine, text: string, lang: string): MonsterDefenses | null {
  const damageNames = DAMAGE_NAMES[lang] ?? DAMAGE_NAMES.en;
  const conditionNames = CONDITION_NAMES[lang] ?? CONDITION_NAMES.en;
  const parts = text.split(';').map((part) => part.trim());
  if (line !== 'immunities') {
    const damage = parts.length === 1 ? keysOf(parts[0], damageNames) : null;
    return damage ? { [line]: damage } : null;
  }
  if (parts.length > 2) return null;
  const damage = parts.length === 2 ? keysOf(parts[0], damageNames) : keysOf(parts[0], damageNames);
  const conditions = parts.length === 2 ? keysOf(parts[1], conditionNames) : damage ? [] : keysOf(parts[0], conditionNames);
  if (parts.length === 2 ? !damage || !conditions : !damage && !conditions) return null;
  return {
    ...(damage && damage.length > 0 ? { immunities: damage } : {}),
    ...(conditions && conditions.length > 0 ? { conditionImmunities: conditions } : {}),
  };
}

// ---------------------------------------------------------------------------
// Languages and gear
// ---------------------------------------------------------------------------

/** What the languages line says for a creature without languages */
const NO_LANGUAGES: Record<string, string> = { en: 'None', de: '−' };

export type ReferenceLine = 'languages' | 'gear';

/**
 * The printed line of referenced entries; references without a name are
 * left out. A creature without languages prints "None"; without gear the
 * line is left out.
 */
export function referenceLine(line: ReferenceLine, refs: readonly string[], nameOf: (ref: string) => string | null, lang: string): string {
  const names = refs.map(nameOf).filter((name): name is string => Boolean(name));
  if (names.length === 0) return line === 'languages' ? (NO_LANGUAGES[lang] ?? NO_LANGUAGES.en) : '';
  return sortedList(names, lang);
}

/** References of a printed line, or null when a part names nothing known */
export function parseReferenceLine(line: ReferenceLine, text: string, find: (name: string) => string | null, lang: string): string[] | null {
  if (line === 'languages' && [NO_LANGUAGES[lang], NO_LANGUAGES.en].includes(text.trim())) return [];
  const parts = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const refs = parts.map(find);
  return refs.every((ref): ref is string => ref !== null) ? [...new Set(refs)] : null;
}
