/**
 * Whereabouts at places kept for DM roles (hidden links, 2026-12-25; the same
 * rule as links.ts). The row every member reads names only places its readers
 * may know of; the others stand in a row for DM roles. Without a word a
 * character who split off to such a place would seem to be with its party, so
 * the open row marks it as `apart` and names no place.
 *
 * The open row wins: a place named there counts, whatever the hidden row
 * still says after an interrupted save.
 */
import { keyedRowId } from '../crypto/rowId';
import { splitByReaders, type Split, type VisibilityOf } from './links';
import type { HiddenWhereaboutsPayload, WhereaboutsPayload } from './whereabouts';

export type HiddenPlaces = HiddenWhereaboutsPayload['whereabouts'];

export const NO_PLACES: HiddenPlaces = { parties: {}, characters: {} };

const PARTY = 'p:';
const CHARACTER = 'c:';

/** One link per party and character */
const linksOf = ({ parties, characters }: HiddenPlaces): Record<string, string | null> =>
  Object.fromEntries([...Object.entries(parties).map(([id, place]) => [`${PARTY}${id}`, place]), ...Object.entries(characters).map(([id, place]) => [`${CHARACTER}${id}`, place])]);

function placesOf(links: Record<string, string | null>): HiddenPlaces {
  const under = (prefix: string) =>
    Object.fromEntries(Object.entries(links).flatMap(([key, place]) => (place && key.startsWith(prefix) ? [[key.slice(prefix.length), place]] : [])));
  return { parties: under(PARTY), characters: under(CHARACTER) };
}

export interface SplitWhereabouts {
  open: WhereaboutsPayload;
  hidden: HiddenPlaces;
}

/** `stored`: the open row as it is on the server; null while there is none */
export function splitWhereabouts(whereabouts: HiddenPlaces, stored: HiddenPlaces | null, visibilityOf: VisibilityOf): SplitWhereabouts {
  const links = linksOf(whereabouts);
  const split: Split<Record<string, string | null>> = splitByReaders(Object.keys(links), links, stored && linksOf(stored), visibilityOf);
  const hidden = placesOf(split.hidden);
  const apart = Object.keys(hidden.characters).sort();
  return { open: { v: 1, ...placesOf(split.open), ...(apart.length > 0 ? { apart } : {}) }, hidden };
}

/** Whereabouts as DM roles see them; who is apart without a known place stays marked */
export function mergeWhereabouts({ apart: marked, ...open }: WhereaboutsPayload, hidden: HiddenPlaces): WhereaboutsPayload {
  const characters = { ...hidden.characters, ...open.characters };
  const apart = marked?.filter((id) => !characters[id]) ?? [];
  return { v: 1, parties: { ...hidden.parties, ...open.parties }, characters, ...(apart.length > 0 ? { apart } : {}) };
}

const samePlaceMap = (a: Record<string, string>, b: Record<string, string>): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, place]) => b[id] === place);

export const samePlaces = (a: HiddenPlaces, b: HiddenPlaces): boolean => samePlaceMap(a.parties, b.parties) && samePlaceMap(a.characters, b.characters);

export const sameWhereabouts = (a: WhereaboutsPayload, b: WhereaboutsPayload): boolean =>
  samePlaces(a, b) && [...(a.apart ?? [])].sort().join() === [...(b.apart ?? [])].sort().join();

/** Id of a new row, open or hidden: two browsers that create it at the same time write the same one */
export const whereaboutsRowId = (campaignId: string, which: 'open' | 'hidden', dmKey: Uint8Array): Promise<string> => keyedRowId(`whereabouts-${which}`, campaignId, campaignId, dmKey);
