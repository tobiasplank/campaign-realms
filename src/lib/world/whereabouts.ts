/**
 * Whereabouts of parties and characters (plan
 * 20261220_plan_session_and_sheet_polish.md, phase 6; first built for quest
 * boards in 20261219_plan_ui_feedback_round, F3): payload of campaign content
 * of kind 'whereabouts' (one row per campaign, newest wins, visibility
 * 'party', DM roles write), its strict parser and where a character is.
 *
 * Each party has a place (world node); a character without a party, or one
 * that split off from its party, has a place of its own. The world page and
 * the cockpit edit them (`WhereaboutsEditor`); quests and shops read them to
 * decide which boards and shops are in reach (`placeAudience` in
 * `src/lib/quests/board.ts`). Loading and saving live in `./index`.
 *
 * Every member reads this row, so it never names a place kept for DM roles
 * (hidden links, 2026-12-25): such places stand in a row of kind
 * 'world_secret' of their own shape (`HiddenWhereaboutsPayload`), taken apart
 * and put together in hiddenWhereabouts.ts.
 */
import { isObject, UUID } from '../validate';

export const WHEREABOUTS_VERSION = 1;

/** At most this many parties and characters with a place each */
export const WHEREABOUTS_MAX = 500;

export interface WhereaboutsPayload {
  v: 1;
  /** Place of each party (world node id) */
  parties: Record<string, string>;
  /** Characters with a place of their own: without a party, or split off from it */
  characters: Record<string, string>;
  /** Characters whose own place this reader is not told; they are not where their party is */
  apart?: string[];
}

/** Places players must not know of; only DM roles read this row, one per campaign */
export interface HiddenWhereaboutsPayload {
  v: 1;
  whereabouts: Pick<WhereaboutsPayload, 'parties' | 'characters'>;
}

export const EMPTY_WHEREABOUTS: WhereaboutsPayload = { v: 1, parties: {}, characters: {} };

function placeMap(value: unknown): Record<string, string> | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > WHEREABOUTS_MAX) return null;
  const result: Record<string, string> = {};
  for (const [id, place] of entries) {
    if (!UUID.test(id) || typeof place !== 'string' || !UUID.test(place)) return null;
    result[id.toLowerCase()] = place.toLowerCase();
  }
  return result;
}

export function parseWhereabouts(value: unknown): WhereaboutsPayload | null {
  if (!isObject(value) || value.v !== WHEREABOUTS_VERSION || !Object.keys(value).every((key) => ['v', 'parties', 'characters', 'apart'].includes(key))) return null;
  const parties = placeMap(value.parties);
  const characters = placeMap(value.characters);
  if (!parties || !characters) return null;
  if (value.apart === undefined) return { v: WHEREABOUTS_VERSION, parties, characters };
  const { apart } = value;
  if (!Array.isArray(apart) || apart.length === 0 || apart.length > WHEREABOUTS_MAX || !apart.every((id): id is string => typeof id === 'string' && UUID.test(id))) return null;
  return { v: WHEREABOUTS_VERSION, parties, characters, apart: apart.map((id) => id.toLowerCase()) };
}

export function parseHiddenWhereabouts(value: unknown): HiddenWhereaboutsPayload | null {
  if (!isObject(value) || value.v !== 1 || !Object.keys(value).every((key) => ['v', 'whereabouts'].includes(key))) return null;
  const places = value.whereabouts;
  if (!isObject(places) || !Object.keys(places).every((key) => ['parties', 'characters'].includes(key))) return null;
  const parties = placeMap(places.parties);
  const characters = placeMap(places.characters);
  return parties && characters ? { v: 1, whereabouts: { parties, characters } } : null;
}

/** Active party memberships (from the unlock recipients) */
export type Memberships = readonly { partyId: string; characterId: string; status: string }[];

/**
 * Where a character is: its own place, else the place of its (first active)
 * party, else nowhere. Also nowhere when it split off to a place this reader
 * is not told.
 */
export function placeOfCharacter(characterId: string, whereabouts: WhereaboutsPayload, memberships: Memberships): string | null {
  const own = whereabouts.characters[characterId];
  if (own) return own;
  if (whereabouts.apart?.includes(characterId)) return null;
  for (const row of memberships) {
    if (row.status !== 'active' || row.characterId !== characterId) continue;
    const place = whereabouts.parties[row.partyId];
    if (place) return place;
  }
  return null;
}

/** The one place these characters are at; null when they are apart. Who has no place set doesn't count. */
export function sharedPlace(characterIds: readonly string[], whereabouts: WhereaboutsPayload, memberships: Memberships): string | null {
  if (characterIds.some((id) => whereabouts.apart?.includes(id) && !whereabouts.characters[id])) return null;
  const places = new Set(characterIds.flatMap((id) => placeOfCharacter(id, whereabouts, memberships) ?? []));
  const [place] = places;
  return places.size === 1 ? place : null;
}

/** A party's place set or cleared */
export function withPartyPlace(whereabouts: WhereaboutsPayload, partyId: string, worldId: string | null): WhereaboutsPayload {
  const parties = { ...whereabouts.parties };
  if (worldId) parties[partyId] = worldId;
  else delete parties[partyId];
  return { ...whereabouts, parties };
}

/** A character's own place set or cleared (cleared: it follows its party again) */
export function withCharacterPlace(whereabouts: WhereaboutsPayload, characterId: string, worldId: string | null): WhereaboutsPayload {
  const characters = { ...whereabouts.characters };
  if (worldId) characters[characterId] = worldId;
  else delete characters[characterId];
  const { apart: before, ...rest } = whereabouts;
  const apart = before?.filter((id) => id !== characterId) ?? [];
  return { ...rest, characters, ...(apart.length > 0 ? { apart } : {}) };
}
