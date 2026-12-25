/**
 * Stat blocks for companions in the browser: the list of SRD monsters
 * (names in every language, for the picker) and the stat blocks, which come
 * in one file the browser keeps (`src/lib/srd/rulesFiles.ts`): a fight with
 * many kinds of monsters asks once, and the next one not at all. Stat blocks
 * are checked with `parseContentData` before use, like rules content.
 */
import type { LocalizedText } from '../srd/content';
import { parseContentData, type MonsterData, type SrdEdition } from '../srd/schema';
import { fetchWire } from '../api/client';
import { arr, looseObject, str } from '../api/wire';
import { fetchSrdMonsters, type SrdEntryResponse } from '../srd/client';
import { readMonsters } from '../srd/rulesFiles';
import type { SrdImage } from '../srd/overrides';

export interface MonsterIndexEntry {
  slug: string;
  name: Record<string, string>;
  challengeRating: number;
  creatureType: string | null;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
  /** Its XP, where they are not those of its challenge rating */
  xp?: number;
  /** The entry's picture (phase I1), for encounter pictures */
  image?: SrdImage;
  /** SRD 5.1 creatures (S6) */
  edition?: SrdEdition;
}

export interface CreatureStatBlock {
  slug: string;
  name: LocalizedText;
  data: MonsterData;
  /** A platform admin changed the entry (audit WP-07) */
  modified?: true;
}

let index: Promise<MonsterIndexEntry[]> | null = null;
/** Stat blocks this page has checked */
const blocks = new Map<string, CreatureStatBlock>();

export function loadMonsterIndex(): Promise<MonsterIndexEntry[]> {
  index ??= fetchSrdMonsters().catch((err) => {
    console.error('[companions] Loading the monster list failed:', err);
    index = null;
    return [];
  });
  return index;
}

/** The monster in the list, which pages have long before a stat block */
export const findMonster = async (slug: string): Promise<MonsterIndexEntry | null> => (await loadMonsterIndex()).find((entry) => entry.slug === slug) ?? null;

/** The stat blocks could not be loaded; whoever asked says so and offers to try again */
export class StatBlocksError extends Error {}

let address: string | null = null;
let file: Promise<ReadonlyMap<string, SrdEntryResponse>> | null = null;

/** A page that may need stat blocks names their file, which saves asking for the address */
export function nameStatBlocks(named: string | null): void {
  address ??= named;
}

const addressAnswer = looseObject({ files: arr(str) });

async function readFile(): Promise<ReadonlyMap<string, SrdEntryResponse>> {
  const from = address ?? (await fetchWire('/api/srd/rules?part=monsters', undefined, addressAnswer, (status) => new Error(`HTTP ${status}`))).files[0];
  return new Map((await readMonsters(from)).map((entry) => [entry.slug, entry]));
}

/** Every stat block, from one file the browser keeps until its content changes; asked again after a failure */
function statBlocks(): Promise<ReadonlyMap<string, SrdEntryResponse>> {
  file ??= readFile().catch((err: unknown) => {
    console.error('[companions] Loading the stat blocks failed:', err);
    file = null;
    throw new StatBlocksError('stat blocks');
  });
  return file;
}

/** Fetches the file before anybody asks for a monster, after the list, which the page shows first */
export const preloadStatBlocks = (): void => void loadMonsterIndex().then(statBlocks).catch(() => undefined);

/** Null for a monster the SRD doesn't have; throws `StatBlocksError` when the file can't be loaded */
export async function loadStatBlock(slug: string): Promise<CreatureStatBlock | null> {
  const known = blocks.get(slug);
  if (known) return known;
  const entry = (await statBlocks()).get(slug);
  const data = entry && parseContentData('monster', entry.data);
  if (!data) return null;
  const block: CreatureStatBlock = { slug, name: entry.name, data, ...(entry.modified ? { modified: true } : {}) };
  blocks.set(slug, block);
  return block;
}
