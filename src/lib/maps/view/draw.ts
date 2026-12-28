/**
 * Drawing a map (plan 09, building plan 3): which tiles a view needs and
 * where they go. While a sharp tile is on its way, the matching part of a
 * coarser one stands in for it, so the map never shows holes. Canvas 2D
 * (measured in phase 1); everything that knows the canvas stands here.
 */
import type { FogCells } from './scene';
import { levelCount, levelFor, tileArea, tilePixels, visibleTiles, type MapSize, type MapView, type TileAt, type TileSheet } from '../tiles';

/** The tiles that show all of it at once: one, for the view of a group up to four */
export const coarsestTiles = (size: TileSheet): TileAt[] => visibleTiles(size, { x: 0, y: 0, scale: 1, width: size.width, height: size.height }, levelCount(size) - 1);

/** Tiles for the screen: the coarsest one first (it stands in for all others), then what is visible from the middle outwards */
export function neededTiles(size: TileSheet, view: MapView, pixelRatio: number): TileAt[] {
  const top = levelCount(size) - 1;
  const level = levelFor(size, view.scale, pixelRatio);
  const middle = { x: view.x + view.width / view.scale / 2, y: view.y + view.height / view.scale / 2 };
  const away = (tile: TileAt) => {
    const area = tileArea(size, tile);
    return Math.hypot(area.x + area.width / 2 - middle.x, area.y + area.height / 2 - middle.y);
  };
  const visible = visibleTiles(size, view, level).sort((a, b) => away(a) - away(b));
  return level === top ? visible : [...coarsestTiles(size), ...visible];
}

export interface Piece<T> {
  picture: T;
  /** Part of the picture */
  from: { x: number; y: number; width: number; height: number };
  /** Place on the canvas, in its own pixels */
  to: { x: number; y: number; width: number; height: number };
}

/** What to draw for a view with the pictures that are there; neighbours share their rounded edges, so no seams show */
export function piecesOf<T>(size: TileSheet, view: MapView, pixelRatio: number, get: (tile: TileAt) => T | null): Piece<T>[] {
  const top = levelCount(size) - 1;
  const scale = view.scale * pixelRatio;
  const pieces: Piece<T>[] = [];
  for (const tile of visibleTiles(size, view, levelFor(size, view.scale, pixelRatio))) {
    const area = tileArea(size, tile);
    for (let level = tile.level; level <= top; level += 1) {
      const step = 2 ** (level - tile.level);
      const source: TileAt = { level, x: Math.floor(tile.x / step), y: Math.floor(tile.y / step) };
      const picture = get(source);
      if (!picture) continue;
      const whole = tileArea(size, source);
      const pixels = tilePixels(size, source);
      const across = pixels.width / whole.width;
      const down = pixels.height / whole.height;
      const left = Math.round((area.x - view.x) * scale);
      const upper = Math.round((area.y - view.y) * scale);
      pieces.push({
        picture,
        from: { x: (area.x - whole.x) * across, y: (area.y - whole.y) * down, width: area.width * across, height: area.height * down },
        to: { x: left, y: upper, width: Math.round((area.x + area.width - view.x) * scale) - left, height: Math.round((area.y + area.height - view.y) * scale) - upper },
      });
      break;
    }
  }
  return pieces;
}

/**
 * The sheet of parchment a map is painted on: it reaches past the map by
 * `SHEET_RIM` of the free room the camera leaves (`MapView.rim`) and ends in a
 * worn edge. It keeps its width at every zoom, so it is always drawn from
 * pictures as sharp as the screen (`public/maps/`, scripts/maps/paper.mjs).
 */
export interface SheetPictures {
  parchment: CanvasImageSource;
  /** Its upper half says what is worn off, its lower half is the stain along it */
  edge: CanvasImageSource;
}

/** Of the room beside a map, the rest is the page behind it */
export const SHEET_RIM = 0.72;
/** Pixels of the parchment for one CSS pixel; its grain is coarser than that */
const PARCHMENT_FINE = 2;
const EDGE = { length: 2304, depth: 108 } as const;
/** How far the map's own border melts into the parchment, in CSS pixels */
const MELT_PX = 7;
const STAIN_PX = 12;
const STAIN = '58, 34, 14';

