/**
 * "Only for" (wearers.ts) as the sheet, the wizard and the shops show and
 * change it: the words that say whom an item fits, and the Dungeon Master's
 * exception. Apart from the check, which every page with the rules engine loads.
 */
import type { ItemWearers, Size } from '../srd/schema.ts';
import { localize } from '../srd/content.ts';
import { formatMessage } from '../ui/format.ts';
import { WEARER_KINDS } from './wearers.ts';

/** Words of the list (`wearers` in the dictionaries) */
export interface WearerTexts {
  /** Where only certain characters are named; their names stay with the Dungeon Master */
  named: string;
  fields: { species: string; classes: string; backgrounds: string; sizes: string };
}

/**
 * Who it fits: "Dwarf or Goblin", with several fields "Dwarf (species) and Fighter (class)".
 * The names stored with the item count, a player may not know the entry itself.
 */
export function wearersText(wearers: ItemWearers, texts: WearerTexts, sizes: Record<Size, string>, lang: string): string {
  const either = new Intl.ListFormat(lang, { type: 'disjunction' });
  const parts = [
    ...WEARER_KINDS.flatMap((kind) => (wearers[kind] ? [{ kind, names: either.format(wearers[kind].map((entry) => localize(entry.name, lang, ['en']))) }] : [])),
    ...(wearers.sizes ? [{ kind: 'sizes' as const, names: either.format(wearers.sizes.map((size) => sizes[size])) }] : []),
  ];
  if (parts.length === 0) return texts.named;
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts.map(({ kind, names }) => (parts.length > 1 || kind === 'sizes' ? formatMessage(texts.fields[kind], { names }) : names)));
}

/** The item with the character named or no longer named; null when nothing changes or nobody would be left */
export function withNamedWearer(wearers: ItemWearers, id: string, on: boolean): ItemWearers | null {
  const named = wearers.characters ?? [];
  if (named.includes(id) === on) return null;
  const characters = on ? [...named, id] : named.filter((entry) => entry !== id);
  const { characters: _before, ...rest } = wearers;
  // An item for certain characters only keeps an empty list out of storage: without anyone it would fit everybody
  if (characters.length === 0 && Object.keys(rest).length === 0) return null;
  return characters.length > 0 ? { ...rest, characters } : rest;
}
