/**
 * What a drawing remembers of the travel roads it made on its finished map
 * (plan 10, "Für Reisen nutzen"). It stands in the drawing's settings, which
 * only DM roles can open; the map holds nothing but the random `source`.
 */
import { isText, isUuid, objectWith } from '../../validate';

export interface RoadTrace {
  /** Id of the line in the drawing */
  part: string;
  /** `source` of the road on the map; without one there, a DM deleted it and it stays away */
  source: string;
  /** How the drawing's line looked when the map took it over (`markOf`) */
  mark: string;
  /** The drawing kept it from players then */
  hid?: true;
}

/** As many as lines fit into both parts of a map, and those that were deleted there */
export const TRACES_MAX = 2000;

export function parseTraces(value: unknown): RoadTrace[] | null {
  if (!Array.isArray(value) || value.length > TRACES_MAX) return null;
  const traces: RoadTrace[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['part', 'source', 'mark', 'hid']);
    if (!raw || !isUuid(raw.part) || !isUuid(raw.source) || !isText(raw.mark, 32) || (raw.hid !== undefined && raw.hid !== true)) return null;
    traces.push({ part: raw.part.toLowerCase(), source: raw.source.toLowerCase(), mark: raw.mark, ...(raw.hid ? { hid: true as const } : {}) });
  }
  return new Set(traces.map(({ part }) => part)).size === traces.length ? traces : null;
}