/** Where a stretch of `length` cells sees the most; of equal ones the one nearest to the middle */
function fullest(counts: readonly number[], length: number): number {
  const [last, middle] = [counts.length - length, (counts.length - length) / 2];
  let sum = counts.slice(0, length).reduce((all, count) => all + count, 0);
  let best = { at: 0, sum };
  for (let at = 1; at <= last; at += 1) {
    sum += counts[at + length - 1] - counts[at - 1];
    if (sum > best.sum || (sum === best.sum && Math.abs(at - middle) < Math.abs(best.at - middle))) best = { at, sum };
  }
  return best.at;
}

/**
 * The part of a map that fills a box, as large as it can be, and its scale
 * there: the middle, or in fog the part where most is uncovered. `cells` are
 * those of what a group sees, so the choice tells nothing else.
 */
export function filledBy(size: MapSize, box: MapSize, cells: FogCells | null = null): MapSize & { x: number; y: number; scale: number } {
  const scale = Math.max(box.width / size.width, box.height / size.height);
  const [width, height] = [box.width / scale, box.height / scale];
  let [x, y] = [(size.width - width) / 2, (size.height - height) / 2];
  if (cells) {
    const { columns, rows, open } = cells;
    // Only one side is longer than the box
    const wide = size.width - width > size.height - height;
    const counts = new Array<number>(wide ? columns : rows).fill(0);
    open.forEach((seen, index) => {
      counts[wide ? index % columns : Math.floor(index / columns)] += seen;
    });
    const cell = (wide ? size.width : size.height) / counts.length;
    const length = Math.max(1, Math.min(counts.length, Math.floor((wide ? width : height) / cell)));
    // The box may see part of a cell more than counted, half of it on either side
    const start = (seen: number, middle: number, end: number) => Math.min(end, Math.max(0, length === counts.length ? middle : (fullest(counts, length) + length / 2) * cell - seen / 2));
    if (wide) x = start(width, x, size.width - width);
    else y = start(height, y, size.height - height);
  }
  return { x, y, width, height, scale };
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The map on the canvas, in its own pixels */
function mapRect(size: MapSize, view: MapView, pixelRatio: number): Rect {
  const scale = view.scale * pixelRatio;
  return { left: Math.round(-view.x * scale), top: Math.round(-view.y * scale), right: Math.round((size.width - view.x) * scale), bottom: Math.round((size.height - view.y) * scale) };
}

export interface Side {
  /** The corner it starts from: clockwise around the rectangle, with the outside on its left */
  x: number;
  y: number;
  quarter: number;
  length: number;
  /** The part of it the canvas shows */
  from: number;
  to: number;
}

/** The sides of a rectangle that come nearer to the canvas than `reach` */
export function sidesInSight({ left, top, right, bottom }: Rect, width: number, height: number, reach: number): Side[] {
  const [across, down] = [right - left, bottom - top];
  const sides = [
    { away: Math.max(-top, top - height), x: left, y: top, length: across, from: -left, to: width - left },
    { away: Math.max(right - width, -right), x: right, y: top, length: down, from: -top, to: height - top },
    { away: Math.max(bottom - height, -bottom), x: right, y: bottom, length: across, from: right - width, to: right },
    { away: Math.max(-left, left - width), x: left, y: bottom, length: down, from: bottom - height, to: bottom },
  ];
  return sides.flatMap(({ away, x, y, length, from, to }, quarter) => {
    const shown = { from: Math.max(0, from - reach), to: Math.min(length, to + reach) };
    return away < reach && shown.to > shown.from ? [{ x, y, quarter, length, ...shown }] : [];
  });
}

/** A piece of the edge strip along a side */
export interface EdgePart {
  /** Where it starts in the strip, in its own pixels */
  from: number;
  length: number;
  /** Where it starts along the side, in pixels of the canvas */
  at: number;
}

/** The strip again and again along a side from its corner, only where it is shown; `start` is where in the strip the side begins */
export function edgeParts({ from, to }: Pick<Side, 'from' | 'to'>, scale: number, start: number): EdgePart[] {
  const parts: EdgePart[] = [];
  const whole = EDGE.length * scale;
  for (let at = Math.floor((from + start * scale) / whole) * whole - start * scale; at < to; at += whole) {
    const [low, high] = [Math.max(at, from), Math.min(at + whole, to)];
    if (high > low) parts.push({ from: (low - at) / scale, length: (high - low) / scale, at: low });
  }
  return parts;
}

/** Lays the sheet under the drawn map: the map's border melts into it, and the sheet's own edge is worn */
export function drawSheet(context: CanvasRenderingContext2D, { parchment, edge }: SheetPictures, size: MapSize, view: MapView, pixelRatio: number): void {
  const { width, height } = context.canvas;
  const map = mapRect(size, view, pixelRatio);
  const rim = Math.round((view.rim ?? 0) * SHEET_RIM * pixelRatio);
  const sheet = { left: map.left - rim, top: map.top - rim, right: map.right + rim, bottom: map.bottom + rim };
  /** Runs for every side with the outside above and the inside below */
  const along = (mode: GlobalCompositeOperation, sides: readonly Side[], draw: (side: Side) => void) => {
    context.globalCompositeOperation = mode;
    for (const side of sides) {
      context.setTransform(1, 0, 0, 1, side.x, side.y);
      context.rotate((side.quarter * Math.PI) / 2);
      draw(side);
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
  };
  const shade = (from: number, to: number, stops: readonly (readonly [number, string])[]) => {
    const gradient = context.createLinearGradient(0, from, 0, to);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    context.fillStyle = gradient;
  };

  const melt = MELT_PX * pixelRatio;
  const stain = STAIN_PX * pixelRatio;
  const borders = sidesInSight(map, width, height, Math.max(rim, stain));
  if (borders.length === 0) return;
  along('destination-out', borders, ({ from, to }) => {
    shade(0, melt, [[0, 'rgb(0 0 0 / 1)'], [1, 'rgb(0 0 0 / 0)']]);
    context.fillRect(from, 0, to - from, melt);
  });

  // The parchment moves with the map that lies on it
  const pattern = context.createPattern(parchment, 'repeat');
  if (pattern) {
    pattern.setTransform(new DOMMatrix([pixelRatio / PARCHMENT_FINE, 0, 0, pixelRatio / PARCHMENT_FINE, map.left, map.top]));
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = pattern;
    // Only the bands around the map, not what it covers anyway
    const bands: Rect[] = [
      { ...sheet, bottom: map.top + melt },
      { ...sheet, left: map.right - melt },
      { ...sheet, top: map.bottom - melt },
      { ...sheet, right: map.left + melt },
    ];
    for (const { quarter } of borders) {
      const band = bands[quarter];
      const [left, top] = [Math.max(0, band.left), Math.max(0, band.top)];
      context.fillRect(left, top, Math.max(0, Math.min(width, band.right) - left), Math.max(0, Math.min(height, band.bottom) - top));
    }
  }
  along('source-atop', borders, ({ length }) => {
    shade(-stain, stain, [[0, `rgba(${STAIN}, 0)`], [0.5, `rgba(${STAIN}, 0.5)`], [1, `rgba(${STAIN}, 0)`]]);
    // Cut slanting at the corners, where the next side goes on
    context.beginPath();
    context.moveTo(-stain, -stain);
    context.lineTo(length + stain, -stain);
    context.lineTo(length - stain, stain);
    context.lineTo(stain, stain);
    context.fill();
  });

  // The strip is as deep as the sheet is wide; first all that goes, then the stain on what stays: at the corners two sides meet
  const scale = rim / EDGE.depth;
  const edges = sidesInSight(sheet, width, height, rim);
  for (const [mode, row] of [['destination-out', 0], ['source-atop', EDGE.depth]] as const) {
    along(mode, edges, (side) => {
      for (const part of edgeParts(side, scale, side.quarter * 610)) context.drawImage(edge, part.from, row, part.length, EDGE.depth, part.at, 0, part.length * scale, rim);
    });
  }
  context.globalCompositeOperation = 'source-over';
}

/** A layer of tiles: a map has one, a character in two groups sees one of each */
export interface TileLayer {
  sheet: TileSheet;
  /** Where the layer lies on what is shown */
  x: number;
  y: number;
  get: (tile: TileAt) => ImageBitmap | null;
}

export function drawMap(canvas: HTMLCanvasElement, size: MapSize, view: MapView, pixelRatio: number, layers: readonly TileLayer[], sheet: SheetPictures | null): void {
  const width = Math.round(view.width * pixelRatio);
  const height = Math.round(view.height * pixelRatio);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.save();
  if (sheet) {
    // Of a map shown in part (`filledBy`) nothing reaches onto the parchment
    const { left, top, right, bottom } = mapRect(size, view, pixelRatio);
    context.beginPath();
    context.rect(left, top, right - left, bottom - top);
    context.clip();
  }
  for (const { sheet: tiles, x, y, get } of layers) {
    for (const { picture, from, to } of piecesOf(tiles, { ...view, x: view.x - x, y: view.y - y }, pixelRatio, get)) context.drawImage(picture, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
  }
  context.restore();
  if (sheet) drawSheet(context, sheet, size, view, pixelRatio);
}
