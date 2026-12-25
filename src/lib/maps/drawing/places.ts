/**
 * Places of the world on a drawing and on its finished map (plan
 * 20261224_plan_map_drawing.md, step 7). DMs move them in both, so the
 * drawing remembers where they stood on the map when both last agreed
 * (`finished.places`). What changed on the map since then comes into the
 * drawing; what changed in the drawing goes onto the map with "Done", and wins
 * when both changed. Whether players see a place follows from the world
 * register alone (marks.ts).
 */
import type { MapSize } from '../tiles';
import type { MapMarks } from '../marks';
import type { CellPoint } from './outline';
import type { DrawingPart, PlacePart } from './parts';

/** Where a place stands, in cells */
export interface PlaceSpot extends CellPoint {
  nodeId: string;
}

const isPlace = (part: DrawingPart): part is PlacePart => part.kind === 'place';
/** Each place once: two DMs may have put the same one at the same time */
export function placesOf(parts: readonly DrawingPart[]): PlacePart[] {
  const places = new Map<string, PlacePart>();
  for (const part of parts.filter(isPlace)) {
    const other = places.get(part.nodeId);
    if (!other || part.id < other.id) places.set(part.nodeId, part);
  }
  return [...places.values()];
}

export const spotsOf = (marks: MapMarks, pixels: number): PlaceSpot[] => marks.places.map(({ nodeId, x, y }) => ({ nodeId, x: x / pixels, y: y / pixels }));

export interface Followed {
  changed: PlacePart[];
  /** Ids of parts */
  removed: string[];
}

/** What the drawing takes over from the map. `seen`: how both stood when they last agreed; `now`: the map; `pixels`: of one cell on it */
export function followMap(parts: readonly DrawingPart[], seen: readonly PlaceSpot[], marks: MapMarks, pixels: number): Followed {
  const near = (one: CellPoint | undefined, other: CellPoint | undefined) => (one && other ? Math.hypot(one.x - other.x, one.y - other.y) <= 1.5 / pixels + 0.002 : one === other);
  const before = new Map(seen.map((spot) => [spot.nodeId, spot]));
  const now = new Map(spotsOf(marks, pixels).map((spot) => [spot.nodeId, spot]));
  const drawn = new Map(placesOf(parts).map((part) => [part.nodeId, part]));
  const followed: Followed = { changed: [], removed: [] };
  for (const nodeId of new Set([...before.keys(), ...now.keys()])) {
    const [old, spot, part] = [before.get(nodeId), now.get(nodeId), drawn.get(nodeId)];
    // Unchanged on the map, or changed in the drawing too
    if (near(old, spot) || !near(old, part)) continue;
    if (!spot) followed.removed.push(...parts.filter((other) => isPlace(other) && other.nodeId === nodeId).map(({ id }) => id));
    else if (part) followed.changed.push({ ...part, x: spot.x, y: spot.y });
    // The id of the mark, so two browsers that follow at once add the same part
    else followed.changed.push({ kind: 'place', id: marks.places.find((place) => place.nodeId === nodeId)?.id ?? nodeId, order: 0, nodeId, x: spot.x, y: spot.y });
  }
  return followed;
}

export const withFollowed = (parts: readonly DrawingPart[], { changed, removed }: Followed): DrawingPart[] => {
  const gone = new Set([...removed, ...changed.map(({ id }) => id)]);
  return [...parts.filter(({ id }) => !gone.has(id)), ...changed];
};

/** The marks of the map with exactly the places of the drawing; a mark that stays keeps its id. What lies beyond the edge stands at it. */
export function marksWith(marks: MapMarks, parts: readonly DrawingPart[], pixels: number, { width, height }: MapSize, newId: () => string): MapMarks {
  const old = new Map(marks.places.map((place) => [place.nodeId, place]));
  const within = (value: number, most: number) => Math.min(most, Math.max(0, Math.round(value * pixels * 10) / 10));
  return {
    ...marks,
    places: placesOf(parts).map(({ nodeId, x, y }) => {
      const mark = old.get(nodeId) ?? { id: newId(), nodeId, x: -1, y: -1 };
      const [left, top] = [within(x, width), within(y, height)];
      // Rounding is no change
      return Math.abs(mark.x - left) <= 1 && Math.abs(mark.y - top) <= 1 ? mark : { ...mark, x: left, y: top };
    }),
  };
}
