/**
 * Browser side of the personal catalog (plan section 7.6, phase 11b):
 * brings the encrypted index up to date with the user's campaigns and
 * stores it again.
 *
 * Only rows whose revision changed since the last visit are decrypted. A
 * campaign that can't be opened right now (no key yet, network) keeps its
 * cached entries; a campaign the user left drops out.
 */
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, ContentRequestError, type ContentHandle } from '../campaignContent/client';
import { isCharacterOptionKind } from '../campaignContent/characterContent';
import type { ContentRecord } from '../campaignContent/wire';
import type { ContentPayload } from '../campaignContent/payload';
import type { Identity } from '../crypto/identity';
import { openCatalogIndex, sealCatalogIndex, type SealedCatalogIndex } from '../crypto/catalogIndex';
import { PaddingError } from '../crypto/padding';
import { isCampaignDm } from '../rbac';
import type { CampaignRole } from '../../types/database.types';
import { CATALOG_VERSION, HASH_SCHEME, contentHash, emptyCatalogIndex, parseCatalogIndex, type CatalogEntry, type CatalogIndex } from './model';
import { fetchWire, type ErrorFactory } from '../api/client';
import { int, looseObject, nullable, obj, raw, str } from '../api/wire';
import { recordOf } from '../validate';

export interface CatalogCampaign {
  id: string;
  publicId: string;
  title: string;
  role: CampaignRole;
}

/** What the catalog holds of one campaign for detail views and copying */
export interface CampaignSource {
  campaign: CatalogCampaign;
  keys: CampaignKeys | null;
  records: ContentRecord[];
  /** The campaign could not be opened; its entries come from the cache */
  failed: boolean;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

export interface StoredIndex {
  index: CatalogIndex;
  /** Revision of the stored row; 0 before the first save */
  revision: number;
}

const catalogError: ErrorFactory = (status, message) => new ContentRequestError(status, message ?? '');

const storedWire = looseObject(
  { index: nullable(obj({ revision: int, wrappedKey: str, iv: str, ciphertext: str })) },
  { damagedRevision: int },
);

/** The stored index, or an empty one when there is none or it can't be opened */
export async function loadStoredIndex(identity: Identity): Promise<StoredIndex> {
  const body = await fetchWire('/api/catalog', undefined, storedWire, catalogError);
  if (!body.index) return { index: emptyCatalogIndex(), revision: body.damagedRevision ?? 0 };
  try {
    const parsed = parseCatalogIndex(await openCatalogIndex(body.index, identity.userId, identity.privateKeys));
    return { index: parsed ?? emptyCatalogIndex(), revision: body.index.revision };
  } catch (err) {
    console.error('[catalog] The stored index could not be opened; it is rebuilt:', err);
    return { index: emptyCatalogIndex(), revision: body.index.revision };
  }
}

/**
 * Stores the index as the next revision. When another tab saved in
 * between, its collections are merged in (ours win per id) and the save is
 * repeated. An index too large for the biggest ciphertext tier is not
 * stored: the catalog then works without a cache.
 */
export async function saveIndex(index: CatalogIndex, identity: Identity, revision: number): Promise<StoredIndex> {
  let current = { index, revision };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = current.revision + 1;
    let sealed: SealedCatalogIndex;
    try {
      sealed = await sealCatalogIndex(current.index, identity.userId, next, identity.publicKeys);
    } catch (err) {
      if (err instanceof PaddingError) return current;
      throw err;
    }
    try {
      await fetchWire('/api/catalog', { method: 'PUT', body: JSON.stringify(sealed) }, raw, catalogError);
      return { index: current.index, revision: next };
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
      const remote = await loadStoredIndex(identity);
      const ours = new Set(current.index.collections.map((collection) => collection.id));
      current = {
        index: { ...current.index, collections: [...current.index.collections, ...remote.index.collections.filter((collection) => !ours.has(collection.id))] },
        revision: remote.revision,
      };
    }
  }
  return current;
}

// ---------------------------------------------------------------------------
// Syncing
// ---------------------------------------------------------------------------

interface OpenedRow {
  record: ContentRecord;
  payload: ContentPayload & { kind: Exclude<ContentPayload['kind'], 'ruleset' | 'party' | 'advancements' | 'currencies' | 'wiki' | 'wiki_fragment' | 'wiki_comment' | 'encounter' | 'journal' | 'journal_comment' | 'world' | 'calendar' | 'plan_folder' | 'plan_entry' | 'item_conditions' | 'quest' | 'quest_secret' | 'shop' | 'shop_secret' | 'quest_veil' | 'text_fragment' | 'quest_settings' | 'world_secret' | 'encounter_report' | 'quest_board' | 'whereabouts' | 'encounter_note'> };
  readonly: boolean;
}

/** Opened rows the catalog lists: no ruleset, party, advancement ledger or wiki entry, and the DM part of a commoner belongs to its profile */
function listed(record: ContentRecord, value: ContentPayload): value is OpenedRow['payload'] {
  if (value.kind === 'ruleset' || value.kind === 'party' || value.kind === 'advancements' || value.kind === 'currencies' || value.kind === 'wiki' || value.kind === 'wiki_fragment' || value.kind === 'wiki_comment' || value.kind === 'encounter' || value.kind === 'journal' || value.kind === 'journal_comment' || value.kind === 'world' || value.kind === 'calendar' || value.kind === 'plan_folder' || value.kind === 'plan_entry' || value.kind === 'item_conditions' || value.kind === 'quest' || value.kind === 'quest_secret' || value.kind === 'shop' || value.kind === 'shop_secret' || value.kind === 'quest_veil' || value.kind === 'text_fragment' || value.kind === 'quest_settings' || value.kind === 'world_secret' || value.kind === 'encounter_report' || value.kind === 'quest_board' || value.kind === 'whereabouts' || value.kind === 'encounter_note') return false;
  if (record.kind === 'ruleset' || record.kind === 'party' || record.kind === 'advancements' || record.kind === 'currencies' || record.kind === 'wiki' || record.kind === 'wiki_fragment' || record.kind === 'wiki_comment') return false;
  return !(value.kind !== 'note' && record.kind === 'commoner' && value.payload.data.part === 'gm');
}

