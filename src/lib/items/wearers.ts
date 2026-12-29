/**
 * "Only for" (house rule): a campaign item may name who can equip it, by
 * species, class, background, size or as certain characters. Every filled
 * field must fit, one entry of a field is enough, and the named characters
 * always may. Pocketing, trading and selling stay open to everyone; what is
 * worn already stays on. The Dungeon Master's exception is the character's
 * id among the named ones.
 */
import { parseContentRef } from '../srd/content.ts';
import type { ItemWearers, Size } from '../srd/schema.ts';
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
export const WEARER_KINDS = ['species', 'classes', 'backgrounds'] as const;

/** Whether the character is named itself, so nothing else has to fit */
export const isNamedWearer = (wearers: ItemWearers | undefined, id: string | null): boolean => id !== null && (wearers?.characters ?? []).includes(id);

/** Whether the character fits the item without being named */
export function fitsWearers(wearers: ItemWearers | undefined, wearer: Wearer): boolean {
  if (!wearers) return true;
  const own = { species: wearer.species ? [wearer.species] : [], classes: wearer.classes, backgrounds: wearer.background ? [wearer.background] : [] };
  const asked = WEARER_KINDS.filter((kind) => wearers[kind]);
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

/**
 * Whether the sheet may take armor for worn before the paper doll was used.
 * A line names the revision it came with: if the item was changed since, the
 * character had it before and keeps it on, like anything already worn.
 */
export function assumedWorn(item: ItemLike & { ref: string }, held: string, wearer: Wearer): boolean {
  if (mayEquip(item, wearer)) return true;
  const [now, then] = [parseContentRef(item.ref), parseContentRef(held)];
  return now?.source === 'campaign' && then?.source === 'campaign' && then.revision < now.revision;
}
