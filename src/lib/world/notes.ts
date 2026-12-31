/**
 * What DM roles decided about wiki articles and entries of the register that
 * belong together (places and organizations, stage 3; articles.ts). One row
 * per campaign of kind 'world_secret' (visibility 'gm') with a shape of its
 * own: players never learn that something was kept apart or left out, and
 * releases that don't know the shape skip the row.
 */
import { keyedRowId } from '../crypto/rowId';
import { isObject, UUID } from '../validate';

/** Hints a DM can put away: an entry without a place or organization, an article whose name an entry has, one that has no entry on purpose, one that names several things for one line of its entry */
export const HINT_KINDS = ['place', 'group', 'name', 'left', 'choice'] as const;
export type HintKind = (typeof HINT_KINDS)[number];

/** `<kind>:<id>` of a hint a DM put away */
export const hintKey = (kind: HintKind, id: string): string => `${kind}:${id.toLowerCase()}`;

export interface WorldNotes {
  /** Article and entry of the same name that are two different things: `<article>:<entry>` */
  apart: string[];
  /** Articles whose entry a DM deleted: none is made again */
  left: string[];
  /** Articles whose links the entry took over, or that a DM decided against: what they still say counts no more */
  taken: string[];
  /** Hints a DM put away (`hintKey`) */
  quiet: string[];
}

export const NO_NOTES: WorldNotes = { apart: [], left: [], taken: [], quiet: [] };

const FIELDS = ['apart', 'left', 'taken', 'quiet'] as const;

/** All together stay below the largest size a row may have */
export const NOTE_LIMITS: Record<(typeof FIELDS)[number], number> = { apart: 500, left: 1000, taken: 2000, quiet: 1000 };

/** Without anything decided a list is left out */
export interface WorldNotesPayload {
  v: 1;
  wiki: Partial<WorldNotes>;
}

const splitAt = (value: string): [string, string] => [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)];
const isPair = (value: string): boolean => splitAt(value).every((id) => UUID.test(id));
const isHint = (value: string): boolean => (HINT_KINDS as readonly string[]).includes(splitAt(value)[0]) && UUID.test(splitAt(value)[1]);
const fits: Record<(typeof FIELDS)[number], (value: string) => boolean> = { apart: isPair, left: (id) => UUID.test(id), taken: (id) => UUID.test(id), quiet: isHint };

export function parseWorldNotes(value: unknown): WorldNotesPayload | null {
  if (!isObject(value) || value.v !== 1 || Object.keys(value).length !== 2 || !isObject(value.wiki)) return null;
  const { wiki } = value;
  if (Object.keys(wiki).some((key) => !(FIELDS as readonly string[]).includes(key))) return null;
  const notes: Partial<WorldNotes> = {};
  for (const field of FIELDS) {
    const list = wiki[field];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length === 0 || list.length > NOTE_LIMITS[field]) return null;
    const kept: string[] = [];
    for (const entry of list) {
      if (typeof entry !== 'string' || !fits[field](entry) || kept.includes(entry.toLowerCase())) return null;
      kept.push(entry.toLowerCase());
    }
    notes[field] = kept;
  }
  return { v: 1, wiki: notes };
}

/** As stored: each once, the newest last and never more than allowed */
export function notesPayload(notes: WorldNotes): WorldNotesPayload {
  const wiki: Partial<WorldNotes> = {};
  for (const field of FIELDS) {
    const list = [...new Set(notes[field].map((entry) => entry.toLowerCase()))].slice(-NOTE_LIMITS[field]);
    if (list.length > 0) wiki[field] = list;
  }
  return { v: 1, wiki };
}

export const notesIn = ({ wiki }: WorldNotesPayload): WorldNotes => ({ ...NO_NOTES, ...wiki });

/** Several rows, made at the same moment with different versions of the DM key */
export const mergeNotes = (rows: readonly WorldNotes[]): WorldNotes => ({
  apart: [...new Set(rows.flatMap((row) => row.apart))],
  left: [...new Set(rows.flatMap((row) => row.left))],
  taken: [...new Set(rows.flatMap((row) => row.taken))],
  quiet: [...new Set(rows.flatMap((row) => row.quiet))],
});

export const sameNotes = (a: WorldNotes, b: WorldNotes): boolean => JSON.stringify(notesPayload(a)) === JSON.stringify(notesPayload(b));

/** What is said about articles and entries that are gone is forgotten. Quiet hints name either. */
export function pruneNotes(notes: WorldNotes, isArticle: (id: string) => boolean, isEntry: (id: string) => boolean): WorldNotes {
  return {
    apart: notes.apart.filter((pair) => isArticle(splitAt(pair)[0]) && isEntry(splitAt(pair)[1])),
    left: notes.left.filter(isArticle),
    taken: notes.taken.filter(isArticle),
    quiet: notes.quiet.filter((hint) => isArticle(splitAt(hint)[1]) || isEntry(splitAt(hint)[1])),
  };
}

/** Id of a new row (rowId.ts) */
export const notesRowId = (campaignId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('world-notes', campaignId, campaignId, dmKey);
