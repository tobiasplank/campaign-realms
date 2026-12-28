/**
 * What the map view shows (plan 09; plan 20261225_plan_map_fog.md, section 2):
 * a whole map, or what one or two groups see of a map with fog. Views count
 * from the common shift, so those of one map fit together. Pure.
 */
import { FOG_CELL } from '../fog/cells';
import type { ViewMask } from '../fog/view';
import { placeOfTile } from '../files';
import type { Point } from '../grid';
import type { FogLook, MapPicture } from '../map';
import { tileName, type MapSize, type TileAt, type TileSheet } from '../tiles';
import type { TileSource } from './tilePictures';

/** Cells around a map or in the box of a view; 1 for those that are seen */
export interface FogCells {
  columns: number;
  rows: number;
  open: Uint8Array;
}

export interface ScenePart {
  id: string;
  sheet: TileSheet;
  /** Where it lies in the scene */
  x: number;
  y: number;
  source: TileSource;
}

export interface MapScene {
  /** Stays the same while the same map is shown, also when more of it is uncovered */
  id: string;
  size: MapSize;
  /** Where the scene starts, so that the camera stays where it is when it grows */
  start: Point;
  parts: readonly ScenePart[];
  /** What players see lies in fog; null for a whole map */
  fog: { cells: FogCells; look: FogLook } | null;
}

export const sourceOfMap = (picture: MapPicture): TileSource => ({
  keys: [picture.key],
  place: (tile) => {
    const place = placeOfTile(picture, tile);
    return place && { ...place, key: 0 };
  },
});

export const sceneOfMap = (picture: MapPicture): MapScene => ({
  id: picture.key,
  size: { width: picture.width, height: picture.height },
  start: { x: 0, y: 0 },
  parts: [{ id: picture.key, sheet: { width: picture.width, height: picture.height }, x: 0, y: 0, source: sourceOfMap(picture) }],
  fog: null,
});

export interface SeenView {
  /** Id of its head */
  id: string;
  /** Number of the first of `keys` */
  first: number;
  keys: readonly string[];
  mask: ViewMask;
  look: FogLook;
  files: readonly { path: string; key: number; tiles: readonly { level: number; x: number; y: number; length: number }[] }[];
}

function sourceOfView({ first, keys, files }: SeenView): TileSource {
  const places = new Map<string, ReturnType<TileSource['place']>>();
  for (const { path, key, tiles } of files) {
    let start = 0;
    for (const tile of tiles) {
      places.set(tileName(tile), { path, key: key - first, start, end: start + tile.length });
      start += tile.length;
    }
  }
  return { keys, place: (tile) => places.get(tileName(tile)) ?? null };
}

/** Coarser tiles a view doesn't have although it has finer ones below them */
function gapsOf(tiles: readonly TileAt[], levels: number): Set<string> {
  const there = new Set(tiles.map(tileName));
  const gaps = new Set<string>();
  for (const { level, x, y } of tiles) {
    for (let above = level + 1; above < levels; above += 1) {
      const name = tileName({ level: above, x: x >> (above - level), y: y >> (above - level) });
      if (!there.has(name)) gaps.add(name);
    }
  }
  return gaps;
}

/** `views` belong to one map; at least one */
export function sceneOfViews(id: string, views: readonly SeenView[]): MapScene {
  const masks = views.map(({ mask }) => mask);
  const [left, top] = [Math.min(...masks.map((mask) => mask.left)), Math.min(...masks.map((mask) => mask.top))];
  const columns = Math.max(...masks.map((mask) => mask.left + mask.columns)) - left;
  const rows = Math.max(...masks.map((mask) => mask.top + mask.rows)) - top;
  const open = new Uint8Array(columns * rows);
  for (const mask of masks) {
    for (let row = 0; row < mask.rows; row += 1) {
      const to = (mask.top - top + row) * columns + mask.left - left;
      for (let column = 0; column < mask.columns; column += 1) open[to + column] |= mask.open[row * mask.columns + column];
    }
  }
  return {
    id,
    size: { width: columns * FOG_CELL, height: rows * FOG_CELL },
    start: { x: left * FOG_CELL, y: top * FOG_CELL },
    parts: views.map((view) => {
      const tiles = view.files.flatMap((file) => file.tiles);
      const levels = tiles.reduce((most, { level }) => Math.max(most, level + 1), 1);
      return {
        id: view.id,
        sheet: {
          width: view.mask.columns * FOG_CELL,
          height: view.mask.rows * FOG_CELL,
          box: { left: view.mask.left * FOG_CELL, top: view.mask.top * FOG_CELL, levels, gaps: gapsOf(tiles, levels) },
        },
        x: (view.mask.left - left) * FOG_CELL,
        y: (view.mask.top - top) * FOG_CELL,
        source: sourceOfView(view),
      };
    }),
    fog: { cells: { columns, rows, open }, look: views[0].look },
  };
}

/** The scene with more fog around it, so that points beside it (counted from the common shift) lie in it with `room` around them; the same scene when they do */
export function withRoom(scene: MapScene, points: readonly Point[], room: number): MapScene {
  const { size, start, fog } = scene;
  if (!fog || points.length === 0) return scene;
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  // Only points beside it ask for more
  const cells = (from: number, to: number, low: number, high: number): [number, number] => [low < from ? Math.ceil((from - low + room) / FOG_CELL) : 0, high > to ? Math.ceil((high - to + room) / FOG_CELL) : 0];
  const [left, right] = cells(start.x, start.x + size.width, Math.min(...xs), Math.max(...xs));
  const [top, bottom] = cells(start.y, start.y + size.height, Math.min(...ys), Math.max(...ys));
  if (left + right + top + bottom === 0) return scene;
  const { columns, rows, open } = fog.cells;
  const wide = { columns: columns + left + right, rows: rows + top + bottom };
  const cellsOpen = new Uint8Array(wide.columns * wide.rows);
  for (let row = 0; row < rows; row += 1) cellsOpen.set(open.subarray(row * columns, (row + 1) * columns), (row + top) * wide.columns + left);
  return {
    ...scene,
    size: { width: wide.columns * FOG_CELL, height: wide.rows * FOG_CELL },
    start: { x: start.x - left * FOG_CELL, y: start.y - top * FOG_CELL },
    parts: scene.parts.map((part) => ({ ...part, x: part.x + left * FOG_CELL, y: part.y + top * FOG_CELL })),
    fog: { ...fog, cells: { ...wide, open: cellsOpen } },
  };
}
