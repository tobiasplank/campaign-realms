/**
 * Browser side of the DM content area (phase 10.3): loads and opens all
 * content of a campaign the caller may read, and changes the ruleset
 * manifest with optimistic concurrency.
 */
import type { CampaignKeys } from '../campaign/keys';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import type { CampaignContentKind } from '../../types/database.types';
import { ContentRequestError, checkDeletable, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from './client';
import { LIBRARY_CONTENT } from './kinds';
import { emptyRulesetManifest, type NotePayload, type RulesetManifest } from './payload';
import { kindsOf } from './registry';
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
  /** `unconfirmed`: by a former member, and no DM stands for it; there to be read, not to be used */
  reason: 'no-key' | 'unsigned' | 'damaged' | 'unconfirmed';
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

async function openRuleset(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity, unreadable: UnreadableContent[], toRead: boolean): Promise<OpenRuleset> {
  const record = records.find((row) => row.kind === 'ruleset');
  if (!record) return { manifest: emptyRulesetManifest(), handle: null };
  const opened = await openCampaignContent(LIBRARY_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'ruleset' || !(toRead || mayUse(opened.handle))) {
    unreadable.push({ id: record.id, kind: 'ruleset', reason: opened.ok ? (opened.value.kind === 'ruleset' ? 'unconfirmed' : 'damaged') : opened.reason });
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

/**
 * Keys of what the campaign disabled (`excluded` of the manifest), for lists
 * that read only a few kinds; `records` needs the ruleset row. An unreadable
 * manifest hides nothing here: the content area says so.
 */
export async function disabledKeys(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity): Promise<ReadonlySet<string>> {
  const ruleset = await openRuleset(records, keys, identity, [], true).catch(() => null);
  return new Set(ruleset?.manifest.excluded);
}

/**
 * The rules content of a campaign. `toRead` is for the views that show and
 * edit it: only they get what no DM stands for since its author is gone.
 */
export async function loadCampaignLibrary(campaignId: string, keys: CampaignKeys, identity: Identity, { toRead = false }: { toRead?: boolean } = {}): Promise<CampaignLibrary> {
  const records = await fetchCampaignContent(campaignId, kindsOf(LIBRARY_CONTENT));
  const library: CampaignLibrary = { entries: [], notes: [], ruleset: { manifest: emptyRulesetManifest(), handle: null }, unreadable: [], rollbacks: [] };
  library.ruleset = await openRuleset(records, keys, identity, library.unreadable, toRead);
  const opened = await Promise.all(
    records.filter((record) => record.kind !== 'ruleset').map(async (record) => [record, await openCampaignContent(LIBRARY_CONTENT, record, keys, identity)] as const),
  );
  for (const [record, result] of opened) {
    if (!result.ok) {
      library.unreadable.push({ id: record.id, kind: record.kind, reason: result.reason });
      continue;
    }
    if (!toRead && !mayUse(result.handle)) {
      library.unreadable.push({ id: record.id, kind: record.kind, reason: 'unconfirmed' });
      continue;
    }
    if (result.rollback) library.rollbacks.push(record.id);
    const value = result.value;
    if (value.kind === 'note') {
      library.notes.push({ id: record.id, visibility: record.visibility, payload: value.payload, handle: result.handle, updatedAt: record.updatedAt, rekeyRequired: record.rekeyRequired });
    } else if (value.kind !== 'ruleset') {
      library.entries.push({ id: record.id, kind: value.kind, visibility: record.visibility, payload: value.payload, handle: result.handle, updatedAt: record.updatedAt, rekeyRequired: record.rekeyRequired, recipients: record.grants.filter((grant) => grant.recipientKind === 'user').map((grant) => grant.recipientId) });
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
        saveCampaignContent(LIBRARY_CONTENT, { campaignId, kind: 'ruleset', visibility: 'party', payload: next, ...(previous ? { previous } : {}) }, keys, identity),
      );
      return { manifest: next, handle };
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= 2) throw err;
      base = await openRuleset(await fetchCampaignContent(campaignId, ['ruleset']), keys, identity, [], true);
    }
  }
}

/**
 * DM roles: deletes own content. `forget` takes it out of the manifest first
 * (if deleting fails, the row shows up again as own content), but only once
 * the server has said that every row may go: otherwise a refusal would leave
 * the entry there without its unlock. `gone` hears of each deleted row.
 */
export async function deleteLibraryContent(campaignId: string, ids: readonly string[], forget: () => Promise<void>, gone: (id: string) => void): Promise<void> {
  await checkDeletable(campaignId, ids);
  await forget();
  for (const id of ids) {
    await deleteCampaignContent(campaignId, id);
    gone(id);
  }
}
