/**
 * Campaign journal (alpha A4): payloads, parsers and the helpers the island
 * shares with the tests.
 *
 * - Party entries are campaign content of kind 'journal' (visibility
 *   'party'), written by any member while the module is on. Who wrote it
 *   (the player or one of their characters), whom a DM assigned it to and
 *   the session it belongs to live in the ciphertext only.
 * - Comments are campaign content of kind 'journal_comment'.
 * - Private entries live in campaign_journal_private, readable only by their
 *   author (privateCrypto.ts).
 * - A session report is a party entry of type 'session' that DM roles
 *   attach to a play session (summary and in-game time).
 */
import type { Json } from '../../types/database.types';
import { parseVeilHints, type VeilHints } from '../textFragments/fragment';
import { isObject, objectWith, UUID } from '../validate';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';

export const JOURNAL_LIMITS = { title: 200, text: 20000, comment: 2000, inGameDate: 100 } as const;

/** Who writes party entries: the players themselves, a character, or either */
export const JOURNAL_AUTHOR_MODES = ['player', 'character', 'both'] as const;
export type JournalAuthorMode = (typeof JOURNAL_AUTHOR_MODES)[number];
export const DEFAULT_JOURNAL_AUTHOR_MODE: JournalAuthorMode = 'both';
const isAuthorMode = (value: unknown): value is JournalAuthorMode => (JOURNAL_AUTHOR_MODES as readonly unknown[]).includes(value);

export type JournalAuthor = { kind: 'player' } | { kind: 'character'; characterId: string };

export interface JournalEntryPayload {
  v: 1;
  /** 'entry' for a journal entry, 'session' for a DM's session report */
  type: 'entry' | 'session';
  title: string;
  text: string;
  author: JournalAuthor;
  sessionId: string | null;
  /** In-game date or time, free text */
  inGameDate: string;
  /** Set by DM roles: the player or character the entry is meant for */
  assignedUserId: string | null;
  assignedCharacterId: string | null;
  /** Where it happened: a node of the world register (src/lib/world), optional */
  placeId?: string | null;
  /** Hints of veiled secret passages by fragment id (phase J3, src/lib/textFragments) */
  veils?: VeilHints;
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
}

export interface JournalCommentPayload {
  v: 1;
  entryId: string;
  text: string;
}

export interface JournalPrivatePayload {
  v: 1;
  title: string;
  text: string;
  sessionId: string | null;
  /**
   * Quick notes from the cockpit (phase N): `session:<id>` for the entry of a
   * running session, `day:<YYYY-MM-DD>` for the notes of a day outside one
   */
  quick?: string;
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
}

export const QUICK_NOTE_MAX = 1000;
const QUICK_KEY = /^(session:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|day:\d{4}-\d{2}-\d{2})$/i;

