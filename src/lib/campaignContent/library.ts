/**
 * Browser side of the DM content area (phase 10.3): loads and opens all
 * content of a campaign the caller may read, and changes the ruleset
 * manifest with optimistic concurrency.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import type { CampaignContentKind } from '../../types/database.types';
import {
  ContentRequestError,
  fetchCampaignContent,
  openCampaignContent,
  saveCampaignContent,
  type ContentHandle,
} from './client';
import { emptyRulesetManifest, type NotePayload, type RulesetManifest } from './payload';
import { manifestEquals, type OpenEntry } from './resolve';
import type { ContentRecord } from './wire';

export interface OpenNote {
  id: string;
  visibility: ContentRecord['visibility'];
  payload: NotePayload;
  handle: ContentHandle;
  updatedAt: string;
  /** A member lost access since the last key: the next save needs a new key */
  rekeyRequired: boolean;
}

export interface OpenRuleset {
  manifest: RulesetManifest;
  /** null while the campaign has no manifest row yet */
  handle: ContentHandle | null;
}

export interface UnreadableContent {
  id: string;
  kind: CampaignContentKind;
  reason: 'no-key' | 'unsigned' | 'damaged';
}

export interface CampaignLibrary {
  /** `recipients`: members with a 'selected' grant of the current key (visible to DM roles) */
  entries: (OpenEntry & { handle: ContentHandle; rekeyRequired: boolean; recipients: string[] })[];
  notes: OpenNote[];
  ruleset: OpenRuleset;
  unreadable: UnreadableContent[];
  /** Rows whose revision is lower than one seen before in this browser */
  rollbacks: string[];
}

async function openRuleset(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity, unreadable: UnreadableContent[]): Promise<OpenRuleset> {
  const record = records.find((row) => row.kind === 'ruleset');
  if (!record) return { manifest: emptyRulesetManifest(), handle: null };
  const opened = await openCampaignContent(record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'ruleset') {
    unreadable.push({ id: record.id, kind: 'ruleset', reason: opened.ok ? 'damaged' : opened.reason });
    // An unreadable manifest must not be overwritten with an empty one
    throw new LibraryError('ruleset-unreadable');
  }
  return { manifest: opened.value.payload, handle: opened.handle };
}

export class LibraryError extends Error {
  readonly code: 'ruleset-unreadable';

  constructor(code: LibraryError['code']) {
    super(`Campaign library: ${code}`);
    this.code = code;
  }
}

export async function loadCampaignLibrary(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<CampaignLibrary> {
  const records = await fetchCampaignContent(campaignId);
  const library: CampaignLibrary = { entries: [], notes: [], ruleset: { manifest: emptyRulesetManifest(), handle: null }, unreadable: [], rollbacks: [] };
  library.ruleset = await openRuleset(records, keys, identity, library.unreadable);
  const opened = await Promise.all(
    // Wiki entries are read by the codex (src/lib/wiki/store.ts), not the library
    records.filter((record) => record.kind !== 'ruleset' && record.kind !== 'wiki' && record.kind !== 'wiki_fragment' && record.kind !== 'wiki_comment' && record.kind !== 'encounter' && record.kind !== 'journal' && record.kind !== 'journal_comment' && record.kind !== 'world' && record.kind !== 'calendar' && record.kind !== 'plan_folder' && record.kind !== 'plan_entry' && record.kind !== 'item_conditions' && record.kind !== 'quest' && record.kind !== 'quest_secret' && record.kind !== 'shop' && record.kind !== 'shop_secret' && record.kind !== 'quest_veil' && record.kind !== 'text_fragment' && record.kind !== 'quest_settings' && record.kind !== 'world_secret' && record.kind !== 'encounter_report' && record.kind !== 'encounter_note').map(async (record) => [record, await openCampaignContent(record, keys, identity)] as const),
  );
  for (const [record, result] of opened) {
    if (!result.ok) {
      library.unreadable.push({ id: record.id, kind: record.kind, reason: result.reason });
      continue;
    }
    if (result.rollback) library.rollbacks.push(record.id);
    const value = result.value;
    if (value.kind === 'note') {
      library.notes.push({ id: record.id, visibility: record.visibility, payload: value.payload, handle: result.handle, updatedAt: record.updatedAt, rekeyRequired: record.rekeyRequired });
    } else if (value.kind !== 'ruleset' && value.kind !== 'party' && value.kind !== 'advancements' && value.kind !== 'currencies' && value.kind !== 'wiki' && value.kind !== 'wiki_fragment' && value.kind !== 'wiki_comment' && value.kind !== 'encounter' && value.kind !== 'journal' && value.kind !== 'journal_comment' && value.kind !== 'world' && value.kind !== 'calendar' && value.kind !== 'plan_folder' && value.kind !== 'plan_entry' && value.kind !== 'item_conditions' && value.kind !== 'quest' && value.kind !== 'quest_secret' && value.kind !== 'shop' && value.kind !== 'shop_secret' && value.kind !== 'quest_veil' && value.kind !== 'text_fragment' && value.kind !== 'quest_settings' && value.kind !== 'world_secret' && value.kind !== 'encounter_report' && value.kind !== 'quest_board' && value.kind !== 'whereabouts' && value.kind !== 'encounter_note') {
      library.entries.push({ id: record.id, kind: record.kind, visibility: record.visibility, payload: value.payload, handle: result.handle, updatedAt: record.updatedAt, rekeyRequired: record.rekeyRequired, recipients: record.grants.filter((grant) => grant.recipientKind === 'user').map((grant) => grant.recipientId) });
    }
  }
  return library;
}

/**
 * Waits before each new try after a 429: the server accepts one change per
 * row and second (trigger protect_campaign_content), so the first wait
 * suffices for a single row; bulk work that meets the limit of new rows per
 * minute (limit_campaign_content_inserts) waits until the minute passed.
 */
const RATE_LIMIT_WAITS_MS = [1100, 5000, 20_000, 40_000] as const;

/**
 * Runs a save; after a rate limit (429) it waits and tries again, up to
 * `RATE_LIMIT_WAITS_MS.length` more times.
 */
export async function saveWithRetry<T>(save: () => Promise<T>, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await save();
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 429 || attempt >= RATE_LIMIT_WAITS_MS.length) throw err;
      await wait(RATE_LIMIT_WAITS_MS[attempt]);
    }
  }
}

/**
 * Applies `change` to the current manifest and stores it. When another DM
 * saved the manifest in the meantime (409), the newest manifest is loaded
 * and `change` is applied to it again, so no change of either DM is lost.
 */
export async function updateRulesetManifest(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  current: OpenRuleset,
  change: (manifest: RulesetManifest) => RulesetManifest,
): Promise<OpenRuleset> {
  let base = current;
  for (let attempt = 0; ; attempt += 1) {
    const next = change(base.manifest);
    if (base.handle && manifestEquals(next, base.manifest)) return base;
    try {
      const previous = base.handle;
      const handle = await saveWithRetry(() =>
        saveCampaignContent({ campaignId, kind: 'ruleset', visibility: 'party', payload: next, ...(previous ? { previous } : {}) }, keys, identity),
      );
      return { manifest: next, handle };
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= 2) throw err;
      base = await openRuleset(await fetchCampaignContent(campaignId, ['ruleset']), keys, identity, []);
    }
  }
}
