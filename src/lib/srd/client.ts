/**
 * Browser reads of the SRD routes (audit fix plan WP-21, F-A5-11 and
 * F-A5-12): `/api/srd/names`, `/api/srd/monsters` and
 * `/api/srd/<kind>/<slug>`. Every answer goes through a wire parser, so a
 * view never trusts a response shape with `as`; entry data is checked as
 * JSON here and read by the kind's own parsers where it is used.
 */
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, int, looseObject, narrowed, nullable, num, obj, oneOf, str, type Parser } from '../api/wire';
import { SRD_LIBRARY_KINDS, type SrdIndexEntry } from '../campaignContent/resolve';
import type { MonsterIndexEntry } from '../companions/creatures';
import { CONTENT_KINDS, isSrdData, parseLocalizedText, type ContentKind, type LocalizedText, type SrdData } from './content';
import { parseSrdImage, type SrdImage } from './overrides';
import { SRD_EDITIONS } from './schema';

/** An SRD entry as `/api/srd/<kind>/<slug>` sends it (texts and data cut to the reader's languages) */
export interface SrdEntryResponse {
  kind: ContentKind;
  slug: string;
  name: LocalizedText;
  description: LocalizedText;
  data: SrdData;
  modified?: true;
  image?: SrdImage;
}

export class SrdRequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`SRD request failed (${status})`);
    this.status = status;
  }
}

const srdError: ErrorFactory = (status) => new SrdRequestError(status);

const localizedWire: Parser<LocalizedText> = narrowed(parseLocalizedText);
const dataWire: Parser<SrdData> = narrowed((value) => (isSrdData(value) ? value : null));
const trueWire: Parser<true> = narrowed((value) => (value === true ? true : null));

export const indexEntryWire: Parser<SrdIndexEntry> = obj(
  {
    kind: oneOf(SRD_LIBRARY_KINDS),
    slug: str,
    name: localizedWire,
    facts: obj({}, { level: int, school: str, challengeRating: num, category: str }),
  },
  { modified: trueWire },
);

const monsterWire: Parser<MonsterIndexEntry> = obj(
  { slug: str, name: localizedWire, challengeRating: num, creatureType: nullable(str) },
  { modified: trueWire, edition: oneOf(SRD_EDITIONS) },
);

export const srdEntryWire: Parser<SrdEntryResponse> = obj(
  { kind: oneOf(CONTENT_KINDS), slug: str, name: localizedWire, description: localizedWire, data: dataWire },
  { modified: trueWire, image: narrowed(parseSrdImage) },
);

/**
 * Names and list facts of SRD entries; `withSpecies` adds species
 * (encyclopedia originals); `language` asks for names in that language where
 * the account chose none (the assistant has no browser language)
 */
export async function fetchSrdNames(withSpecies = false, language?: string): Promise<SrdIndexEntry[]> {
  const url = withSpecies ? '/api/srd/names?species=1' : '/api/srd/names';
  const init = language ? { headers: { 'Accept-Language': language } } : undefined;
  return (await fetchWire(url, init, looseObject({ entries: arr(indexEntryWire) }), srdError)).entries;
}

/** The monster index of the companion and encounter pickers */
export async function fetchSrdMonsters(): Promise<MonsterIndexEntry[]> {
  return (await fetchWire('/api/srd/monsters', undefined, looseObject({ monsters: arr(monsterWire) }), srdError)).monsters;
}

/** One SRD entry with its full data */
export async function fetchSrdEntry(kind: string, slug: string): Promise<SrdEntryResponse> {
  const url = `/api/srd/${encodeURIComponent(kind)}/${encodeURIComponent(slug)}`;
  return (await fetchWire(url, undefined, looseObject({ entry: srdEntryWire }), srdError)).entry;
}
