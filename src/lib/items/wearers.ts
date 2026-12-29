/**
 * "Only for" (house rule): a campaign item may name who can equip it, by
 * species, class, background, size or as certain characters. Every filled
 * field must fit, one entry of a field is enough, and the named characters
 * always may. Pocketing, trading and selling stay open to everyone; what is
 * worn already stays on. The Dungeon Master's exception is the character's
 * id among the named ones.
 */
import type { Size } from '../srd/schema.ts';
import type { ItemWearers } from '../srd/schema.ts';
import { localize, type LocalizedText } from '../srd/content.ts';
import { refKey } from '../rules/srd521/content.ts';
import type { CharacterBuild } from '../rules/srd521/types.ts';
import type { ItemLike } from '../play/equipment.ts';

export interface Wearer {
  /** The character or NPC; null where it isn't known (the named characters then don't count) */
  id: string | null;
  species: string | null;
  background: string | null;
  classes: readonly string[];
  /** Its own size, not a temporary one */
  size: Size | null;
}

export const wearerOf = (build: Pick<CharacterBuild, 'species' | 'background' | 'class' | 'multiclass'>, size: Size | null, id: string | null): Wearer => ({
  id,
  species: build.species,
  background: build.background,
  classes: [build.class, ...(build.multiclass ?? []).map((entry) => entry.class)].filter((ref): ref is string => ref !== null),
  size,
});

/** The fields that name kinds of characters, in the order the texts use */
const KINDS = ['species', 'classes', 'backgrounds'] as const;

/** Whether the character is named itself, so nothing else has to fit */
export const isNamedWearer = (wearers: ItemWearers | undefined, id: string | null): boolean => id !== null && (wearers?.characters ?? []).includes(id);

/** Whether the character fits the item without being named */
export function fitsWearers(wearers: ItemWearers | undefined, wearer: Wearer): boolean {
  if (!wearers) return true;
  const own = { species: wearer.species ? [wearer.species] : [], classes: wearer.classes, backgrounds: wearer.background ? [wearer.background] : [] };
  const asked = KINDS.filter((kind) => wearers[kind]);
  // Only certain characters are named
  if (asked.length === 0 && !wearers.sizes) return !wearers.characters;
  // References are compared without their revision: the item may name an older one
  const kindsFit = asked.every((kind) => {
    const keys = new Set(own[kind].map(refKey));
    return wearers[kind]!.some((entry) => keys.has(refKey(entry.ref)));
  });
  return kindsFit && (!wearers.sizes || (wearer.size !== null && wearers.sizes.includes(wearer.size)));
}

export const mayEquip = (item: ItemLike, wearer: Wearer): boolean => isNamedWearer(item?.data.wearers, wearer.id) || fitsWearers(item?.data.wearers, wearer);

/** Words of the reason (`wearers` in the dictionaries) */
export interface WearerTexts {
  only: string;
  named: string;
  fields: { species: string; classes: string; backgrounds: string; sizes: string };
}

/**
 * "Only for: Dwarf or Goblin", with several fields each under its name. The
 * names stored with the item count, a player may not know the entry itself.
 */
export function wearersText(wearers: ItemWearers, texts: WearerTexts, sizes: Record<Size, string>, lang: string, format: (text: string, values: Record<string, string>) => string): string {
  const either = new Intl.ListFormat(lang, { type: 'disjunction' });
  const parts = [
    ...KINDS.flatMap((kind) => (wearers[kind] ? [{ kind, names: either.format(wearers[kind].map((entry) => localize(entry.name, lang, ['en']))) }] : [])),
    ...(wearers.sizes ? [{ kind: 'sizes' as const, names: either.format(wearers.sizes.map((size) => sizes[size])) }] : []),
  ];
  if (parts.length === 0) return texts.named;
  return format(texts.only, { who: parts.map(({ kind, names }) => (parts.length > 1 || kind === 'sizes' ? format(texts.fields[kind], { names }) : names)).join(' · ') });
}

/** The item with the character named or no longer named; null when nothing changes */
export function withNamedWearer(wearers: ItemWearers, id: string, on: boolean): ItemWearers | null {
  const named = wearers.characters ?? [];
  if (named.includes(id) === on) return null;
  const characters = on ? [...named, id] : named.filter((entry) => entry !== id);
  const { characters: _before, ...rest } = wearers;
  // An item for certain characters only keeps an empty list out of storage: without anyone it would fit everybody
  if (characters.length === 0 && Object.keys(rest).length === 0) return null;
  return characters.length > 0 ? { ...rest, characters } : rest;
}

export type NamedEntry = { ref: string; name: LocalizedText };
