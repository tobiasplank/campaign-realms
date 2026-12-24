/**
 * What the finished picture of a drawing may show (plan
 * 20261224_plan_map_drawing.md, section 4). Players receive that picture, so
 * this is the only way from a drawing to it: nothing secret passes, and
 * nothing that stands in a secret room.
 */
import { insideOf, outlinePoints, type CellPoint } from './outline';
import { inDrawingOrder, type DrawingPart, type PlacePart } from './parts';

/** Everything that is painted; places are marks of the map and go through `saveMarks` */
export type PicturePart = Exclude<DrawingPart, PlacePart>;

/** Objects and labels count by their middle, everything else when all of its points lie in the room */
function pointsOf(part: PicturePart): readonly CellPoint[] {
  if ('points' in part) return part.points;
  return 'outline' in part ? outlinePoints(part.outline) : [part];
}

/** The parts of the players' picture, from the bottom to the top */
export function pictureParts(parts: readonly DrawingPart[]): PicturePart[] {
  const secretRooms = parts.flatMap((part) => (part.kind === 'room' && part.secret ? [insideOf(part.outline)] : []));
  const shown = parts.flatMap((part): PicturePart[] => {
    if (part.kind === 'place' || part.secret || secretRooms.some((inside) => pointsOf(part).every(inside))) return [];
    return [part.kind === 'room' ? { ...part, openings: part.openings.filter((opening) => !opening.secret) } : part];
  });
  return inDrawingOrder(shown);
}
