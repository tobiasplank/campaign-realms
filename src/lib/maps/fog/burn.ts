/**
 * Pictures players get of a map with fog (plan 20261225_plan_map_fog.md,
 * step 1). Hidden pixels are emptied, color and all, before anything is
 * compressed, and a coarser tile is made only from the finished tiles below
 * it, so no averaged pixel can carry something hidden. Works on plain RGBA
 * pixels, as `ImageData` holds them. Pure.
 */
import { TILE_EDGE, tileArea, type TileAt } from '../tiles';
import { FOG_CELL, type FogMask } from './mask';

const RGBA = 4;

/** RGBA pixels of a tile, row by row; tiles at the rim of the map can be smaller than `TILE_EDGE` */
export interface TilePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Empties everything of a level 0 tile (`tile` as the map counts it) that `shown` doesn't show */
export function burnt({ width, height, data }: TilePixels, { size, columns }: Pick<FogMask, 'size' | 'columns'>, shown: Uint8Array, tile: Pick<TileAt, 'x' | 'y'>): TilePixels {
  const area = tileArea(size, { level: 0, x: tile.x, y: tile.y });
  if (area.width !== width || area.height !== height || data.length !== width * height * RGBA) throw new Error('tile of another size');
  const left = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor((area.y + y) / FOG_CELL) * columns;
    for (let x = 0; x < width; x += FOG_CELL) {
      if (!shown[row + (area.x + x) / FOG_CELL]) continue;
      const from = (y * width + x) * RGBA;
      left.set(data.subarray(from, (y * width + Math.min(width, x + FOG_CELL)) * RGBA), from);
    }
  }
  return { width, height, data: left };
}

/**
 * A coarser tile from the four below it (`childrenOf`), null where the view
 * has none. Empty pixels don't count into the average, so nothing gets a
 * dark rim, and a pixel is as solid as the share of it that is seen.
 */
export function halved(children: readonly (TilePixels | null)[]): TilePixels {
  const data = new Uint8ClampedArray(TILE_EDGE * TILE_EDGE * RGBA);
  const half = TILE_EDGE / 2;
  children.forEach((child, index) => {
    if (!child) return;
    const [left, top] = [(index & 1) * half, (index >> 1) * half];
    for (let y = 0; y < Math.ceil(child.height / 2); y += 1) {
      for (let x = 0; x < Math.ceil(child.width / 2); x += 1) {
        const sum = [0, 0, 0];
        let solid = 0;
        for (const [column, row] of [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]]) {
          if (column >= child.width || row >= child.height) continue;
          const at = (row * child.width + column) * RGBA;
          const alpha = child.data[at + 3];
          for (let color = 0; color < 3; color += 1) sum[color] += child.data[at + color] * alpha;
          solid += alpha;
        }
        if (solid === 0) continue;
        const to = ((top + y) * TILE_EDGE + left + x) * RGBA;
        for (let color = 0; color < 3; color += 1) data[to + color] = sum[color] / solid;
        data[to + 3] = solid / 4;
      }
    }
  });
  return { width: TILE_EDGE, height: TILE_EDGE, data };
}
