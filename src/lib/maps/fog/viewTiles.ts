/**
 * The tiles of a group's view (plan 20261225_plan_map_fog.md, step 1). A view
 * counts its tiles from a random spot, the same for all groups of a map, so
 * the numbers never tell where on the map something lies. Its levels follow
 * from the uncovered area, never from the size of the map. Pure.
 */
import { TILE_EDGE, tileName, type TileAt } from '../tiles';
import { FOG_CELL, shownCells, tileState, type FogMask, type TileState } from './mask';

/** Tiles the map is moved by, right and down */
export interface FogShift {
  x: number;
  y: number;
}

/** As many places as the largest map has tiles in a row, four times over */
export const SHIFT_MAX = 64;
/** A coarser level is made while the area is wider or higher than this many tiles */
const WIDE = 2;

/** `random` as `Math.random`; the caller hands over a secure one */
export const newShift = (random: () => number): FogShift => ({ x: Math.floor(random() * SHIFT_MAX), y: Math.floor(random() * SHIFT_MAX) });
export const isShift = ({ x, y }: FogShift): boolean => [x, y].every((value) => Number.isInteger(value) && value >= 0 && value < SHIFT_MAX);

/** A tile of level 0 of the map under its name in the views */
export const viewTile = (tile: Pick<TileAt, 'x' | 'y'>, shift: FogShift): TileAt => ({ level: 0, x: tile.x + shift.x, y: tile.y + shift.y });
export const mapTile = (tile: Pick<TileAt, 'x' | 'y'>, shift: FogShift): TileAt => ({ level: 0, x: tile.x - shift.x, y: tile.y - shift.y });

export const parentOf = ({ level, x, y }: TileAt): TileAt => ({ level: level + 1, x: x >> 1, y: y >> 1 });
/** The four tiles a coarser one is made of: upper left, upper right, lower left, lower right */
export const childrenOf = ({ level, x, y }: TileAt): TileAt[] => [0, 1, 2, 3].map((index) => ({ level: level - 1, x: 2 * x + (index & 1), y: 2 * y + (index >> 1) }));

/** All tiles a view has, level by level, from its seen tiles of level 0 */
export function tilesAbove(seen: readonly TileAt[]): TileAt[][] {
  if (seen.length === 0) return [];
  const levels = [[...seen]];
  for (;;) {
    const below = levels[levels.length - 1];
    const span = (values: number[]) => values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b)) + 1;
    if (span(below.map(({ x }) => x)) <= WIDE && span(below.map(({ y }) => y)) <= WIDE) return levels;
    levels.push([...new Map(below.map(parentOf).map((tile) => [tileName(tile), tile])).values()]);
  }
}

export interface FogWork {
  /** Pictures to make anew, finest level first: a coarser one needs those below it */
  make: { tile: TileAt; state: Exclude<TileState, 'closed'> }[];
  /** Tiles the view had and has no longer */
  drop: TileAt[];
}

/** Tiles of a side of the block uncovered in one step */
const BLOCK = 4;

/**
 * The next mask to store on the way from what players see to what DM roles
 * want: first everything that is to be covered, then block by block what is
 * to be uncovered. Every step is complete in itself, so a phone can stop
 * after any of them and go on later. Null when nothing is left.
 */
export function nextStep(stored: FogMask, wanted: FogMask): FogMask | null {
  const open = stored.open.map((value, index) => value & wanted.open[index]);
  if (open.some((value, index) => value !== stored.open[index])) return { ...stored, open };
  const { columns, rows } = stored;
  const side = (TILE_EDGE / FOG_CELL) * BLOCK;
  for (let top = 0; top < rows; top += side) {
    for (let left = 0; left < columns; left += side) {
      let more = false;
      for (let row = top; row < Math.min(rows, top + side); row += 1) {
        for (let at = row * columns + left; at < row * columns + Math.min(columns, left + side); at += 1) {
          if (open[at] === wanted.open[at]) continue;
          open[at] = 1;
          more = true;
        }
      }
      if (more) return { ...stored, open };
    }
  }
  return null;
}

/** What a stroke changes in the view of a group; `before` is null for a group that saw nothing yet */
export function fogWork(before: FogMask | null, after: FogMask, shift: FogShift): FogWork {
  const { columns, rows } = after;
  const shown = [before && shownCells(before), shownCells(after)] as const;
  const side = TILE_EDGE / FOG_CELL;
  /** Whether players see other cells of this tile than before */
  const differs = (x: number, y: number): boolean => {
    for (let row = y * side; row < Math.min(rows, (y + 1) * side); row += 1) {
      for (let column = x * side; column < Math.min(columns, (x + 1) * side); column += 1) {
        const at = row * columns + column;
        if ((shown[0]?.[at] ?? 0) !== shown[1][at]) return true;
      }
    }
    return false;
  };
  const [had, has]: [TileAt[], TileAt[]] = [[], []];
  const states = new Map<string, Exclude<TileState, 'closed'>>();
  const changed = new Set<string>();
  for (let y = 0; y < Math.ceil(rows / side); y += 1) {
    for (let x = 0; x < Math.ceil(columns / side); x += 1) {
      const tile = viewTile({ x, y }, shift);
      if (before && shown[0] && tileState(before, shown[0], { x, y }) !== 'closed') had.push(tile);
      const state = tileState(after, shown[1], { x, y });
      if (state !== 'closed') {
        has.push(tile);
        states.set(tileName(tile), state);
      }
      if (differs(x, y)) changed.add(tileName(tile));
    }
  }
  const old = new Map(tilesAbove(had).flat().map((tile) => [tileName(tile), tile]));
  const make: FogWork['make'] = [];
  const now = new Set<string>();
  for (const [level, tiles] of tilesAbove(has).entries()) {
    for (const tile of tiles) {
      const name = tileName(tile);
      now.add(name);
      if (level > 0 && childrenOf(tile).some((child) => changed.has(tileName(child)))) changed.add(name);
      if (!changed.has(name) && old.has(name)) continue;
      changed.add(name);
      make.push({ tile, state: level === 0 ? (states.get(name) ?? 'partly') : 'partly' });
    }
  }
  return { make, drop: [...old.values()].filter((tile) => !now.has(tileName(tile))) };
}
