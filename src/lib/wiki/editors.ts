/**
 * Write rights for wiki entries (phase P4c): DM roles name characters or
 * parties; their players may change the entry's text. Rows live in plaintext
 * in `wiki_editors` (ids only) and go through /api/campaigns/<id>/wiki-editors.
 */
import type { Audience } from './audience';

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

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (!response.ok || body.success === false) throw new Error(body.error ?? response.statusText);
  return body;
}

export async function fetchWikiEditors(campaignId: string): Promise<WikiEditors> {
  const body = await request<WikiEditors>(editorsUrl(campaignId));
  return { editors: body.editors, editable: body.editable };
}

/** Replaces the editors of one entry */
export async function saveWikiEditors(campaignId: string, contentId: string, editors: Audience): Promise<void> {
  await request(editorsUrl(campaignId), { method: 'PUT', body: JSON.stringify({ contentId, characters: editors.characters, parties: editors.parties }) });
}

/** The editors of one entry as an audience */
export function editorsOf(rows: readonly WikiEditorRow[], contentId: string): Audience {
  const own = rows.filter((row) => row.contentId === contentId);
  return {
    parties: own.flatMap((row) => (row.partyId ? [row.partyId] : [])),
    characters: own.flatMap((row) => (row.characterId ? [row.characterId] : [])),
  };
}
