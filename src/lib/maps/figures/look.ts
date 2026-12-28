/**
 * How figures show on an open map (plan 20261227_plan_map_figures.md, section
 * 2): their size, several on one spot, and where a reader finds the copies of
 * the map they look at. Pure.
 */
import type { SeenMap } from '../fog/views';
import type { Point } from '../grid';
import type { OpenMap } from '../marksStore';
import { FOG_CELL } from '../fog/mask';
import type { ViewMask } from '../fog/view';
import type { MapSize } from '../tiles';
import { inkScale } from '../view/names';
import type { CopySource } from './store';

/** Pixels a cell counts on a map without a grid, for a map as large as names are written for (names.ts) */
const BARE_CELL = 44;
export const bareCell = (size: MapSize): number => BARE_CELL * inkScale(size);

/** How far figures on one spot move apart, in parts of the smallest of them */
const APART = 0.3;

/** Where each figure is drawn: several on the very same spot stand around it, in the order given */
export function apart<T extends Point>(figures: readonly T[], widthOf: (figure: T) => number): Map<T, Point> {
  const spots = new Map<string, T[]>();
  for (const figure of figures) {
    const spot = `${Math.round(figure.x)}|${Math.round(figure.y)}`;
    spots.set(spot, [...(spots.get(spot) ?? []), figure]);
  }
  const drawn = new Map<T, Point>();
  for (const here of spots.values()) {
    const far = here.length > 1 ? Math.min(...here.map(widthOf)) * APART : 0;
    here.forEach((figure, index) => {
      const turn = (2 * Math.PI * index) / here.length - Math.PI / 2;
      drawn.set(figure, { x: figure.x + far * Math.cos(turn), y: figure.y + far * Math.sin(turn) });
    });
  }
  return drawn;
}

/** Whether a point of a copy lies in what a group sees, counted from the common shift */
export function inView({ left, top, columns, rows, open }: ViewMask, { x, y }: Point): boolean {
  const [column, row] = [Math.floor(x / FOG_CELL) - left, Math.floor(y / FOG_CELL) - top];
  return column >= 0 && row >= 0 && column < columns && row < rows && open[row * columns + column] === 1;
}

/** Where the copies of a map with fog are found: one for each group of the reader */
export const sourcesOfViews = (views: SeenMap['views']): CopySource[] =>
  views.map(({ id, first, keys, mask }) => ({ sheet: id, keyOf: (number) => keys[number - first] ?? null, isOpen: (point) => inView(mask, point) }));

/** The one copy of a map without fog */
export const sourcesOfMap = ({ id, map: { payload: { picture } } }: OpenMap): CopySource[] => [
  { sheet: id, keyOf: () => picture.key, isOpen: ({ x, y }) => x >= 0 && y >= 0 && x <= picture.width && y <= picture.height },
];
