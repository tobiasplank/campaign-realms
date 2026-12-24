/**
 * Personal catalog (plan section 7.6, phase 11b): the decrypted index and
 * how it groups into lineages next to the SRD.
 *
 * - DM roles see the content they created in their campaigns, including
 *   their SRD variants (lineage `srd:<kind>:<slug>`).
 * - Players see the content unlocked for characters in their campaigns,
 *   read-only.
 * - Everything here is plain data the browser already decrypted; the
 *   server stores the index only as ciphertext.
 */
import { localize, parseLocalizedText, type LocalizedText } from '../srd/content';
import type { Json } from '../../types/supabase.generated';
import { toCampaignContentKind, type CampaignContentKind } from '../../types/database.types';
import { isEntryKind, type EntryKind } from '../campaignContent/payload';
import { libraryKindOf, type LibraryKind, type SrdIndexEntry } from '../campaignContent/resolve';
import { bytesToHex, utf8ToBytes } from '../crypto/encoding';
import { remapCampaignRefs } from './transfer';
import { isObject } from '../validate';

export const CATALOG_VERSION = 1;

/** How entry hashes are computed; cached hashes of another scheme are computed again */
export const HASH_SCHEME = 2;

/** Catalog kinds: the library kinds plus notes */
export type CatalogKind = LibraryKind | 'note';

/** Kinds of content rows the catalog lists; everything else belongs to a module of its campaign */
export type CatalogRowKind = EntryKind | 'note';
export const isCatalogRowKind = (kind: CampaignContentKind): kind is CatalogRowKind => kind === 'note' || isEntryKind(kind);

export interface CatalogEntry {
  contentId: string;
  campaignId: string;
  kind: CatalogRowKind;
  lineageId: string;
  name: LocalizedText;
  revision: number;
  keyVersion: number;
  /** SHA-256 of name, texts and data: equal hashes mean equal content */
  hash: string;
  /** Unlocked for characters by someone else: no copying, no changes */
  readonly: boolean;
}

export interface CatalogCollection {
  id: string;
  name: string;
  /** Lineage ids */
  lineages: string[];
}

export interface CatalogIndex {
  v: typeof CATALOG_VERSION;
  hashScheme: number;
  entries: CatalogEntry[];
  collections: CatalogCollection[];
}

export const emptyCatalogIndex = (): CatalogIndex => ({ v: CATALOG_VERSION, hashScheme: HASH_SCHEME, entries: [], collections: [] });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

function parseEntry(value: unknown): CatalogEntry | null {
  if (!isObject(value)) return null;
  const kind = toCampaignContentKind(value.kind);
  const name = parseLocalizedText(value.name as Json);
  if (
    typeof value.contentId !== 'string' ||
    !UUID.test(value.contentId) ||
    typeof value.campaignId !== 'string' ||
    !UUID.test(value.campaignId) ||
    !kind ||
    !isCatalogRowKind(kind) ||
    typeof value.lineageId !== 'string' ||
    value.lineageId.length > 128 ||
    !name ||
    !isCount(value.revision) ||
    !isCount(value.keyVersion) ||
    typeof value.hash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(value.hash) ||
    typeof value.readonly !== 'boolean'
  ) {
    return null;
  }
  return {
    contentId: value.contentId,
    campaignId: value.campaignId,
    kind,
    lineageId: value.lineageId,
    name,
    revision: value.revision,
    keyVersion: value.keyVersion,
    hash: value.hash,
    readonly: value.readonly,
  };
}

function parseCollection(value: unknown): CatalogCollection | null {
  if (!isObject(value) || typeof value.id !== 'string' || !UUID.test(value.id) || typeof value.name !== 'string' || !Array.isArray(value.lineages)) return null;
  const name = value.name.trim().slice(0, 100);
  if (!name) return null;
  const lineages = value.lineages.filter((lineage): lineage is string => typeof lineage === 'string' && lineage.length <= 128);
  return { id: value.id, name, lineages: [...new Set(lineages)] };
}

/** A decrypted index; invalid parts are dropped (the index is a cache), a wrong version yields null */
export function parseCatalogIndex(value: unknown): CatalogIndex | null {
  if (!isObject(value) || value.v !== CATALOG_VERSION || !Array.isArray(value.entries) || !Array.isArray(value.collections)) return null;
  return {
    v: CATALOG_VERSION,
    hashScheme: typeof value.hashScheme === 'number' ? value.hashScheme : 1,
    entries: value.entries.map(parseEntry).filter((entry): entry is CatalogEntry => entry !== null),
    collections: value.collections.map(parseCollection).filter((collection): collection is CatalogCollection => collection !== null),
  };
}

// ---------------------------------------------------------------------------
// Content hashes
// ---------------------------------------------------------------------------

