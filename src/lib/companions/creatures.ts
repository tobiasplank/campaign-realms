/**
 * Stat blocks for companions in the browser: the list of SRD monsters
 * (names in every language, for the picker) and single stat blocks, each
 * fetched once per page. Stat blocks are checked with `validateContentData`
 * before use, like rules content.
 */
import type { LocalizedText } from '../srd/content';
import { validateContentData, type MonsterData } from '../srd/schema';

export interface MonsterIndexEntry {
  slug: string;
  name: Record<string, string>;
  challengeRating: number;
  creatureType: string | null;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
}

export interface CreatureStatBlock {
  slug: string;
  name: LocalizedText;
  data: MonsterData;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
}

let index: Promise<MonsterIndexEntry[]> | null = null;
const blocks = new Map<string, Promise<CreatureStatBlock | null>>();

export function loadMonsterIndex(): Promise<MonsterIndexEntry[]> {
  index ??= fetch('/api/srd/monsters', { headers: { Accept: 'application/json' } })
    .then((response) => (response.ok ? (response.json() as Promise<{ monsters?: MonsterIndexEntry[] }>) : { monsters: [] }))
    .then((body) => body.monsters ?? [])
    .catch((err) => {
      console.error('[companions] Loading the monster list failed:', err);
      index = null;
      return [];
    });
  return index;
}

export function loadStatBlock(slug: string): Promise<CreatureStatBlock | null> {
  let block = blocks.get(slug);
  if (!block) {
    block = fetch(`/api/srd/monster/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then(async (response): Promise<{ entry?: { slug: string; name: LocalizedText; data: unknown; modified?: unknown } }> => (response.ok ? response.json() : {}))
      .then(({ entry }) => {
        if (!entry || validateContentData('monster', entry.data, []).length > 0) return null;
        return { slug: entry.slug, name: entry.name, data: entry.data as MonsterData, ...(entry.modified === true ? { modified: true as const } : {}) };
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
