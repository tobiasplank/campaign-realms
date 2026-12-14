/**
 * Gear of SRD stat blocks as items (encounter overhaul, phase E2). SRD
 * 5.2.1 lists gear by English name ("Leather Armor, Scimitar, Shield,
 * Shortbow"); names are matched against the English SRD item names, so the
 * result doesn't depend on the reader's language. Counts in brackets
 * ("Javelins (6)") and plurals are understood. Natural weapons are never
 * gear. Words without an item stay unmatched and are returned as text.
 */
import type { LootLine } from './prepared';

/** Gear words the SRD uses without an item of that name */
const ALIASES: Readonly<Record<string, string>> = {
  'holy symbol': 'amulet',
};

const normalize = (text: string) => text.toLocaleLowerCase('en').replace(/[’'`]/g, "'").replace(/\s+/g, ' ').trim();

export interface GearMatch {
  lines: LootLine[];
  /** Parts of the gear text without an item */
  unmatched: string[];
}

/** Items in an English gear text; `items` are SRD items with their English names */
export function gearItems(text: string, items: readonly { slug: string; name: string }[]): GearMatch {
  const bySlugName = new Map(items.map((item) => [normalize(item.name), item.slug]));
  const known = new Set(items.map((item) => item.slug));
  const found = new Map<string, number>();
  const unmatched: string[] = [];
  for (const raw of text.split(/[,;]| and /)) {
    const match = /^(.*?)(?:\s*\((\d{1,3})\))?$/.exec(raw.trim());
    const name = match ? normalize(match[1]) : '';
    if (!name) continue;
    const alias = ALIASES[name] ?? ALIASES[name.replace(/s$/, '')];
    const slug = bySlugName.get(name) ?? bySlugName.get(name.replace(/s$/, '')) ?? bySlugName.get(name.replace(/es$/, '')) ?? (alias && known.has(alias) ? alias : undefined);
    if (!slug) {
      unmatched.push(raw.trim());
      continue;
    }
    found.set(slug, (found.get(slug) ?? 0) + (match?.[2] ? Number(match[2]) : 1));
  }
  return { lines: [...found].map(([slug, quantity]) => ({ ref: `srd:item:${slug}`, quantity })), unmatched };
}