async function toEntry({ record, payload, readonly }: OpenedRow, lineages: ReadonlyMap<string, string>): Promise<CatalogEntry> {
  return {
    contentId: record.id,
    campaignId: record.campaignId,
    kind: record.kind as CatalogEntry['kind'],
    lineageId: payload.payload.lineageId,
    name: payload.payload.name,
    revision: record.envelope.revision,
    keyVersion: record.envelope.keyVersion,
    hash: await contentHash(recordOf(payload.payload), lineages),
    readonly,
  };
}

/** Rows of a campaign the catalog shows, and whether they are read-only */
async function rowsInScope(campaign: CatalogCampaign, records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity): Promise<{ record: ContentRecord; readonly: boolean }[]> {
  if (isCampaignDm(campaign.role)) {
    return records.filter((record) => record.kind !== 'ruleset' && record.kind !== 'advancements' && record.kind !== 'currencies' && record.kind !== 'wiki' && record.kind !== 'wiki_fragment' && record.kind !== 'wiki_comment' && record.creatorId === identity.userId).map((record) => ({ record, readonly: false }));
  }
  // Players: what the DM unlocked for characters, and the SRD variants in use, as far as the whole party can read them
  const ruleset = records.find((record) => record.kind === 'ruleset');
  if (!ruleset) return [];
  const opened = await openCampaignContent(ruleset, keys, identity);
  if (!opened.ok || opened.value.kind !== 'ruleset') return [];
  const manifest = opened.value.payload;
  const unlocked = new Set([...Object.keys(manifest.characterOptions), ...Object.values(manifest.overrides)]);
  return records
    .filter((record) => unlocked.has(record.id) && record.visibility === 'party' && isCharacterOptionKind(record.kind))
    .map((record) => ({ record, readonly: true }));
}

export interface SyncResult {
  index: CatalogIndex;
  sources: Map<string, CampaignSource>;
  changed: boolean;
}

export async function syncCatalog(campaigns: readonly CatalogCampaign[], identity: Identity, cached: CatalogIndex): Promise<SyncResult> {
  // Cached hashes of an older scheme are computed again
  const reusable = cached.hashScheme === HASH_SCHEME;
  const byId = new Map(cached.entries.map((entry) => [entry.contentId, entry]));
  const sources = new Map<string, CampaignSource>();
  const entries: CatalogEntry[] = [];
  const opened: OpenedRow[] = [];

  await Promise.all(
    campaigns.map(async (campaign) => {
      let keys: CampaignKeys | null = null;
      let records: ContentRecord[];
      try {
        keys = await ensureCampaignKeys(campaign.id, identity);
        records = await fetchCampaignContent(campaign.id);
      } catch (err) {
        console.error('[catalog] A campaign could not be opened:', err);
        sources.set(campaign.id, { campaign, keys, records: [], failed: true });
        entries.push(...cached.entries.filter((entry) => entry.campaignId === campaign.id));
        return;
      }
      sources.set(campaign.id, { campaign, keys, records, failed: false });
      const scope = await rowsInScope(campaign, records, keys, identity);
      for (const { record, readonly } of scope) {
        const known = byId.get(record.id);
        if (reusable && known && known.revision === record.envelope.revision && known.keyVersion === record.envelope.keyVersion) {
          entries.push({ ...known, readonly });
          continue;
        }
        const result = await openCampaignContent(record, keys, identity);
        if (result.ok && listed(record, result.value)) opened.push({ record, payload: result.value, readonly });
      }
    }),
  );

  // Hashes need the lineage of every referenced row, so they come last
  const lineages = new Map<string, string>([...cached.entries, ...entries].map((entry) => [entry.contentId, entry.lineageId]));
  for (const row of opened) lineages.set(row.record.id, row.payload.payload.lineageId);
  entries.push(...(await Promise.all(opened.map((row) => toEntry(row, lineages)))));

  // Stable order, so an unchanged catalog gives an unchanged index
  const order = (list: readonly CatalogEntry[]) => [...list].sort((a, b) => a.contentId.localeCompare(b.contentId));
  const index: CatalogIndex = { v: CATALOG_VERSION, hashScheme: HASH_SCHEME, entries: order(entries), collections: cached.collections };
  return { index, sources, changed: JSON.stringify(index) !== JSON.stringify({ ...cached, entries: order(cached.entries) }) };
}

/** Full payload of a catalog entry, for the detail view and copying */
export async function openCatalogEntry(source: CampaignSource, contentId: string, identity: Identity): Promise<{ value: ContentPayload; handle: ContentHandle } | null> {
  const record = source.records.find((candidate) => candidate.id === contentId);
  if (!record || !source.keys) return null;
  const opened = await openCampaignContent(record, source.keys, identity);
  return opened.ok ? { value: opened.value, handle: opened.handle } : null;
}
