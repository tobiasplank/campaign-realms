/**
 * Covering when a campaign has no room for new pictures (plan
 * 20261225_plan_map_fog.md, step 4): a tile that changes can't be painted
 * anew, so all of it is covered and its file goes. More is covered than asked
 * for, never less; what goes makes room, and the next steps uncover the rest
 * again. Pure.
 */
import { TILE_EDGE, tileName, type TileAt } from '../tiles';
import { FOG_CELL, RIM, shownCells, tileState, type FogMask } from './mask';
import type { ViewFile } from './view';
import { fogWork, viewTile, type FogShift } from './viewTiles';

const SIDE = TILE_EDGE / FOG_CELL;

/** Players see nothing of this tile any more, and where it is wide enough as much as before of those beside it */
function withoutTile(mask: FogMask, { x, y }: Pick<TileAt, 'x' | 'y'>): FogMask {
  const open = mask.open.slice();
  /** Cells at the edge towards a neighbour may stay open: they are kept back anyway */
  const inner = (at: number, cells: number): [number, number] => {
    const [from, to] = [at * SIDE, Math.min(cells, (at + 1) * SIDE)];
    const [first, last] = [from === 0 ? 0 : from + RIM, to === cells ? cells : to - RIM];
    return last > first ? [first, last] : [from, to];
  };
  const [[left, right], [top, bottom]] = [inner(x, mask.columns), inner(y, mask.rows)];
  for (let row = top; row < bottom; row += 1) open.fill(0, row * mask.columns + left, row * mask.columns + right);
  return { ...mask, open };
}

/** `have` with its `files` on the way to `after`, which covers some of it, without a single new file */
export function coveredTight(have: FogMask, files: readonly ViewFile[], after: FogMask, shift: FogShift): { stored: FogMask; files: ViewFile[] } {
  let stored = after;
  for (;;) {
    const { make, drop } = fogWork(have, stored, shift);
    const changed = new Set([...make.map(({ tile }) => tile), ...drop].map(tileName));
    const rest = files.filter(({ tiles }) => !tiles.some((tile) => changed.has(tileName(tile))));
    const there = new Set(rest.flatMap(({ tiles }) => tiles.map(tileName)));
    const shown = shownCells(stored);
    const lost: { x: number; y: number }[] = [];
    for (let y = 0; y < Math.ceil(stored.rows / SIDE); y += 1) {
      for (let x = 0; x < Math.ceil(stored.columns / SIDE); x += 1) if (tileState(stored, shown, { x, y }) !== 'closed' && !there.has(tileName(viewTile({ x, y }, shift)))) lost.push({ x, y });
    }
    if (lost.length === 0) return { stored, files: rest };
    stored = lost.reduce(withoutTile, stored);
  }
}
