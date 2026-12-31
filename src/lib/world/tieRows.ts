/**
 * Reading the rows of ties (ties.ts; tieSaving.ts writes them). A row is written only when
 * what it holds changes: a change that is only for DM roles leaves the row
 * every member reads, with its time and version, as it is.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignContent, openCampaignContent, type ContentHandle } from '../campaignContent/client';
import type { ContentRecord } from '../campaignContent/wire';
import type { Identity } from '../crypto/identity';
import { WORLD_CONTENT } from './kinds';
import { mergeTies, tiesIn, type TieSubject, type WorldTies } from './ties';

export interface TiesRow {
  ties: WorldTies;
  handle: ContentHandle;
  rekey: boolean;
}

/**
 * The rows of one entry or character, by who reads them. More than one of a
 * kind exist only when two DM roles created them at the same moment with
 * different versions of the DM key: the one with the lowest id is written to,
 * the others count until then and are emptied.
 */
export interface OpenTies {
  party: TiesRow[];
  gm: TiesRow[];
}

export const NO_ROWS: OpenTies = { party: [], gm: [] };

export const subjectKey = ({ kind, id }: TieSubject): string => `${kind}:${id.toLowerCase()}`;

/** What the rows say together: those for DM roles first (`mergeTies`) */
export const tiesInRows = ({ party, gm }: OpenTies): WorldTies[] => [...gm, ...party].map((row) => row.ties);

/** Rows by whom they belong to; `whole`: none was closed to these keys */
export async function openTies(records: readonly ContentRecord[], keys: CampaignKeys, identity: Identity): Promise<{ bySubject: Map<string, OpenTies>; whole: boolean }> {
  const bySubject = new Map<string, OpenTies>();
  let whole = true;
  for (const record of records) {
    if (record.kind !== 'world_ties') continue;
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened || (!opened.ok && opened.reason === 'no-key')) whole = false;
    if (!opened?.ok || opened.value.kind !== 'world_ties') continue;
    const { payload } = opened.value;
    const rows = bySubject.get(subjectKey(payload.of)) ?? { party: [], gm: [] };
    rows[record.visibility === 'gm' ? 'gm' : 'party'].push({ ties: tiesIn(payload), handle: opened.handle, rekey: record.rekeyRequired });
    bySubject.set(subjectKey(payload.of), rows);
  }
  for (const rows of bySubject.values()) for (const list of [rows.party, rows.gm]) list.sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1));
  return { bySubject, whole };
}

/** Ties of player characters, by the character's id */
export async function loadCharacterTies(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, { ties: WorldTies; rows: OpenTies }>> {
  const { bySubject } = await openTies(await fetchCampaignContent(campaignId, ['world_ties']), keys, identity);
  return new Map([...bySubject].flatMap(([key, rows]) => (key.startsWith('character:') ? [[key.slice('character:'.length), { ties: mergeTies(tiesInRows(rows)), rows }] as const] : [])));
}
