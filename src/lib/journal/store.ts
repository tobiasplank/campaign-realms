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
import { keepAiMark, nextAiStage, type AiStage } from '../campaignContent/aiMark';
import type { ContentRecord } from '../campaignContent/wire';
import type { JournalSessionRow, PrivateJournalRow } from '../../pages/api/campaigns/[id]/journal';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, int, looseObject, nullable, obj, oneOf, raw, record, str, type Parser } from '../api/wire';
import {
  JOURNAL_AUTHOR_MODES,
  JOURNAL_LIMITS,
  appendBullet,
  parseCockpitNotes,
  quickNoteKey,
  parseJournalPrivate,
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

const journalError: ErrorFactory = (status, message) => new JournalError(status, message ?? '');

function request(url: string, init?: RequestInit): Promise<unknown>;
function request<T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T>;
function request(url: string, init: RequestInit = {}, parser: Parser<unknown> = raw): Promise<unknown> {
  return fetchWire(url, init, parser, journalError);
}

/** Private journal rows as the journal routes send them (audit WP-21) */
export const privateJournalRowWire: Parser<PrivateJournalRow> = obj({
  id: str,
  kind: oneOf(['entry', 'notes'] as const),
  revision: int,
  iv: str,
  ciphertext: str,
  createdAt: str,
  updatedAt: str,
});

const settingsWire: Parser<JournalModuleSettings> = obj({ authors: oneOf(JOURNAL_AUTHOR_MODES) });

const journalStateWire: Parser<JournalState> = looseObject({
  entries: arr(privateJournalRowWire),
  counts: nullable(record(int)),
  sessions: arr(obj({ id: str, startedAt: str, endedAt: nullable(str) })),
  settings: settingsWire,
});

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
    saveCampaignContent({ campaignId, id: previous?.id ?? uuidV7(), kind: 'journal', visibility: 'party', payload: keepAiMark(payload, previous?.payload), previous: previous?.handle }, keys, identity),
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
  return request(journalUrl(campaignId), undefined, journalStateWire);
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

/** Stores a private entry; returns its id and new revision */
export async function savePrivateEntry(campaignId: string, payload: JournalPrivatePayload, previous: OpenPrivateEntry | null, identity: Identity): Promise<{ id: string; revision: number }> {
  // The journal editor doesn't know the quick-notes marker; keep it
  if (previous?.payload.quick && payload.quick === undefined) payload = { ...payload, quick: previous.payload.quick };
  payload = keepAiMark(payload, previous?.payload);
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
  return (await request(journalUrl(campaignId), { method: 'PATCH', body: JSON.stringify({ authors }) }, looseObject({ settings: settingsWire }))).settings;
}

// ---------------------------------------------------------------------------
// Quick notes from the cockpit (phase N)
// ---------------------------------------------------------------------------

export interface QuickNotesTitles {
  /** Title of a running session's entry */
  session: (startedAt: string) => string;
  /** Title of a day's entry outside a session */
  day: (now: Date) => string;
  /** Title for the free-text cockpit notes kept from before */
  earlier: string;
}

export interface QuickNotesState {
  key: string;
  /** Running session, if any */
  sessionId: string | null;
  entry: OpenPrivateEntry | null;
}

async function quickState(campaignId: string, identity: Identity, now: Date): Promise<{ state: QuickNotesState; journal: JournalState; entries: OpenPrivateEntry[] }> {
  const journal = await fetchJournalState(campaignId);
  const { entries } = await openPrivateEntries(campaignId, journal.entries, identity);
  const key = quickNoteKey(journal.sessions, now);
  const sessionId = key.startsWith('session:') ? key.slice('session:'.length) : null;
  return { state: { key, sessionId, entry: entries.find((entry) => entry.payload.quick === key) ?? null }, journal, entries };
}

/**
 * Where quick notes go right now and what is already there. The free-text
 * cockpit notes from before (row kind 'notes', and the older localStorage
 * notes) move into a private entry once.
 */
export async function loadQuickNotes(campaignId: string, identity: Identity, titles: QuickNotesTitles, legacyText: string): Promise<{ state: QuickNotesState; migrated: boolean }> {
  const { state, journal } = await quickState(campaignId, identity, new Date());
  let migrated = false;
  const notesRow = journal.entries.find((entry) => entry.kind === 'notes');
  let earlier = legacyText.trim();
  if (notesRow) {
    const payload = parseCockpitNotes(await openPrivateRow(await privateKey(identity, campaignId), campaignId, notesRow, identity).catch(() => null));
    if (payload?.text.trim()) earlier = [payload.text.trim(), earlier].filter(Boolean).join('\n\n');
  }
  if (earlier) {
    await savePrivateEntry(campaignId, { v: 1, title: titles.earlier, text: earlier.slice(0, JOURNAL_LIMITS.text), sessionId: null }, null, identity);
    migrated = true;
  }
  if (notesRow) await deletePrivateEntry(campaignId, notesRow.id);
  return { state, migrated };
}

/** Adds one note as a bullet to the current quick-notes entry (created on the first note) */
/** `mark` carries the assistant's AI mark when it adds the note (plan 20261215_plan_claude_mcp_server.md, D5) */
export async function addQuickNote(campaignId: string, note: string, identity: Identity, titles: QuickNotesTitles, mark: { ai?: AiStage } = {}): Promise<QuickNotesState> {
  if (!note.trim()) throw new JournalError(400, 'invalid');
  for (let attempt = 0; ; attempt++) {
    const now = new Date();
    const { state, journal } = await quickState(campaignId, identity, now);
    const previous = state.entry;
    const text = appendBullet(previous?.payload.text ?? '', note);
    if (text.length > JOURNAL_LIMITS.text) throw new JournalError(413, 'full');
    const session = state.sessionId ? journal.sessions.find((entry) => entry.id === state.sessionId) : undefined;
    const payload: JournalPrivatePayload = previous
      ? { ...previous.payload, text, ...(mark.ai ? { ai: nextAiStage(previous.payload, mark.ai) } : {}) }
      : { v: 1, title: session ? titles.session(session.startedAt) : titles.day(now), text, sessionId: state.sessionId, quick: state.key, ...mark };
    try {
      const saved = await savePrivateEntry(campaignId, payload, previous, identity);
      const at = new Date().toISOString();
      return { ...state, entry: { id: saved.id, revision: saved.revision, payload, createdAt: previous?.createdAt ?? at, updatedAt: at } };
    } catch (err) {
      // Another tab or device added a note at the same time
      if (attempt >= 2 || !(err instanceof JournalError) || err.status !== 409) throw err;
    }
  }
}
