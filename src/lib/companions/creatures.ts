/**
 * Stat blocks for companions in the browser: the list of SRD monsters
 * (names in every language, for the picker) and single stat blocks, each
 * fetched once per page. Stat blocks are checked with `parseContentData`
 * before use, like rules content.
 */
import type { LocalizedText } from '../srd/content';
import { parseContentData, type MonsterData, type MonsterEdition } from '../srd/schema';
import { fetchSrdEntry, fetchSrdMonsters } from '../srd/client';
import type { SrdImage } from '../srd/overrides';

export interface MonsterIndexEntry {
  slug: string;
  name: Record<string, string>;
  challengeRating: number;
  creatureType: string | null;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
  /** SRD 5.1 creatures (S6) */
  edition?: MonsterEdition;
}

export interface CreatureStatBlock {
  slug: string;
  name: LocalizedText;
  data: MonsterData;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
  /** The entry's picture (phase I1), for encounter pictures */
  image?: SrdImage;
}

let index: Promise<MonsterIndexEntry[]> | null = null;
const blocks = new Map<string, Promise<CreatureStatBlock | null>>();

export function loadMonsterIndex(): Promise<MonsterIndexEntry[]> {
  index ??= fetchSrdMonsters().catch((err) => {
    console.error('[companions] Loading the monster list failed:', err);
    index = null;
    return [];
  });
  return index;
}

export function loadStatBlock(slug: string): Promise<CreatureStatBlock | null> {
  let block = blocks.get(slug);
  if (!block) {
    block = fetchSrdEntry('monster', slug)
      .then((entry) => {
        const data = parseContentData('monster', entry.data);
        return data ? { slug: entry.slug, name: entry.name, data, ...(entry.modified ? { modified: true as const } : {}), ...(entry.image ? { image: entry.image } : {}) } : null;
      })
      .catch((err) => {
        console.error('[companions] Loading a stat block failed:', err);
        blocks.delete(slug);
        return null;
      });
    blocks.set(slug, block);
  }
  return block;
}
