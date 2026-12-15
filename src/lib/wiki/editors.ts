/**
 * Write rights for wiki entries (phase P4c): DM roles name characters or
 * parties; their players may change the entry's text. Rows live in plaintext
 * in `wiki_editors` (ids only) and go through /api/campaigns/<id>/wiki-editors.
 */
import type { Audience } from './audience';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, nullable, obj, raw, str, type Parser } from '../api/wire';

export interface WikiEditorRow {
  contentId: string;
  characterId: string | null;
  partyId: string | null;
}

export interface WikiEditors {
  editors: WikiEditorRow[];
  /** Entries the caller may write as a player */
  editable: string[];
}

const editorsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/wiki-editors`;

const editorsWire: Parser<WikiEditors> = looseObject({
  editors: arr(obj({ contentId: str, characterId: nullable(str), partyId: nullable(str) })),
  editable: arr(str),
});

const wikiError: ErrorFactory = (status, message) => new Error(message ?? String(status));

export function fetchWikiEditors(campaignId: string): Promise<WikiEditors> {
  return fetchWire(editorsUrl(campaignId), undefined, editorsWire, wikiError, { requireSuccess: true });
}

/** Replaces the editors of one entry */
export async function saveWikiEditors(campaignId: string, contentId: string, editors: Audience): Promise<void> {
  await fetchWire(editorsUrl(campaignId), { method: 'PUT', body: JSON.stringify({ contentId, characters: editors.characters, parties: editors.parties }) }, raw, wikiError, { requireSuccess: true });
}

/** The editors of one entry as an audience */
export function editorsOf(rows: readonly WikiEditorRow[], contentId: string): Audience {
  const own = rows.filter((row) => row.contentId === contentId);
  return {
    parties: own.flatMap((row) => (row.partyId ? [row.partyId] : [])),
    characters: own.flatMap((row) => (row.characterId ? [row.characterId] : [])),
  };
}
