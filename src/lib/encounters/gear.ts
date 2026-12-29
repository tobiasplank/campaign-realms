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
 * stores the language of the page): `germanGear.ts` reads those.
 */
import type { LootLine } from './prepared';

/** Gear words the SRD uses without an item of that name */
const ALIASES: Readonly<Record<string, string>> = {
  'holy-symbol': 'amulet',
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
