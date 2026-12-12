/**
 * Loading and saving the campaign journal in the browser (alpha A4, see
 * entry.ts). Party entries and comments are campaign content under the
 * campaign key; private entries are sealed with the author's own key
 * (privateCrypto.ts) and stored through /api/campaigns/<id>/journal.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { localStorageRevisionStore } from '../crypto/revisionGuard';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { JournalSessionRow, PrivateJournalRow } from '../../pages/api/campaigns/[id]/journal';
import {
  JOURNAL_LIMITS,
  parseCockpitNotes,
  parseJournalPrivate,
  type CockpitNotesPayload,
  type JournalCommentPayload,
  type JournalEntryPayload,
  type JournalModuleSettings,
  type JournalPrivatePayload,
  type JournalAuthorMode,
} from './entry';
import { derivePrivateJournalKey, openPrivateEntry, sealPrivateEntry } from './privateCrypto';

export type { JournalSessionRow };

export interface OpenJournalEntry {
  id: string;
  payload: JournalEntryPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export interface OpenJournalComment {
  id: string;
  payload: JournalCommentPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export interface OpenPrivateEntry {
  id: string;
  revision: number;
  payload: JournalPrivatePayload;
  createdAt: string;
  updatedAt: string;
}

export interface PartyJournal {
  entries: OpenJournalEntry[];
  comments: OpenJournalComment[];
  /** Rows the reader holds a key for but can't open */
  unreadable: number;
}

export interface JournalState {
  entries: PrivateJournalRow[];
  /** User id -> number of private entries (DM roles only) */
  counts: Record<string, number> | null;
  sessions: JournalSessionRow[];
  settings: JournalModuleSettings;
}

export class JournalError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const journalUrl = (campaignId: string) => `/api/campaigns/${campaignId}/journal`;

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers } });
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) throw new JournalError(response.status, body.error ?? response.statusText);
  return body;
}

export async function loadPartyJournal(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<PartyJournal> {
  const records = await fetchCampaignContent(campaignId, ['journal', 'journal_comment']);
  const entries: OpenJournalEntry[] = [];
  const comments: OpenJournalComment[] = [];
  let unreadable = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        if (!opened || opened.reason !== 'no-key') unreadable++;
        return;
      }
      if (opened.value.kind === 'journal') entries.push({ id: record.id, payload: opened.value.payload, handle: opened.handle, record });
      else if (opened.value.kind === 'journal_comment') comments.push({ id: record.id, payload: opened.value.payload, handle: opened.handle, record });
    }),
  );
  entries.sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt));
  comments.sort((a, b) => a.record.createdAt.localeCompare(b.record.createdAt));
  return { entries, comments, unreadable };
}

/** Stores a new party entry or a new version of an open one */
export function savePartyEntry(campaignId: string, payload: JournalEntryPayload, previous: OpenJournalEntry | null, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  return saveWithRetry(() =>
    saveCampaignContent({ campaignId, id: previous?.id ?? uuidV7(), kind: 'journal', visibility: 'party', payload, previous: previous?.handle }, keys, identity),
  );
}

export function saveJournalComment(campaignId: string, entryId: string, text: string, previous: OpenJournalComment | null, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  const payload: JournalCommentPayload = { v: 1, entryId, text: text.trim().slice(0, JOURNAL_LIMITS.comment) };
  return saveWithRetry(() =>
    saveCampaignContent({ campaignId, id: previous?.id ?? uuidV7(), kind: 'journal_comment', visibility: 'party', payload, previous: previous?.handle }, keys, identity),
  );
}

export async function deleteJournalContent(campaignId: string, id: string): Promise<void> {
  await deleteCampaignContent(campaignId, id);
}

// ---------------------------------------------------------------------------
// Private entries, sessions and settings
// ---------------------------------------------------------------------------

export async function fetchJournalState(campaignId: string): Promise<JournalState> {
  const body = await request<JournalState>(journalUrl(campaignId));
  return { entries: body.entries, counts: body.counts, sessions: body.sessions, settings: body.settings };
}

const revisionStore = localStorageRevisionStore('campaign-realms.journal-revision.');
const keyCache = new Map<string, Promise<CryptoKey>>();

