/**
 * A map with fog as large as its figures need (plan
 * 20261227_plan_map_figures.md, section 3): characters of the group show in
 * the fog too, also far beside everything that is uncovered, and nobody could
 * move the map there.
 */
import { useCallback, useMemo, useState } from 'react';
import { bareCell } from '../../../lib/maps/figures/look';
import type { Point } from '../../../lib/maps/grid';
import { withRoom } from '../../../lib/maps/view/scene';
import type { MapItem } from '../MapsApp';

/** Cells of fog around a figure beside the rest */
const ROOM_CELLS = 2;
const spell = (points: readonly Point[]): string => points.map(({ x, y }) => `${x} ${y}`).join('|');

/** `onSpots` hears where characters stand, counted from the common shift */
export function useRoomyItem(item: MapItem): { item: MapItem; onSpots: (spots: readonly Point[]) => void } {
  const [spots, setSpots] = useState<readonly Point[]>([]);
  const onSpots = useCallback((next: readonly Point[]) => setSpots((before) => (spell(before) === spell(next) ? before : next)), []);
  const roomy = useMemo((): MapItem => {
    const { scene, grid, marks } = item;
    const wide = withRoom(scene, spots, ROOM_CELLS * (grid?.size ?? bareCell(scene.size)));
    if (wide === scene) return item;
    const [dx, dy] = [scene.start.x - wide.start.x, scene.start.y - wide.start.y];
    return {
      ...item,
      scene: wide,
      grid: grid && { ...grid, originX: grid.originX + dx, originY: grid.originY + dy },
      marks: { ...marks, places: marks.places.map((place) => ({ ...place, x: place.x + dx, y: place.y + dy })) },
    };
  }, [item, spots]);
  return { item: roomy, onSpots };
}
