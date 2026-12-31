/**
 * What a drawing remembers of the travel roads it made on its finished map
 * (plan 10, "Für Reisen nutzen"). It stands in the drawing's settings, which
 * only DM roles can open. Which road belongs to which line says `source` on
 * the map, which follows from the ids of both (`sourcesOf`), so it is known
 * even when these notes were never stored. Readers of the map learn nothing
 * from it: the ids of lines are random and stay in the drawing.
 */
import { isText, isUuid, objectWith } from '../../validate';
import type { DrawingPart } from './parts';

export interface RoadTrace {
  /** Id of the line in the drawing */
  part: string;
  /** How the drawing's line looked when the map took it over (`markOf`). A line that has a mark but no road on the map: a DM deleted it there, and it stays away */
  mark: string;
  /** The drawing kept it from players then: id of the road, which changes when somebody shows it */
  hid?: string;
}

/** `source` of the road each line becomes, always the same: another "Done" finds it again, also one that never heard how the last one ended */
export async function sourcesOf(drawingId: string, parts: readonly DrawingPart[]): Promise<ReadonlyMap<string, string>> {
  const lines = parts.filter(({ kind }) => kind === 'line');
  return new Map(await Promise.all(lines.map(async ({ id }) => [id, await idFrom(`road of drawing ${drawingId.toLowerCase()} ${id.toLowerCase()}`)] as const)));
}

/** The id each hidden road gets when the drawing shows it, by line: so a later "Done" that never heard of it still knows that no DM showed the road by hand. Nobody without the drawing can work it out, also not from the id the road had before. */
export async function shownIdsOf(traces: readonly RoadTrace[]): Promise<ReadonlyMap<string, string>> {
  const hidden = traces.flatMap(({ part, hid }) => (hid === undefined ? [] : [{ part, hid }]));
  return new Map(await Promise.all(hidden.map(async ({ part, hid }) => [part, await idFrom(`road ${hid} shown by line ${part}`)] as const)));
}

/** An id that follows from a text; the text can't be told from it */
export async function idFrom(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  // Version 8: made by a rule of our own
  digest[6] = (digest[6] & 0x0f) | 0x80;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  return [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** As many as lines fit into both parts of a map, and those that were deleted there */
export const TRACES_MAX = 2000;

export function parseTraces(value: unknown): RoadTrace[] | null {
  if (!Array.isArray(value) || value.length > TRACES_MAX) return null;
  const traces: RoadTrace[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['part', 'mark', 'hid']);
    if (!raw || !isUuid(raw.part) || !isText(raw.mark, 32) || (raw.hid !== undefined && !isUuid(raw.hid))) return null;
    traces.push({ part: raw.part.toLowerCase(), mark: raw.mark, ...(isUuid(raw.hid) ? { hid: raw.hid.toLowerCase() } : {}) });
  }
  return new Set(traces.map(({ part }) => part)).size === traces.length ? traces : null;
}