function privateKey(identity: Identity, campaignId: string): Promise<CryptoKey> {
  const cacheKey = `${identity.userId}|${campaignId}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = derivePrivateJournalKey(identity.privateKeys, identity.userId, campaignId);
    keyCache.set(cacheKey, key);
  }
  return key;
}

/**
 * Opens the caller's private entries. Entries that fail to open or whose
 * revision went back since this browser last saw them are counted as
 * unreadable.
 */
export async function openPrivateEntries(campaignId: string, rows: readonly PrivateJournalRow[], identity: Identity): Promise<{ entries: OpenPrivateEntry[]; unreadable: number }> {
  const key = await privateKey(identity, campaignId);
  const entries: OpenPrivateEntry[] = [];
  let unreadable = 0;
  await Promise.all(
    rows.map(async (row) => {
      if (row.kind !== 'entry') return;
      try {
        const value = await openPrivateRow(key, campaignId, row, identity);
        const payload = parseJournalPrivate(value);
        if (!payload) throw new Error('malformed');
        entries.push({ id: row.id, revision: row.revision, payload, createdAt: row.createdAt, updatedAt: row.updatedAt });
      } catch {
        unreadable++;
      }
    }),
  );
  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { entries, unreadable };
}

/** Opens one private row, refusing a revision older than this browser saw */
async function openPrivateRow(key: CryptoKey, campaignId: string, row: PrivateJournalRow, identity: Identity): Promise<unknown> {
  const seen = revisionStore.get(row.id);
  if (seen !== null && row.revision < seen) throw new Error('rollback');
  const value = await openPrivateEntry(key, { userId: identity.userId, campaignId, entryId: row.id, kind: row.kind, revision: row.revision }, { iv: row.iv, ciphertext: row.ciphertext });
  if (seen !== row.revision) revisionStore.set(row.id, row.revision);
  return value;
}

export interface OpenCockpitNotes {
  id: string;
  revision: number;
  text: string;
}

/** The member's cockpit notes in this campaign; null when none are stored yet */
export async function loadCockpitNotes(campaignId: string, identity: Identity): Promise<OpenCockpitNotes | null> {
  const state = await fetchJournalState(campaignId);
  const row = state.entries.find((entry) => entry.kind === 'notes');
  if (!row) return null;
  const payload = parseCockpitNotes(await openPrivateRow(await privateKey(identity, campaignId), campaignId, row, identity));
  if (!payload) throw new JournalError(422, 'malformed');
  return { id: row.id, revision: row.revision, text: payload.text };
}

export async function saveCockpitNotes(campaignId: string, text: string, previous: OpenCockpitNotes | null, identity: Identity): Promise<OpenCockpitNotes> {
  const payload: CockpitNotesPayload = { v: 1, text: text.slice(0, JOURNAL_LIMITS.text) };
  const id = previous?.id ?? uuidV7();
  const revision = (previous?.revision ?? 0) + 1;
  const sealed = await sealPrivateEntry(await privateKey(identity, campaignId), { userId: identity.userId, campaignId, entryId: id, kind: 'notes', revision }, payload);
  await request(journalUrl(campaignId), { method: 'PUT', body: JSON.stringify({ id, kind: 'notes', revision, iv: sealed.iv, ciphertext: sealed.ciphertext }) });
  revisionStore.set(id, revision);
  return { id, revision, text: payload.text };
}

/** Stores a private entry; returns its id and new revision */
export async function savePrivateEntry(campaignId: string, payload: JournalPrivatePayload, previous: OpenPrivateEntry | null, identity: Identity): Promise<{ id: string; revision: number }> {
  if (!parseJournalPrivate(payload)) throw new JournalError(400, 'invalid');
  const id = previous?.id ?? uuidV7();
  const revision = (previous?.revision ?? 0) + 1;
  const key = await privateKey(identity, campaignId);
  const sealed = await sealPrivateEntry(key, { userId: identity.userId, campaignId, entryId: id, kind: 'entry', revision }, payload);
  await request(journalUrl(campaignId), { method: 'PUT', body: JSON.stringify({ id, kind: 'entry', revision, iv: sealed.iv, ciphertext: sealed.ciphertext }) });
  revisionStore.set(id, revision);
  return { id, revision };
}

export async function deletePrivateEntry(campaignId: string, id: string): Promise<void> {
  await request(`${journalUrl(campaignId)}?entry=${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveJournalSettings(campaignId: string, authors: JournalAuthorMode): Promise<JournalModuleSettings> {
  return (await request<{ settings: JournalModuleSettings }>(journalUrl(campaignId), { method: 'PATCH', body: JSON.stringify({ authors }) })).settings;
}
