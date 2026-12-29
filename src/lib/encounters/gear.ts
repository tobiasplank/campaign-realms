/**
 * Gear of SRD stat blocks as items (encounter overhaul, phase E2). SRD
 * 5.2.1 lists gear by English name ("Leather Armor, Scimitar, Shield,
 * Shortbow"); the slugs of the SRD items come from the same names, so the
 * words are matched against the slugs: item names reach the browser only in
 * the reader's language. Counts in brackets
 * ("Javelins (6)") and plurals are understood. Natural weapons are never
 * gear. Words without an item stay unmatched and are returned as text.
 *
 * Creatures of a campaign often stand there in German only (the editor
 * stores the language of the page): their lines are matched against the
 * German item names, which a German page has.
 */
import type { LocalizedText } from '../srd/content';
import type { LootLine } from './prepared';

/** Gear words the SRD uses without an item of that name */
const ALIASES: Readonly<Record<string, string>> = {
  'holy-symbol': 'amulet',
};

/** The same for German, as `wordsOf` writes them */
const GERMAN_ALIASES: Readonly<Record<string, string>> = {
  'heiliges symbol': 'amulet',
};

/** "Thieves’ Tools" as the items name it: `thieves-tools` */
export const slugOf = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The SRD items among those of the campaign, by slug */
export const srdItemSlugs = (items: readonly { slug?: string }[]): ReadonlySet<string> => new Set(items.flatMap((item) => item.slug ?? []));

/** Umlauts folded, because plurals change them ("Hammer", "Hämmer") */
const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .replace(/[’'`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A German word with and without its ending: "leichter" and "leichte", "Speere" and "Speer" */
const formsOf = (word: string): string[] => [word, ...['er', 'es', 'en', 'e', 'n', 's'].flatMap((end) => (word.endsWith(end) && word.length - end.length > 3 ? [word.slice(0, -end.length)] : []))];
const sameWord = (a: string, b: string): boolean => formsOf(a).some((form) => formsOf(b).includes(form));
const sameWords = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((word, index) => sameWord(word, b[index]));

/** The SRD items by slug, which is their English name, and by their names in the languages this page has */
export interface ItemWords {
  has: (slug: string) => boolean;
  /** Languages stat blocks can be read in */
  reads: (lang: string) => boolean;
  /** The item a German word names */
  named: (word: string) => string | null;
  /** Whether a German name of an attack speaks of the item: "Krummsäbel", "Ritualsichel", "Leichter Hammer" */
  speaksOf: (name: string, slug: string) => boolean;
}

export function itemWords(items: Iterable<{ slug?: string; name: LocalizedText }>): ItemWords {
  const slugs = new Set<string>();
  const german = new Map<string, string[]>();
  for (const { slug, name } of items) {
    if (!slug) continue;
    slugs.add(slug);
    if (name.de) german.set(slug, wordsOf(name.de));
  }
  const named = (word: string): string | null => {
    const words = wordsOf(word);
    if (words.length === 0) return null;
    const alias = GERMAN_ALIASES[words.join(' ')];
    if (alias && slugs.has(alias)) return alias;
    const joined = words.join(' ');
    const exact = [...german].find(([, name]) => name.join(' ') === joined);
    return (exact ?? [...german].find(([, name]) => sameWords(name, words)))?.[0] ?? null;
  };
  return {
    has: (slug) => slugs.has(slug),
    reads: (lang) => lang === 'en' || (lang === 'de' && german.size > 0),
    named,
    speaksOf: (text, slug) => {
      const name = german.get(slug);
      const words = wordsOf(text);
      if (!name || words.length < name.length) return false;
      if (sameWords(words.slice(-name.length), name) || sameWords(words.slice(0, name.length), name)) return true;
      // One word made of two: "Ritualsichel". "Wurfspeer" is an item of its own and no Speer
      return name.length === 1 && named(text) === null && words[words.length - 1].endsWith(name[0]);
    },
  };
}

export interface GearMatch {
  lines: LootLine[];
  /** Parts of the gear text without an item */
  unmatched: string[];
}

/** Items in an English gear text; `known` are the slugs of the SRD items the campaign has */
export function gearItems(text: string, known: Pick<ReadonlySet<string>, 'has'>): GearMatch {
  const found = new Map<string, number>();
  const unmatched: string[] = [];
  for (const raw of text.split(/[,;]| and /)) {
    const match = /^(.*?)(?:\s*\((\d{1,3})\))?$/.exec(raw.trim());
    const word = match ? slugOf(match[1]) : '';
    // "Shield (0)" in a changed line: the creature has none
    if (!word || Number(match?.[2] ?? 1) === 0) continue;
    const forms = [word, word.replace(/s$/, ''), word.replace(/es$/, '')];
    const slug = [...forms, ...forms.flatMap((form) => ALIASES[form] ?? [])].find((form) => known.has(form));
    if (!slug) {
      unmatched.push(raw.trim());
      continue;
    }
    found.set(slug, (found.get(slug) ?? 0) + (match?.[2] ? Number(match[2]) : 1));
  }
  return { lines: [...found].map(([slug, quantity]) => ({ ref: `srd:item:${slug}`, quantity })), unmatched };
}

/** The same for a German gear text ("Kettenhemd, Speere (3)") */
export function germanGearItems(text: string, items: ItemWords): GearMatch {
  const found = new Map<string, number>();
  const unmatched: string[] = [];
  for (const raw of text.split(/[,;]| und /)) {
    const match = /^(.*?)(?:\s*\((\d{1,3})\))?$/.exec(raw.trim());
    const count = match?.[2] ? Number(match[2]) : 1;
    if (!match?.[1] || count === 0) continue;
    const slug = items.named(match[1]);
    if (slug) found.set(slug, (found.get(slug) ?? 0) + count);
    else unmatched.push(raw.trim());
  }
  return { lines: [...found].map(([slug, quantity]) => ({ ref: `srd:item:${slug}`, quantity })), unmatched };
}
