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

/** Neighbours of one spot stand this far from each other, in parts of the smallest of them, so that each can be seen and counted */
const APART = 0.7;
/** Nearer than this they count as on one spot; those in cells of their own never do */
const NEAR = 0.5;

/** Where each figure is drawn: several on one spot stand around it, in the order given */
export function apart<T extends Point>(figures: readonly T[], widthOf: (figure: T) => number): Map<T, Point> {
  const spots: T[][] = [];
  for (const figure of figures) {
    const spot = spots.find(([first]) => Math.hypot(first.x - figure.x, first.y - figure.y) < NEAR * Math.min(widthOf(first), widthOf(figure)));
    if (spot) spot.push(figure);
    else spots.push([figure]);
  }
  const drawn = new Map<T, Point>();
  for (const here of spots) {
    const far = here.length > 1 ? (Math.min(...here.map(widthOf)) * APART) / (2 * Math.sin(Math.PI / here.length)) : 0;
    const [{ x, y }] = here;
    here.forEach((figure, index) => {
      const turn = (2 * Math.PI * index) / here.length - Math.PI / 2;
      drawn.set(figure, { x: x + far * Math.cos(turn), y: y + far * Math.sin(turn) });
    });
  }
  return drawn;
}

/** A figure and its name as the screen shows them, in CSS pixels */
export interface NamedFigure extends Point {
  key: string;
  width: number;
  name: MapSize;
  /** Its window is open or it is chosen: its name always shows */
  asked: boolean;
}

export interface NameSpot {
  shown: boolean;
  /** Stands over the figure, because there is no room below */
  above: boolean;
  /** Moved to the side, so that the edge of the screen cuts nothing off */
  shift: number;
}

/** Up to this width of a figure its name shows only when somebody points at it (maps.late.css) */
const NAMELESS_PX = 26;
/** Between a figure and its name, as in maps.late.css */
const nameGap = (width: number): number => Math.max(4, width * 0.09);
const EDGE_PX = 4;

/**
 * Where names stand and which show: none covers a figure or another name.
 * Where figures stand close, those asked for come first, then the order given.
 */
export function nameSpots(figures: readonly NamedFigure[], screen: MapSize): Map<string, NameSpot> {
  const taken: { key: string; left: number; right: number; top: number; bottom: number }[] = figures.map(({ key, x, y, width }) => ({ key, left: x - width / 2, right: x + width / 2, top: y - width / 2, bottom: y + width / 2 }));
  const spots = new Map<string, NameSpot>();
  for (const { key, x, y, width, name, asked } of [...figures.filter((one) => one.asked), ...figures.filter((one) => !one.asked)]) {
    const inside = x + width / 2 > 0 && x - width / 2 < screen.width;
    const [least, most] = [EDGE_PX + name.width / 2, screen.width - EDGE_PX - name.width / 2];
    const shift = inside && least <= most ? Math.min(most, Math.max(least, x)) - x : 0;
    const far = width / 2 + nameGap(width);
    const [left, right] = [x + shift - name.width / 2, x + shift + name.width / 2];
    const place = (above: boolean) => (above ? { key, left, right, top: y - far - name.height, bottom: y - far } : { key, left, right, top: y + far, bottom: y + far + name.height });
    const free = (above: boolean) => {
      const box = place(above);
      return taken.every((other) => other.key === key || other.right <= box.left || other.left >= box.right || other.bottom <= box.top || other.top >= box.bottom);
    };
    const above = asked && !free(false) && free(true);
    // Beside a figure that is mostly out of sight its name would stand alone
    const inSight = x >= 0 && y >= 0 && x <= screen.width && y <= screen.height;
    const shown = inSight && (asked || (width > NAMELESS_PX && free(false)));
    if (shown) taken.push(place(above));
    spots.set(key, { shown, above, shift });
  }
  return spots;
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