/** JSON with sorted object keys, so equal content gives equal text */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isObject(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Hash of what a version says: everything but the format version and the
 * lineage. Campaign references count by the lineage they point to (`lineages`:
 * content id -> lineage id), so a copy that points at the copies of its
 * dependencies hashes like its original.
 */
export async function contentHash(payload: Record<string, unknown>, lineages: ReadonlyMap<string, string> = new Map()): Promise<string> {
  const refs = new Map([...lineages].map(([id, lineage]) => [id, `lineage:${lineage}`]));
  const rest = remapCampaignRefs(Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId')), refs);
  const digest = await crypto.subtle.digest('SHA-256', utf8ToBytes(canonicalJson(rest)) as Uint8Array<ArrayBuffer>);
  return bytesToHex(new Uint8Array(digest));
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

export interface CatalogGroup {
  lineageId: string;
  kind: CatalogKind;
  /** The SRD original, if the lineage starts in the SRD */
  srd: SrdIndexEntry | null;
  members: CatalogEntry[];
  /** At least two versions with different content (a variant always differs from its original) */
  differs: boolean;
}

export const catalogKindOf = (kind: CatalogEntry['kind']): CatalogKind => (kind === 'note' ? 'note' : (libraryKindOf(kind) ?? 'note'));

export function groupCatalog(srd: readonly SrdIndexEntry[], entries: readonly CatalogEntry[]): CatalogGroup[] {
  const groups = new Map<string, CatalogGroup>();
  for (const entry of srd) {
    const lineageId = `srd:${entry.kind}:${entry.slug}`;
    groups.set(lineageId, { lineageId, kind: entry.kind, srd: entry, members: [], differs: false });
  }
  for (const entry of entries) {
    const group = groups.get(entry.lineageId);
    if (group) group.members.push(entry);
    else groups.set(entry.lineageId, { lineageId: entry.lineageId, kind: catalogKindOf(entry.kind), srd: null, members: [entry], differs: false });
  }
  for (const group of groups.values()) {
    group.differs = group.srd ? group.members.length > 0 : new Set(group.members.map((member) => member.hash)).size > 1;
  }
  return [...groups.values()];
}

// ---------------------------------------------------------------------------
// References in compared fields
// ---------------------------------------------------------------------------

const CAMPAIGN_REF = /^campaign:([0-9a-f-]{36})@\d+$/;
const SRD_REF = /^srd:([a-z]+):([a-z0-9-]+)$/;

/** SRD kind a field path refers to: `data.feat.feat` -> feat, `data.spells` -> spell */
export function referenceKind(path: readonly string[]): string | null {
  const kinds = new Set<string>(['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'monster']);
  for (const segment of [...path].reverse()) {
    if (kinds.has(segment)) return segment;
    if (segment.endsWith('s') && kinds.has(segment.slice(0, -1))) return segment.slice(0, -1);
  }
  return null;
}

/**
 * Name of a referenced entry: campaign refs by the catalog entry, SRD refs
 * and bare slugs (in fields that name a kind) by the SRD index. Undefined
 * when the value is no reference; null for campaign content the caller
 * doesn't have in the catalog.
 */
export function referenceName(
  value: string,
  kind: string | null,
  srd: readonly SrdIndexEntry[],
  entries: readonly CatalogEntry[],
  locale: string,
): string | null | undefined {
  const campaign = CAMPAIGN_REF.exec(value);
  if (campaign) {
    const entry = entries.find((candidate) => candidate.contentId === campaign[1]);
    return entry ? localize(entry.name, locale) : null;
  }
  const ref = SRD_REF.exec(value);
  const [refKind, slug] = ref ? [ref[1], ref[2]] : [kind, value];
  if (!refKind) return undefined;
  const entry = srd.find((candidate) => candidate.kind === refKind && candidate.slug === slug);
  return entry ? localize(entry.name, locale) : undefined;
}

// ---------------------------------------------------------------------------
// Collections (pure; the caller saves the index)
// ---------------------------------------------------------------------------

export function addCollection(index: CatalogIndex, id: string, name: string): CatalogIndex {
  const trimmed = name.trim().slice(0, 100);
  if (!trimmed) return index;
  return { ...index, collections: [...index.collections, { id, name: trimmed, lineages: [] }] };
}

export function renameCollection(index: CatalogIndex, id: string, name: string): CatalogIndex {
  const trimmed = name.trim().slice(0, 100);
  if (!trimmed) return index;
  return { ...index, collections: index.collections.map((collection) => (collection.id === id ? { ...collection, name: trimmed } : collection)) };
}

export function removeCollection(index: CatalogIndex, id: string): CatalogIndex {
  return { ...index, collections: index.collections.filter((collection) => collection.id !== id) };
}

export function setInCollection(index: CatalogIndex, id: string, lineageId: string, member: boolean): CatalogIndex {
  return {
    ...index,
    collections: index.collections.map((collection) => {
      if (collection.id !== id) return collection;
      const lineages = collection.lineages.filter((lineage) => lineage !== lineageId);
      return { ...collection, lineages: member ? [...lineages, lineageId] : lineages };
    }),
  };
}
