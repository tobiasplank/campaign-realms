/**
 * How a map picture is cut (plan 09, phase 2; measured in phase 1): tiles of
 * 512 px on several zoom levels, about 16 of them packed into one encrypted
 * file. Level 0 is the full size, every further level halves it until the
 * whole map fits into one tile. Pure: cutting itself happens in the worker.
 */

export const TILE_EDGE = 512;
/** Longest side of a stored map; larger pictures are scaled down first */
export const MAP_EDGE_MAX = 8192;
/** Tiles of one level that share a file: a block of 4 x 4 neighbours */
export const PACK_SIDE = 4;

export interface MapSize {
  width: number;
  height: number;
}

/** What tiles lie on: a whole map, or the box a group sees of a map with fog. Its tiles are always whole and count from elsewhere. */
export interface TileSheet extends MapSize {
  box?: {
    /** Where the box starts among the tiles, in pixels */
    left: number;
    top: number;
    levels: number;
    /** Names of tiles it lacks although it has finer ones below them */
    gaps?: ReadonlySet<string>;
  };
}

export interface TileAt {
  level: number;
  x: number;
  y: number;
}

export interface TileGrid {
  columns: number;
  rows: number;
}

/** Size a picture is stored in: never larger than MAP_EDGE_MAX, never enlarged */
export function storedSize({ width, height }: MapSize): MapSize {
  const scale = Math.min(1, MAP_EDGE_MAX / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Zoom levels of a map: 1 when it fits into one tile */
export function levelCount({ width, height, box }: TileSheet): number {
  if (box) return box.levels;
  let levels = 1;
  for (let edge = Math.max(width, height); edge > TILE_EDGE; edge /= 2) levels += 1;
  return levels;
}

export function tileGrid({ width, height }: MapSize, level: number): TileGrid {
  const edge = TILE_EDGE * 2 ** level;
  return { columns: Math.ceil(width / edge), rows: Math.ceil(height / edge) };
}

/** Name of a tile inside its map; its key is derived from it */
export const tileName = ({ level, x, y }: TileAt): string => `${level}/${x}/${y}`;

/** The part of the map a tile shows, in pixels of the full size; tiles at the rim are smaller */
export function tileArea(size: TileSheet, { level, x, y }: TileAt): { x: number; y: number; width: number; height: number } {
  const edge = TILE_EDGE * 2 ** level;
  if (size.box) return { x: x * edge - size.box.left, y: y * edge - size.box.top, width: edge, height: edge };
  return { x: x * edge, y: y * edge, width: Math.min(edge, size.width - x * edge), height: Math.min(edge, size.height - y * edge) };
}

/** Pixels a tile's own picture has: the area it shows, made smaller by its level */
export function tilePixels(size: TileSheet, tile: TileAt): MapSize {
  const area = tileArea(size, tile);
  return { width: Math.ceil(area.width / 2 ** tile.level), height: Math.ceil(area.height / 2 ** tile.level) };
}

/**
 * The files of a map in a fixed order, each with its tiles in a fixed order.
 * Writer and reader both compute it, so only the lengths are stored.
 */
export function packPlan(size: MapSize): TileAt[][] {
  const packs: TileAt[][] = [];
  for (let level = 0; level < levelCount(size); level += 1) {
    const { columns, rows } = tileGrid(size, level);
    for (let top = 0; top < rows; top += PACK_SIDE) {
      for (let left = 0; left < columns; left += PACK_SIDE) {
        const pack: TileAt[] = [];
        for (let y = top; y < Math.min(rows, top + PACK_SIDE); y += 1) {
          for (let x = left; x < Math.min(columns, left + PACK_SIDE); x += 1) pack.push({ level, x, y });
        }
        packs.push(pack);
      }
    }
  }
  return packs;
}

/** What the screen shows: the map point at its top left corner and screen pixels per map pixel */
export interface MapView {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
  /** Screen pixels at the bottom that a window covers (`covered`) */
  below?: number;
  /** Screen pixels of parchment that may show around the map */
  rim?: number;
}

/** The level whose tiles are at least about as sharp as the screen */
export function levelFor(size: TileSheet, scale: number, pixelRatio: number): number {
  const wanted = Math.floor(Math.log2(1 / (scale * pixelRatio)) + 0.35);
  return Math.max(0, Math.min(levelCount(size) - 1, wanted));
}

/** The four tiles a coarser one is made of: upper left, upper right, lower left, lower right */
export const childrenOf = ({ level, x, y }: TileAt): TileAt[] => [0, 1, 2, 3].map((index) => ({ level: level - 1, x: 2 * x + (index & 1), y: 2 * y + (index >> 1) }));

/** Tiles of a level the view touches; where one is missing, the finer ones it would be made of */
export function visibleTiles(size: TileSheet, view: Pick<MapView, 'x' | 'y' | 'scale' | 'width' | 'height'>, level: number): TileAt[] {
  const edge = TILE_EDGE * 2 ** level;
  const { left, top } = size.box ?? { left: 0, top: 0 };
  const tiles: TileAt[] = [];
  const right = Math.ceil((left + Math.min(size.width, view.x + view.width / view.scale)) / edge) - 1;
  const bottom = Math.ceil((top + Math.min(size.height, view.y + view.height / view.scale)) / edge) - 1;
  for (let y = Math.floor((top + Math.max(0, view.y)) / edge); y <= bottom; y += 1) {
    for (let x = Math.floor((left + Math.max(0, view.x)) / edge); x <= right; x += 1) tiles.push({ level, x, y });
  }
  const gaps = size.box?.gaps;
  if (!gaps || gaps.size === 0) return tiles;
  const filled = (tile: TileAt): TileAt[] => (gaps.has(tileName(tile)) ? childrenOf(tile).flatMap(filled) : [tile]);
  return tiles.flatMap(filled);
}