/** The private entry quick notes go to: the running session, else the day */
export function quickNoteKey(sessions: readonly { id: string; endedAt: string | null }[], now: Date): string {
  const running = sessions.find((session) => !session.endedAt);
  if (running) return `session:${running.id}`;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `day:${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** One note as a bullet: line breaks become spaces */
export function quickNoteBullet(note: string): string {
  return `- ${note.replace(/\s+/g, ' ').trim().slice(0, QUICK_NOTE_MAX)}`;
}

/** Appends a bullet to an entry text */
export const appendBullet = (text: string, note: string): string => (text.trim() ? `${text.replace(/\s+$/, '')}\n${quickNoteBullet(note)}` : quickNoteBullet(note));

/** The bullets of an entry text, oldest first */
export const bulletsOf = (text: string): string[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));

type Unknown = Record<string, unknown>;
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const optionalId = (value: unknown): string | null | undefined => (value === null ? null : typeof value === 'string' && UUID.test(value) ? value : undefined);

function boundedText(value: unknown, max: number, required: boolean): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length > max) return null;
  if (required && !text) return null;
  return text;
}

export function parseJournalAuthor(value: unknown): JournalAuthor | null {
  if (!isObject(value)) return null;
  if (value.kind === 'player' && hasOnly(value, ['kind'])) return { kind: 'player' };
  if (value.kind === 'character' && hasOnly(value, ['kind', 'characterId']) && typeof value.characterId === 'string' && UUID.test(value.characterId)) {
    return { kind: 'character', characterId: value.characterId };
  }
  return null;
}

export function parseJournalEntry(value: unknown): JournalEntryPayload | null {
  if (!isObject(value) || value.v !== 1) return null;
  if (!hasOnly(value, ['v', 'type', 'title', 'text', 'author', 'sessionId', 'inGameDate', 'assignedUserId', 'assignedCharacterId', 'placeId', 'veils', 'ai'])) return null;
  if (value.type !== 'entry' && value.type !== 'session') return null;
  const veils = value.veils === undefined ? undefined : parseVeilHints(value.veils);
  if (value.veils !== undefined && !veils) return null;
  const title = boundedText(value.title, JOURNAL_LIMITS.title, value.type === 'entry');
  const text = boundedText(value.text, JOURNAL_LIMITS.text, false);
  const inGameDate = boundedText(value.inGameDate, JOURNAL_LIMITS.inGameDate, false);
  const author = parseJournalAuthor(value.author);
  const sessionId = optionalId(value.sessionId);
  const assignedUserId = optionalId(value.assignedUserId);
  const assignedCharacterId = optionalId(value.assignedCharacterId);
  const placeId = value.placeId === undefined ? null : optionalId(value.placeId);
  const mark = readAiMark(value.ai);
  if (placeId === undefined || !mark) return null;
  if (title === null || text === null || inGameDate === null || !author) return null;
  if (sessionId === undefined || assignedUserId === undefined || assignedCharacterId === undefined) return null;
  // A session report belongs to a session; an entry needs some content
  if (value.type === 'session' && !sessionId) return null;
  if (value.type === 'entry' && !text && !title) return null;
  return { v: 1, type: value.type, title, text, author, sessionId, inGameDate, assignedUserId, assignedCharacterId, ...(placeId ? { placeId } : {}), ...(veils && Object.keys(veils).length > 0 ? { veils } : {}), ...mark };
}

export function parseJournalComment(value: unknown): JournalCommentPayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'entryId', 'text'])) return null;
  if (typeof value.entryId !== 'string' || !UUID.test(value.entryId)) return null;
  const text = boundedText(value.text, JOURNAL_LIMITS.comment, true);
  if (text === null) return null;
  return { v: 1, entryId: value.entryId, text };
}

export function parseJournalPrivate(value: unknown): JournalPrivatePayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'title', 'text', 'sessionId', 'quick', 'ai'])) return null;
  if (value.quick !== undefined && (typeof value.quick !== 'string' || !QUICK_KEY.test(value.quick))) return null;
  const title = boundedText(value.title, JOURNAL_LIMITS.title, false);
  const text = boundedText(value.text, JOURNAL_LIMITS.text, false);
  const sessionId = optionalId(value.sessionId);
  const mark = readAiMark(value.ai);
  if (title === null || text === null || sessionId === undefined || !mark) return null;
  if (!title && !text) return null;
  return { v: 1, title, text, sessionId, ...(typeof value.quick === 'string' ? { quick: value.quick } : {}), ...mark };
}

/** The member's cockpit notes: one private row of kind 'notes' per campaign */
export interface CockpitNotesPayload {
  v: 1;
  text: string;
}

export function parseCockpitNotes(value: unknown): CockpitNotesPayload | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'text'])) return null;
  if (typeof value.text !== 'string' || value.text.length > JOURNAL_LIMITS.text) return null;
  return { v: 1, text: value.text };
}

export interface JournalModuleSettings {
  authors: JournalAuthorMode;
}

/** Reads campaigns.module_settings.journal; unknown values fall back to the defaults */
export function parseJournalSettings(value: Json | null | undefined): JournalModuleSettings {
  const journal = isObject(value) && isObject(value.journal) ? value.journal : {};
  const authors = isAuthorMode(journal.authors) ? journal.authors : DEFAULT_JOURNAL_AUTHOR_MODE;
  return { authors };
}

/** Journal options of the campaign wizard (sub step under the modules); null on anything unexpected */
export function parseJournalSettingsInput(value: unknown): JournalModuleSettings | null {
  const fields = objectWith(value, ['authors']);
  return fields && isAuthorMode(fields.authors) ? { authors: fields.authors } : null;
}

/** module_settings with the journal options; other journal values stay */
export function withJournalSettings(moduleSettings: Json | null | undefined, settings: JournalModuleSettings): { [key: string]: Json | undefined } {
  const current = isObject(moduleSettings) ? moduleSettings : {};
  const journal = isObject(current.journal) ? current.journal : {};
  return { ...current, journal: { ...journal, authors: settings.authors } };
}

/** Author choices the mode allows for a player with these characters */
export function authorChoices(mode: JournalAuthorMode, characterIds: readonly string[]): JournalAuthor[] {
  const characters: JournalAuthor[] = characterIds.map((characterId) => ({ kind: 'character', characterId }));
  if (mode === 'player') return [{ kind: 'player' }];
  if (mode === 'character') return characters.length ? characters : [{ kind: 'player' }];
  return [{ kind: 'player' }, ...characters];
}

export const authorKey = (author: JournalAuthor): string => (author.kind === 'player' ? 'player' : `character:${author.characterId}`);

export interface JournalSearchable {
  title: string;
  text: string;
}

/** Case-insensitive match on title and text; an empty query matches everything */
export function matchesJournalQuery(item: JournalSearchable, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return item.title.toLocaleLowerCase().includes(needle) || item.text.toLocaleLowerCase().includes(needle);
}
